// Arca T: typed access to the desktop bridge (apps/desktop/src/arca/arcaPreload.ts). The Arca
// device token stays in Electron's main process; every call here is an IPC round trip.

export interface ArcaStatus {
  readonly linked: boolean;
  readonly hasDevice: boolean;
  readonly email?: string | null;
  readonly plan?: string | null;
  readonly status?: number;
  readonly error?: string | null;
}

export interface ArcaApiResult<T = unknown> {
  readonly status: number;
  readonly data: T;
}

export type RecordingState = "recording" | "recorded" | "transcribing" | "done" | "error";

export interface RecordingClip {
  readonly index: number;
  readonly seconds: number;
  readonly text?: string;
}

export interface LocalRecording {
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
  readonly note?: import("./meetingPipeline").ServerMeeting;
}

export type RecorderState =
  | { readonly recording: false }
  | {
      readonly recording: true;
      readonly id: string;
      readonly startedAt: number;
      readonly systemAudio: boolean;
      readonly systemAudioError: string | null;
      readonly stopping: boolean;
    };

export interface RecordingPatch {
  readonly state?: Exclude<RecordingState, "recording">;
  readonly transcript?: string;
  readonly meetingId?: string;
  readonly title?: string;
  readonly error?: string;
  readonly note?: import("./meetingPipeline").ServerMeeting;
  readonly clipTexts?: ReadonlyArray<{ readonly index: number; readonly text: string }>;
}

export interface ArcaBridge {
  status(): Promise<ArcaStatus>;
  signIn(): Promise<{ ok: boolean; error?: string }>;
  signOut(): Promise<{ ok: boolean }>;
  api<T = unknown>(
    method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
    path: string,
    body?: unknown,
  ): Promise<ArcaApiResult<T>>;
  startRecording(
    systemAudio: boolean,
  ): Promise<{ ok: boolean; error?: string; state: RecorderState }>;
  stopRecording(): Promise<{ ok: boolean; id: string | null }>;
  recorderState(): Promise<RecorderState>;
  listRecordings(): Promise<LocalRecording[]>;
  updateRecording(id: string, patch: RecordingPatch): Promise<LocalRecording | null>;
  removeRecording(id: string): Promise<{ ok: boolean }>;
  transcribeClip(
    id: string,
    clip: number,
    language: string | null,
  ): Promise<ArcaApiResult<{ text?: string; error?: string }>>;
  onRecorderState(listener: (state: RecorderState) => void): () => void;
  onToggleRecording(listener: () => void): () => void;
  readonly recordingShortcut: string;
}

declare global {
  interface Window {
    arcaBridge?: ArcaBridge;
  }
}

export function readArcaBridge(): ArcaBridge | null {
  return typeof window === "undefined" ? null : (window.arcaBridge ?? null);
}

/** `CommandOrControl+Shift+Alt+M` → `⌥⇧⌘M` on a Mac, `Ctrl+Shift+Alt+M` elsewhere. */
export function formatAccelerator(accelerator: string, mac: boolean): string {
  const parts = accelerator.split("+");
  if (!mac) return parts.map((part) => (part === "CommandOrControl" ? "Ctrl" : part)).join("+");
  const symbol: Record<string, string> = {
    CommandOrControl: "⌘",
    Shift: "⇧",
    Alt: "⌥",
    Control: "⌃",
  };
  const order = ["Control", "Alt", "Shift", "CommandOrControl"];
  const modifiers = parts.filter((part) => part in symbol);
  const keys = parts.filter((part) => !(part in symbol));
  return (
    modifiers
      .toSorted((a, b) => order.indexOf(a) - order.indexOf(b))
      .map((m) => symbol[m])
      .join("") + keys.join("")
  );
}
