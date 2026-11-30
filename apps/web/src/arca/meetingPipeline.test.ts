import { describe, expect, it } from "vite-plus/test";

import type { LocalRecording } from "./arcaBridge";
import { joinTranscript, meetingMarkdown, processRecording } from "./meetingPipeline";

const recording: LocalRecording = {
  id: "2026-11-30-abcd1234",
  startedAt: "2026-11-30T09:00:00.000Z",
  durationSec: 300,
  systemAudio: false,
  state: "recorded",
  clips: [
    { index: 0, seconds: 240, text: "already done" },
    { index: 1, seconds: 60 },
  ],
};

function fakeBridge(transcribeStatuses: number[]) {
  const calls: string[] = [];
  const updates: unknown[] = [];
  return {
    calls,
    updates,
    bridge: {
      transcribeClip: async (_id: string, clip: number) => {
        calls.push(`clip-${clip}`);
        const status = transcribeStatuses.shift() ?? 200;
        return status === 200
          ? { status, data: { text: "second part" } }
          : { status, data: { error: "boom" } };
      },
      updateRecording: async (_id: string, patch: unknown) => {
        updates.push(patch);
        return null;
      },
      api: async <T>(method: string, path: string, body?: unknown) => {
        calls.push(`${method} ${path} ${JSON.stringify(body)}`);
        return {
          status: 200,
          data: { meeting: { id: "m1", title: "Standup", startedAt: recording.startedAt } } as T,
        };
      },
    },
  };
}

describe("processRecording", () => {
  it("skips transcribed clips, retries a 503, and posts the joined transcript", async () => {
    const { bridge, calls, updates } = fakeBridge([503, 200]);
    const result = await processRecording(bridge, recording, {
      language: null,
      onProgress: () => {},
      wait: async () => {},
    });
    expect(result).toEqual({ ok: true, meeting: expect.objectContaining({ id: "m1" }) });
    expect(calls.filter((c) => c.startsWith("clip"))).toEqual(["clip-1", "clip-1"]);
    expect(calls.at(-1)).toContain('"transcript":"already done\\nsecond part"');
    expect(updates.at(-1)).toEqual({ state: "done", meetingId: "m1", title: "Standup" });
  });

  it("stops on 429 without retrying and records the error", async () => {
    const { bridge, calls, updates } = fakeBridge([429]);
    const result = await processRecording(bridge, recording, {
      language: null,
      onProgress: () => {},
      wait: async () => {},
    });
    expect(result.ok).toBe(false);
    expect(calls).toEqual(["clip-1"]);
    expect(updates.at(-1)).toMatchObject({ state: "error" });
  });
});

describe("meeting text", () => {
  it("joins clips in order and renders markdown sections", () => {
    expect(
      joinTranscript({
        clips: [
          { index: 1, seconds: 1, text: "b" },
          { index: 0, seconds: 1, text: "a" },
        ],
      }),
    ).toBe("a\nb");
    const md = meetingMarkdown({
      id: "m",
      title: "Sync",
      startedAt: "2026-11-30T09:00:00.000Z",
      durationSec: 600,
      summary: "Agreed.",
      actionItems: [{ title: "Ship it", due: "2026-12-01", counterpart: "Joon" }],
      transcript: "hello",
    });
    expect(md).toContain("# Sync");
    expect(md).toContain("- Ship it (Joon, 2026-12-01)");
    expect(md).toContain("## Transcript");
  });
});
