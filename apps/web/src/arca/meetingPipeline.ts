import { msg } from "gt-react";

import { m } from "../i18n/messages";
import type { ArcaBridge, LocalRecording } from "./arcaBridge";

// Arca T: a finished recording → transcript → Arca meeting note, through the same two routes the
// Arca apps use (`/api/arca/transcribe`, then `/api/arca/team/meetings`). Clips already
// transcribed are skipped, so a retry only redoes what failed.

export interface ServerMeeting {
  readonly id: string;
  readonly title: string;
  readonly summary?: string;
  readonly actionItems?: ReadonlyArray<{
    readonly title: string;
    readonly due?: string | null;
    readonly counterpart?: string | null;
  }>;
  readonly transcript?: string;
  readonly startedAt: string;
  readonly durationSec?: number | null;
  readonly userId?: string;
}

type PipelineBridge = Pick<ArcaBridge, "transcribeClip" | "updateRecording" | "api">;

const RETRYABLE = (status: number) => status === 0 || status >= 500;

export function transcriptError(status: number, error: string | undefined): string {
  if (status === 401) return m(msg("Sign in to Arca to transcribe."));
  if (status === 429) return m(msg("This month's transcription allowance is used up."));
  if (status === 413) return m(msg("A clip is larger than Arca accepts (4 MB)."));
  if (status === 503) return m(msg("Arca's transcription service is down. Try again in a minute."));
  if (status === 0)
    return error ? m(msg("Can't reach Arca: {error}", { error })) : m(msg("Can't reach Arca."));
  return error ?? m(msg("Transcription failed (HTTP {status}).", { status }));
}

export function joinTranscript(recording: Pick<LocalRecording, "clips">): string {
  return recording.clips
    .toSorted((a, b) => a.index - b.index)
    .map((clip) => clip.text?.trim() ?? "")
    .filter(Boolean)
    .join("\n");
}

export async function processRecording(
  bridge: PipelineBridge,
  recording: LocalRecording,
  options: {
    readonly language: string | null;
    readonly onProgress: (text: string) => void;
    readonly wait?: (ms: number) => Promise<void>;
    /** Signed out: the note was written on this Mac; its action items become local tasks. */
    readonly onLocalNote?: (note: ServerMeeting) => Promise<void> | void;
  },
): Promise<{ ok: true; meeting: ServerMeeting } | { ok: false; error: string }> {
  const wait = options.wait ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const fail = async (error: string) => {
    await bridge.updateRecording(recording.id, { state: "error", error });
    return { ok: false as const, error };
  };
  if (recording.clips.length === 0) return fail(m(msg("This recording has no audio on disk.")));
  await bridge.updateRecording(recording.id, { state: "transcribing" });

  const texts = new Map(
    recording.clips.flatMap((c) => (c.text === undefined ? [] : [[c.index, c.text]])),
  );
  const total = recording.clips.length;
  for (const clip of recording.clips) {
    if (texts.has(clip.index)) continue;
    options.onProgress(m(msg("Transcribing {done} of {total}", { done: texts.size + 1, total })));
    let last: { status: number; error?: string } = { status: 0 };
    for (let attempt = 0; attempt < 3; attempt++) {
      const result = await bridge.transcribeClip(recording.id, clip.index, options.language);
      if (result.status === 200) {
        texts.set(clip.index, String(result.data.text ?? "").trim());
        await bridge.updateRecording(recording.id, {
          clipTexts: [{ index: clip.index, text: texts.get(clip.index)! }],
        });
        last = { status: 200 };
        break;
      }
      last = { status: result.status, ...(result.data.error ? { error: result.data.error } : {}) };
      if (!RETRYABLE(result.status)) break;
      await wait(1500 * (attempt + 1));
    }
    if (last.status !== 200) return fail(transcriptError(last.status, last.error));
  }

  const transcript = joinTranscript({
    clips: recording.clips.map((clip) => ({ ...clip, text: texts.get(clip.index) ?? "" })),
  });
  if (!transcript)
    return fail(m(msg("No speech found in this recording. Check the microphone input.")));
  await bridge.updateRecording(recording.id, { transcript });

  options.onProgress(m(msg("Writing the meeting note")));
  const created = await bridge.api<{ meeting?: ServerMeeting; error?: string }>(
    "POST",
    "/api/arca/team/meetings",
    {
      transcript,
      startedAt: recording.startedAt,
      durationSec:
        recording.durationSec ??
        Math.round(recording.clips.reduce((sum, clip) => sum + clip.seconds, 0)),
    },
  );
  if (created.status === 401) {
    // Signed out: write the note on this Mac with Arca's chat route, which needs no account.
    const note = await writeLocalNote(bridge, recording, transcript);
    if (!note) return fail(m(msg("Arca couldn't write the note. Try again, or sign in on Home.")));
    await bridge.updateRecording(recording.id, {
      state: "done",
      meetingId: note.id,
      title: note.title,
      note,
    });
    await options.onLocalNote?.(note);
    return { ok: true, meeting: note };
  }
  if (created.status !== 200 || !created.data.meeting) {
    return fail(
      created.status === 401
        ? m(msg("Arca says this Mac isn't linked to an account. Sign in on Home."))
        : (created.data.error ??
            m(msg("Arca could not write the note (HTTP {status}).", { status: created.status }))),
    );
  }
  await bridge.updateRecording(recording.id, {
    state: "done",
    meetingId: created.data.meeting.id,
    title: created.data.meeting.title,
  });
  return { ok: true, meeting: created.data.meeting };
}

export function parseLocalNote(
  text: string,
): Pick<ServerMeeting, "title" | "summary" | "actionItems"> | null {
  const body = text.replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1)) as Record<
      string,
      unknown
    >;
  } catch {
    return null;
  }
  const title = typeof parsed.title === "string" ? parsed.title.trim().slice(0, 80) : "";
  if (!title) return null;
  const decisions = Array.isArray(parsed.decisions)
    ? parsed.decisions.filter((d): d is string => typeof d === "string" && d.trim() !== "")
    : [];
  const summary = [
    typeof parsed.summary === "string" ? parsed.summary.trim() : "",
    ...decisions.map((d) => `• ${d.trim()}`),
  ]
    .filter(Boolean)
    .join("\n");
  const actionItems = (Array.isArray(parsed.actionItems) ? parsed.actionItems : []).flatMap(
    (raw) => {
      if (typeof raw !== "object" || raw === null) return [];
      const item = raw as Record<string, unknown>;
      const itemTitle = typeof item.title === "string" ? item.title.trim().slice(0, 300) : "";
      if (!itemTitle) return [];
      const due =
        typeof item.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.due) ? item.due : null;
      const counterpart =
        typeof item.owner === "string" && item.owner.trim() ? item.owner.trim() : null;
      return [{ title: itemTitle, due, counterpart }];
    },
  );
  return { title, summary, actionItems };
}

async function writeLocalNote(
  bridge: PipelineBridge,
  recording: LocalRecording,
  transcript: string,
): Promise<ServerMeeting | null> {
  const day = new Date(recording.startedAt);
  const system = [
    "You write meeting notes from a transcript. Answer in the transcript's language.",
    `The meeting was on ${day.toLocaleDateString("en-US", { weekday: "long" })} ${day.toISOString().slice(0, 10)}.`,
    'Return JSON only: {"title":string,"summary":string,"decisions":string[],"actionItems":[{"title":string,"owner":string|null,"due":"YYYY-MM-DD"|null}]}',
    "Action items are things someone agreed to do; start each with a verb. due only when a day was said.",
  ].join("\n");
  const response = await bridge.api<{ text?: string }>("POST", "/api/arca/chat", {
    system,
    messages: [{ role: "user", content: transcript.slice(0, 60_000) }],
  });
  const parsed = response.status === 200 ? parseLocalNote(response.data.text ?? "") : null;
  if (!parsed) return null;
  return {
    id: `local:${recording.id}`,
    ...parsed,
    transcript,
    startedAt: recording.startedAt,
    durationSec:
      recording.durationSec ??
      Math.round(recording.clips.reduce((sum, clip) => sum + clip.seconds, 0)),
  };
}

/** Markdown handed to an agent when a meeting is used in a thread. */
export function meetingMarkdown(meeting: ServerMeeting): string {
  const lines = [`# ${meeting.title}`, ""];
  const when = new Date(meeting.startedAt);
  lines.push(
    `Recorded ${when.toISOString().slice(0, 16).replace("T", " ")} UTC` +
      (meeting.durationSec ? `, ${Math.round(meeting.durationSec / 60)} min` : ""),
    "",
  );
  if (meeting.summary) lines.push("## Summary", "", meeting.summary.trim(), "");
  if (meeting.actionItems?.length) {
    lines.push("## Action items", "");
    for (const item of meeting.actionItems) {
      const meta = [item.counterpart, item.due].filter(Boolean).join(", ");
      lines.push(`- ${item.title}${meta ? ` (${meta})` : ""}`);
    }
    lines.push("");
  }
  if (meeting.transcript) lines.push("## Transcript", "", meeting.transcript.trim(), "");
  return lines.join("\n");
}
