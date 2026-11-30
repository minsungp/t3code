// @effect-diagnostics nodeBuiltinImport:off -- the recordings module is synchronous Node file IO
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { describe, expect, it } from "vite-plus/test";

import * as Recordings from "./arcaRecordings.ts";

function tempRoot() {
  return NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "arca-rec-"));
}

describe("arca recordings", () => {
  it("recovers a recording cut off mid-capture from the clips on disk", () => {
    const root = tempRoot();
    const id = "2026-11-30-deadbeef";
    Recordings.writeMeta(root, {
      id,
      startedAt: "2026-11-30T09:00:00.000Z",
      durationSec: null,
      systemAudio: false,
      state: "recording",
      clips: [{ index: 0, seconds: 240 }],
    });
    Recordings.appendClipBytes(root, id, 0, new Uint8Array([1, 2]));
    // Clip 1 reached disk, but the crash came before its length was recorded.
    Recordings.appendClipBytes(root, id, 1, new Uint8Array([3]));
    Recordings.appendClipBytes(root, id, 1, new Uint8Array([4]));

    expect(Recordings.listRecordings(root, id)[0]!.state).toBe("recording");
    const [recovered] = Recordings.listRecordings(root, null);
    expect(recovered).toMatchObject({ state: "recorded", recovered: true });
    expect(recovered!.clips.map((clip) => clip.index)).toEqual([0, 1]);
    expect([...NodeFS.readFileSync(Recordings.clipPath(root, id, 1))]).toEqual([3, 4]);
    NodeFS.rmSync(root, { recursive: true, force: true });
  });

  it("makes a transcription cut off by a quit retryable, keeping saved clip texts", () => {
    const root = tempRoot();
    const id = "2026-11-30-cafef00d";
    Recordings.writeMeta(root, {
      id,
      startedAt: "2026-11-30T10:00:00.000Z",
      durationSec: 60,
      systemAudio: false,
      state: "transcribing",
      clips: [{ index: 0, seconds: 60, text: "kept" }],
    });
    const [meta] = Recordings.listRecordings(root, null);
    expect(meta).toMatchObject({ state: "recorded", clips: [{ index: 0, text: "kept" }] });
    Recordings.transcribing.add(id);
    Recordings.writeMeta(root, { ...meta!, state: "transcribing" });
    expect(Recordings.listRecordings(root, null)[0]!.state).toBe("transcribing");
    Recordings.transcribing.delete(id);
    NodeFS.rmSync(root, { recursive: true, force: true });
  });

  it("rejects ids and clip indexes that could escape the folder", () => {
    expect(() => Recordings.recordingDir("/tmp", "../etc")).toThrow();
    expect(() => Recordings.clipPath("/tmp", "2026-11-30-deadbeef", -1)).toThrow();
    expect(Recordings.isRecordingId("2026-11-30-deadbeef")).toBe(true);
  });
});
