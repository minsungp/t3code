// @effect-diagnostics nodeBuiltinImport:off -- Arca T: synchronous appends so each audio chunk is on disk before the next arrives.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

// Arca T: meeting recordings on disk. Each recording is a folder of self-contained webm clips
// plus meta.json, written as audio arrives, so a crash loses at most the last few seconds.

export type RecordingState = "recording" | "recorded" | "transcribing" | "done" | "error";

export interface RecordingClip {
  readonly index: number;
  readonly seconds: number;
  readonly text?: string;
}

export interface RecordingMeta {
  readonly id: string;
  readonly startedAt: string;
  readonly durationSec: number | null;
  readonly systemAudio: boolean;
  readonly state: RecordingState;
  readonly recovered?: boolean;
  readonly clips: ReadonlyArray<RecordingClip>;
  readonly transcript?: string;
  readonly meetingId?: string;
  readonly title?: string;
  readonly error?: string;
  /** A note written on this Mac while signed out. */
  readonly note?: unknown;
}

const ID_PATTERN = /^[a-z0-9-]{8,64}$/;

export function isRecordingId(id: string): boolean {
  return ID_PATTERN.test(id);
}

export function recordingDir(root: string, id: string): string {
  if (!isRecordingId(id)) throw new Error(`Bad recording id: ${id}`);
  return NodePath.join(root, id);
}

export function clipPath(root: string, id: string, index: number): string {
  if (!Number.isInteger(index) || index < 0 || index > 10_000) throw new Error("Bad clip index");
  return NodePath.join(recordingDir(root, id), `clip-${index}.webm`);
}

export function readMeta(root: string, id: string): RecordingMeta | null {
  try {
    return JSON.parse(
      NodeFS.readFileSync(NodePath.join(recordingDir(root, id), "meta.json"), "utf8"),
    ) as RecordingMeta;
  } catch {
    return null;
  }
}

export function writeMeta(root: string, meta: RecordingMeta): RecordingMeta {
  const dir = recordingDir(root, meta.id);
  NodeFS.mkdirSync(dir, { recursive: true });
  const file = NodePath.join(dir, "meta.json");
  NodeFS.writeFileSync(`${file}.tmp`, JSON.stringify(meta, null, 2));
  NodeFS.renameSync(`${file}.tmp`, file);
  return meta;
}

export function updateMeta(
  root: string,
  id: string,
  patch: Partial<Omit<RecordingMeta, "id">>,
): RecordingMeta | null {
  const current = readMeta(root, id);
  return current ? writeMeta(root, { ...current, ...patch }) : null;
}

/** Clips that reached disk but whose `seconds` never arrived (a crash mid-clip) still count. */
export function clipsOnDisk(root: string, meta: RecordingMeta): RecordingClip[] {
  const known = new Map(meta.clips.map((clip) => [clip.index, clip]));
  let names: string[] = [];
  try {
    names = NodeFS.readdirSync(recordingDir(root, meta.id));
  } catch {
    return [...known.values()];
  }
  for (const name of names) {
    const match = /^clip-(\d+)\.webm$/.exec(name);
    if (!match) continue;
    const index = Number(match[1]);
    if (!known.has(index)) known.set(index, { index, seconds: 0 });
  }
  return [...known.values()].toSorted((a, b) => a.index - b.index);
}

/**
 * Everything on disk, newest first. A recording still marked `recording` when no capture is
 * running was cut off by a crash or quit: it becomes `recorded` (recovered) so it can be
 * transcribed from what reached disk.
 */
/** Recordings this process is transcribing right now; anything else marked so was cut off. */
export const transcribing = new Set<string>();

export function listRecordings(root: string, activeId: string | null): RecordingMeta[] {
  let ids: string[] = [];
  try {
    ids = NodeFS.readdirSync(root).filter(isRecordingId);
  } catch {
    return [];
  }
  const metas: RecordingMeta[] = [];
  for (const id of ids) {
    let meta = readMeta(root, id);
    if (!meta) continue;
    // A transcription the app was doing when it closed is not running any more: make it
    // retryable. Clip texts already saved are kept, so a retry only redoes the rest.
    if (meta.state === "transcribing" && !transcribing.has(meta.id)) {
      meta = writeMeta(root, { ...meta, state: "recorded" });
    }
    if (meta.state === "recording" && meta.id !== activeId) {
      meta = writeMeta(root, {
        ...meta,
        state: "recorded",
        recovered: true,
        clips: clipsOnDisk(root, meta),
      });
    }
    metas.push(meta);
  }
  return metas.toSorted((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export function appendClipBytes(root: string, id: string, index: number, bytes: Uint8Array) {
  NodeFS.appendFileSync(clipPath(root, id, index), bytes);
}

export function removeRecording(root: string, id: string) {
  NodeFS.rmSync(recordingDir(root, id), { recursive: true, force: true });
}
