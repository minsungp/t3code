import { LegendList } from "@legendapp/list/react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { msg, useGT } from "gt-react";
import { m } from "../i18n/messages";
import {
  ChevronDownIcon,
  SendIcon,
  MessageSquarePlusIcon,
  MicIcon,
  RotateCcwIcon,
  SquareIcon,
  Trash2Icon,
} from "lucide-react";
import { useEffect, useState } from "react";

import { SettingsGroup } from "../components/settings/SettingsGroup";
import { Button } from "../components/ui/button";
import { Menu, MenuGroupLabel, MenuItem, MenuPopup, MenuTrigger } from "../components/ui/menu";
import { Spinner } from "../components/ui/spinner";
import { Switch } from "../components/ui/switch";
import { cn } from "../lib/utils";
import { readArcaBridge, type LocalRecording } from "./arcaBridge";
import { refreshRecordings, toggleRecording, transcribeRecording } from "./arcaRecorder";
import { useArcaLiveStore, useArcaUiStore } from "./arcaStore";
import { ArcaPageHeader, EmptyNote } from "./arcaUi";
import type { ServerMeeting } from "./meetingPipeline";
import { refreshArcaPath, useArcaGet, useArcaStatus } from "./useArcaAccount";
import {
  actionItemPrompt,
  useRecentThreads,
  useSendToThread,
  useUseMeetingInThread,
} from "./useMeetingInThread";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";

// Arca T: Meeting. One list of everything recorded (local recordings still on their way, and
// Arca's meeting notes), and the selected note beside it.

export interface MeetingRow {
  readonly key: string;
  readonly title: string;
  readonly startedAt: string;
  readonly durationSec: number | null;
  readonly status: "recording" | "pending" | "transcribing" | "error" | "note";
  readonly recordingId?: string;
  readonly meetingId?: string;
}

export function mergeMeetingRows(
  recordings: ReadonlyArray<LocalRecording>,
  meetings: ReadonlyArray<ServerMeeting>,
  processing: ReadonlySet<string>,
): MeetingRow[] {
  const rows = new Map<string, MeetingRow>();
  for (const meeting of meetings) {
    rows.set(`server:${meeting.id}`, {
      key: `server:${meeting.id}`,
      title: meeting.title,
      startedAt: meeting.startedAt,
      durationSec: meeting.durationSec ?? null,
      status: "note",
      meetingId: meeting.id,
    });
  }
  for (const recording of recordings) {
    if (recording.meetingId) {
      const key = `server:${recording.meetingId}`;
      if (!rows.has(key)) {
        rows.set(key, {
          key,
          title: recording.title ?? m(msg("Meeting note")),
          startedAt: recording.startedAt,
          durationSec: recording.durationSec,
          status: "note",
          meetingId: recording.meetingId,
          recordingId: recording.id,
        });
      }
      continue;
    }
    rows.set(`local:${recording.id}`, {
      key: `local:${recording.id}`,
      title: recording.recovered ? m(msg("Recovered recording")) : m(msg("Recording")),
      startedAt: recording.startedAt,
      durationSec: recording.durationSec,
      status:
        recording.state === "recording"
          ? "recording"
          : processing.has(recording.id) || recording.state === "transcribing"
            ? "transcribing"
            : recording.state === "error"
              ? "error"
              : "pending",
      recordingId: recording.id,
    });
  }
  return [...rows.values()].toSorted((a, b) => b.startedAt.localeCompare(a.startedAt));
}

function formatDuration(seconds: number | null) {
  if (!seconds) return "";
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return m ? `${m} min` : `${s}s`;
}

function formatWhen(iso: string) {
  const date = new Date(iso);
  return `${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })} ${date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

export function ArcaMeeting() {
  const gt = useGT();
  const bridge = readArcaBridge();
  const { status } = useArcaStatus();
  const recordings = useArcaLiveStore((state) => state.recordings);
  const processing = useArcaLiveStore((state) => state.processing);
  const recorder = useArcaLiveStore((state) => state.recorder);
  const systemAudio = useArcaUiStore((state) => state.systemAudio);
  const setSystemAudio = useArcaUiStore((state) => state.setSystemAudio);
  const selectedKey = useArcaUiStore((state) => state.selectedMeetingKey);
  const selectMeeting = useArcaUiStore((state) => state.selectMeeting);
  const listPath = status?.linked ? "/api/arca/team/meetings" : null;
  const list = useArcaGet<{ meetings?: ServerMeeting[]; error?: string }>(listPath);
  const meetingCount = recordings.filter((r) => r.state === "done").length;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a recording that just became a note appears in Arca's list; refetch it then
  useEffect(() => {
    if (meetingCount > 0 && listPath) void refreshArcaPath(listPath);
  }, [meetingCount, listPath]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- local recordings live on disk in the main process
  useEffect(() => {
    void refreshRecordings();
  }, []);

  const rows = mergeMeetingRows(recordings, list.result?.data.meetings ?? [], processing);
  const selected = rows.find((row) => row.key === selectedKey) ?? rows[0] ?? null;

  if (!bridge) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <ArcaPageHeader title={gt("Meeting")} />
        <div className="p-6">
          <EmptyNote title={gt("Open Arca on your Mac")}>
            {gt(
              "Recording needs the desktop app: audio is saved on this Mac before it is transcribed.",
            )}
          </EmptyNote>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ArcaPageHeader
        title={gt("Meeting")}
        subtitle={rows.length ? String(rows.length) : undefined}
        action={
          <>
            <label className="hidden items-center gap-2 text-xs text-muted-foreground sm:flex">
              <Switch
                size="sm"
                checked={systemAudio}
                disabled={recorder.recording}
                onCheckedChange={setSystemAudio}
              />
              {gt("Include system audio")}
            </label>
            <Button
              size="sm"
              variant={recorder.recording ? "destructive" : "default"}
              disabled={recorder.recording && recorder.stopping}
              onClick={() => void toggleRecording()}
            >
              {recorder.recording ? <SquareIcon className="fill-current" /> : <MicIcon />}
              {recorder.recording ? (
                <RecordingClock startedAt={recorder.startedAt} />
              ) : (
                gt("Record")
              )}
            </Button>
          </>
        }
      />
      {status && !status.linked ? (
        <div className="border-b border-border/60 bg-muted/30 px-5 py-2 text-xs text-muted-foreground">
          {gt("Recordings are saved on this Mac. Sign in on Home to turn them into Arca notes.")}
        </div>
      ) : null}
      {list.result && list.result.status !== 200 && status?.linked ? (
        <div className="border-b border-border/60 bg-muted/30 px-5 py-2 text-xs text-muted-foreground">
          {gt("Arca meeting notes unavailable")} (
          {list.result.data.error ?? `HTTP ${list.result.status}`})
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1 max-md:flex-col">
        <div className="flex min-h-0 w-full shrink-0 flex-col border-border/60 max-md:h-[40%] max-md:border-b md:w-72 md:border-r">
          {rows.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">
              {gt("No meetings yet. Press Record when a meeting starts.")}
            </p>
          ) : (
            <LegendList<MeetingRow>
              data={rows}
              keyExtractor={(row) => row.key}
              estimatedItemSize={56}
              extraData={selected?.key}
              className="min-h-0 flex-1 p-1.5"
              renderItem={({ item }) => (
                <MeetingListRow
                  row={item}
                  selected={item.key === selected?.key}
                  onSelect={() => selectMeeting(item.key)}
                />
              )}
            />
          )}
        </div>
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          {selected ? <MeetingDetail row={selected} recordings={recordings} /> : null}
        </div>
      </div>
    </div>
  );
}

function RecordingClock({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one-second tick for the visible recording clock
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  return (
    <span className="tabular-nums">{`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}</span>
  );
}

function MeetingListRow({
  row,
  selected,
  onSelect,
}: {
  row: MeetingRow;
  selected: boolean;
  onSelect: () => void;
}) {
  const gt = useGT();
  const badge =
    row.status === "recording"
      ? gt("Recording")
      : row.status === "transcribing"
        ? gt("Transcribing")
        : row.status === "pending"
          ? gt("Not transcribed")
          : row.status === "error"
            ? gt("Failed")
            : null;
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "flex w-full flex-col gap-0.5 rounded-lg px-3 py-2 text-left hover:bg-black/[0.035] dark:hover:bg-white/[0.06]",
        selected && "bg-black/[0.05] dark:bg-white/[0.09]",
      )}
    >
      <span className="flex w-full items-center gap-2">
        {row.status === "recording" ? (
          <span className="size-1.5 shrink-0 rounded-full bg-primary" />
        ) : null}
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{row.title}</span>
      </span>
      <span className="flex gap-1.5 text-xs text-muted-foreground">
        <span>{formatWhen(row.startedAt)}</span>
        {row.durationSec ? <span>· {formatDuration(row.durationSec)}</span> : null}
        {badge ? (
          <span className={cn(row.status === "error" && "text-destructive")}>· {badge}</span>
        ) : null}
      </span>
    </button>
  );
}

function MeetingDetail({
  row,
  recordings,
}: {
  row: MeetingRow;
  recordings: ReadonlyArray<LocalRecording>;
}) {
  const recording = recordings.find((entry) => entry.id === row.recordingId);
  if (recording?.note) return <NoteView meeting={recording.note} />;
  if (row.meetingId) return <ServerMeetingDetail meetingId={row.meetingId} />;
  return recording ? <LocalRecordingDetail recording={recording} row={row} /> : null;
}

function LocalRecordingDetail({ recording, row }: { recording: LocalRecording; row: MeetingRow }) {
  const gt = useGT();
  const progress = useArcaLiveStore((state) => state.progress[recording.id]);
  const busy = row.status === "transcribing" || row.status === "recording";
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5 px-6 py-6">
      <div>
        <h2 className="text-lg font-semibold">{row.title}</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {formatWhen(recording.startedAt)}
          {recording.durationSec ? ` · ${formatDuration(recording.durationSec)}` : ""}
          {` · ${recording.clips.length} ${recording.clips.length === 1 ? gt("clip") : gt("clips")} ${gt("saved on this Mac")}`}
          {recording.systemAudio ? ` · ${gt("mic + system audio")}` : ` · ${gt("mic")}`}
        </p>
      </div>
      {row.status === "recording" ? (
        <EmptyNote title={gt("Recording")}>
          {gt("Audio is written to disk every few seconds.")}
        </EmptyNote>
      ) : row.status === "transcribing" ? (
        <SettingsGroup className="flex items-center gap-3 px-4 py-3.5 text-sm">
          <Spinner className="size-4" />
          {progress ?? gt("Transcribing")}
        </SettingsGroup>
      ) : (
        <EmptyNote
          title={row.status === "error" ? gt("Transcription failed") : gt("Not transcribed yet")}
        >
          {recording.error ??
            (recording.recovered
              ? gt(
                  "This recording was cut off when the app closed. What reached disk can still be transcribed.",
                )
              : gt("Transcribe it through Arca to get the note."))}
        </EmptyNote>
      )}
      <div className="flex gap-2">
        <Button disabled={busy} onClick={() => void transcribeRecording(recording.id)}>
          <RotateCcwIcon />
          {row.status === "error" ? gt("Retry") : gt("Transcribe")}
        </Button>
        <Button
          variant="ghost-destructive"
          disabled={busy}
          onClick={async () => {
            if (!window.confirm(gt("Delete this recording from this Mac? This can't be undone.")))
              return;
            await readArcaBridge()?.removeRecording(recording.id);
            await refreshRecordings();
          }}
        >
          <Trash2Icon />
          {gt("Delete")}
        </Button>
      </div>
      {recording.transcript ? <Transcript text={recording.transcript} /> : null}
    </div>
  );
}

function ServerMeetingDetail({ meetingId }: { meetingId: string }) {
  const gt = useGT();
  const { result } = useArcaGet<{ meeting?: ServerMeeting; error?: string }>(
    `/api/arca/team/meetings/${encodeURIComponent(meetingId)}`,
  );
  if (result === null) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }
  const meeting = result.data.meeting;
  if (result.status !== 200 || !meeting) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-6">
        <EmptyNote title={gt("Could not open this note")}>
          {gt("{error} (HTTP {status})", {
            error: result.data.error ?? gt("Arca returned an error."),
            status: result.status,
          })}
        </EmptyNote>
      </div>
    );
  }
  return <NoteView meeting={meeting} />;
}

function NoteView({ meeting }: { meeting: ServerMeeting }) {
  const gt = useGT();
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5 px-6 py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{meeting.title}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {formatWhen(meeting.startedAt)}
            {meeting.durationSec ? ` · ${formatDuration(meeting.durationSec)}` : ""}
          </p>
        </div>
        <UseInThreadButton meeting={meeting} />
      </div>
      {meeting.summary ? (
        <section className="space-y-1.5">
          <h3 className="text-xs font-medium text-muted-foreground">{gt("Summary")}</h3>
          <p className="whitespace-pre-wrap text-sm leading-relaxed select-text">
            {meeting.summary}
          </p>
        </section>
      ) : null}
      <section className="space-y-1.5">
        <h3 className="text-xs font-medium text-muted-foreground">{gt("Action items")}</h3>
        {meeting.actionItems?.length ? (
          <SettingsGroup>
            {meeting.actionItems.map((item) => (
              <ActionItemRow
                key={`${item.title}:${item.due ?? ""}`}
                item={item}
                meeting={meeting}
              />
            ))}
          </SettingsGroup>
        ) : (
          <p className="text-sm text-muted-foreground">
            {gt("No action items found in this meeting.")}
          </p>
        )}
      </section>
      {meeting.transcript ? <Transcript text={meeting.transcript} /> : null}
    </div>
  );
}

function Transcript({ text }: { text: string }) {
  const gt = useGT();
  return (
    <details className="group rounded-xl border border-border/60 bg-card/40">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium">
        {gt("Transcript")}
      </summary>
      <div className="max-h-[60vh] overflow-y-auto border-t border-border/50 px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap select-text">
        {text}
      </div>
    </details>
  );
}

type ActionItem = NonNullable<ServerMeeting["actionItems"]>[number];

/** One action item: already a task on Home (Arca made it with the note), sendable to a thread. */
function ActionItemRow({ item, meeting }: { item: ActionItem; meeting: ServerMeeting }) {
  const gt = useGT();
  const focusQuote = useArcaUiStore((state) => state.focusQuote);
  const focused = focusQuote !== null && focusQuote === item.title;
  const send = useSendToThread();
  const threads = useRecentThreads();
  const lastThread = useArcaUiStore((state) => state.lastThread);
  const target = lastThread
    ? threads.find(
        (t) => t.environmentId === lastThread.environmentId && t.id === lastThread.threadId,
      )
    : threads[0];
  const prompt = actionItemPrompt(item, meeting);
  return (
    <div
      ref={(node) => {
        if (focused && node) node.scrollIntoView({ block: "center" });
      }}
      className={cn(
        "group flex items-center gap-3 px-3.5 py-2.5 text-sm transition-colors",
        focused && "bg-primary/8",
      )}
    >
      <span className="min-w-0 flex-1 select-text">{item.title}</span>
      <span className="shrink-0 text-xs text-muted-foreground">
        {[item.counterpart, item.due].filter(Boolean).join(" · ")}
      </span>
      {target ? (
        <div className="flex shrink-0 items-center opacity-0 group-hover:opacity-100 focus-within:opacity-100">
          <SharedTooltipTrigger
            label={gt("Send to {thread}", { thread: target.title || gt("Untitled thread") })}
            render={
              <Button
                size="xs"
                variant="ghost"
                onClick={() => send(scopeThreadRef(target.environmentId, target.id), prompt)}
              >
                <SendIcon />
                {gt("Send to thread")}
              </Button>
            }
          />
          <Menu>
            <MenuTrigger
              render={<Button size="icon-xs" variant="ghost" aria-label={gt("Choose a thread")} />}
            >
              <ChevronDownIcon />
            </MenuTrigger>
            <MenuPopup align="end" className="max-w-80">
              <MenuGroupLabel>{gt("Send to")}</MenuGroupLabel>
              {threads.map((thread) => (
                <MenuItem
                  key={`${thread.environmentId}:${thread.id}`}
                  onClick={() => send(scopeThreadRef(thread.environmentId, thread.id), prompt)}
                >
                  <span className="min-w-0 truncate">{thread.title || gt("Untitled thread")}</span>
                </MenuItem>
              ))}
            </MenuPopup>
          </Menu>
        </div>
      ) : null}
    </div>
  );
}

function UseInThreadButton({ meeting }: { meeting: ServerMeeting }) {
  const gt = useGT();
  const threads = useRecentThreads();
  const useInThread = useUseMeetingInThread();
  return (
    <Menu>
      <MenuTrigger render={<Button size="sm" variant="outline" />}>
        <MessageSquarePlusIcon />
        {gt("Use in thread")}
      </MenuTrigger>
      <MenuPopup align="end" className="max-w-80">
        <MenuGroupLabel>{gt("Attach this note to")}</MenuGroupLabel>
        {threads.length === 0 ? (
          <MenuItem disabled>{gt("No threads yet")}</MenuItem>
        ) : (
          threads.map((thread) => (
            <MenuItem
              key={`${thread.environmentId}:${thread.id}`}
              onClick={() => useInThread(scopeThreadRef(thread.environmentId, thread.id), meeting)}
            >
              <span className="min-w-0 truncate">{thread.title || gt("Untitled thread")}</span>
            </MenuItem>
          ))
        )}
      </MenuPopup>
    </Menu>
  );
}
