// @effect-diagnostics nodeBuiltinImport:off globalDate:off cryptoRandomUUID:off globalFetch:off -- Arca T: a self-contained Electron boundary (safeStorage file, multipart upload to Arca, recording files) kept out of upstream services so the fork merges cleanly.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import * as Electron from "electron";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as HostProcess from "@t3tools/shared/HostProcess";

import * as ElectronWindow from "../electron/ElectronWindow.ts";
import * as DesktopIpc from "../ipc/DesktopIpc.ts";
import * as Channels from "./arcaChannels.ts";
import { CAPTURE_PAGE_HTML } from "./arcaCapturePage.ts";
import * as Recordings from "./arcaRecordings.ts";
import { arcaRequestUrl } from "./arcaRoutes.ts";

// Arca T: the Arca account and meeting recorder live in the main process. The device token is
// encrypted with safeStorage and never reaches a renderer; renderers call allow-listed Arca
// routes through IPC. Same identity model as the Arca apps: mint a device token, link it to the
// account through Google sign-in in the browser, then send it as `x-arca-device`.

const ARCA_API_BASE = process.env.ARCA_API_BASE?.trim() || "https://arca-the-zone-bio.vercel.app";

const arcaDir = () => NodePath.join(Electron.app.getPath("userData"), "arca");
const recordingsRoot = () => NodePath.join(arcaDir(), "recordings");
const tokenFile = () => NodePath.join(arcaDir(), "device.bin");

function readToken(): string | null {
  try {
    const raw = NodeFS.readFileSync(tokenFile());
    return Electron.safeStorage.decryptString(raw);
  } catch {
    return null;
  }
}

function writeToken(token: string) {
  // Never store the token in plain text: without OS encryption there is no token.
  if (!Electron.safeStorage.isEncryptionAvailable()) {
    throw new Error("The system keychain is unavailable, so Arca can't store its sign-in.");
  }
  NodeFS.mkdirSync(arcaDir(), { recursive: true });
  NodeFS.writeFileSync(tokenFile(), Electron.safeStorage.encryptString(token), { mode: 0o600 });
}

async function deviceToken(): Promise<string> {
  const existing = readToken();
  if (existing) return existing;
  const response = await Electron.net.fetch(`${ARCA_API_BASE}/api/arca/device`, {
    method: "POST",
  });
  if (!response.ok) throw new Error(`Arca device sign-up failed (HTTP ${response.status}).`);
  const minted = (await response.json()) as { token?: unknown };
  if (typeof minted.token !== "string") throw new Error("Arca returned no device token.");
  writeToken(minted.token);
  return minted.token;
}

interface ApiResult {
  readonly status: number;
  readonly data: unknown;
}

async function arcaApi(method: string, path: string, body?: unknown): Promise<ApiResult> {
  const url = arcaRequestUrl(ARCA_API_BASE, method, path);
  if (!url)
    return { status: 0, data: { error: `Not an Arca route this app uses: ${method} ${path}` } };
  try {
    const token = await deviceToken();
    const response = await Electron.net.fetch(url.href, {
      method,
      // A redirect would carry the device token somewhere else.
      redirect: "error",
      headers: {
        "x-arca-device": token,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? null : JSON.stringify(body),
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    return { status: response.status, data };
  } catch (error) {
    return { status: 0, data: { error: error instanceof Error ? error.message : String(error) } };
  }
}

interface ActiveRecording {
  readonly id: string;
  readonly startedAt: number;
  readonly systemAudio: boolean;
  readonly systemAudioError: string | null;
  stopping: boolean;
}

let captureWindow: Electron.BrowserWindow | null = null;
let captureReady: Promise<void> | null = null;
let active: ActiveRecording | null = null;
let hostPlatform: NodeJS.Platform = "darwin";
let createWindow:
  | ((options: Electron.BrowserWindowConstructorOptions) => Promise<Electron.BrowserWindow>)
  | null = null;
/** Set before the first await, so a second Record press can't start a second capture. */
let starting = false;
let pendingStart:
  | ((result: {
      ok: boolean;
      error?: string;
      systemAudio?: boolean;
      systemAudioError?: string | null;
    }) => void)
  | null = null;
let pendingStop: (() => void) | null = null;

function broadcast(channel: string, payload?: unknown) {
  for (const window of Electron.BrowserWindow.getAllWindows()) {
    if (window !== captureWindow && !window.isDestroyed())
      window.webContents.send(channel, payload);
  }
}

function recorderState() {
  return active
    ? {
        recording: true as const,
        id: active.id,
        startedAt: active.startedAt,
        systemAudio: active.systemAudio,
        systemAudioError: active.systemAudioError,
        stopping: active.stopping,
      }
    : { recording: false as const };
}

function publishRecorderState() {
  broadcast(Channels.ARCA_RECORDER_EVENT, recorderState());
}

async function ensureCaptureWindow(): Promise<void> {
  if (captureWindow && !captureWindow.isDestroyed() && captureReady) return captureReady;
  const session = Electron.session.fromPartition("arca-capture");
  session.setPermissionRequestHandler((_contents, permission, callback) =>
    callback(permission === "media" || permission === "display-capture"),
  );
  // System audio: macOS 13+ hands Chromium a loopback track through ScreenCaptureKit. The
  // screen video is required by the API and discarded by the page.
  session.setDisplayMediaRequestHandler((_request, callback) => {
    void Electron.desktopCapturer
      .getSources({ types: ["screen"] })
      .then(([source]) => (source ? callback({ video: source, audio: "loopback" }) : callback({})))
      .catch(() => callback({}));
  });
  const page = NodePath.join(arcaDir(), "capture.html");
  NodeFS.mkdirSync(arcaDir(), { recursive: true });
  NodeFS.writeFileSync(page, CAPTURE_PAGE_HTML);
  // Auxiliary, so T3 never picks it as the main window (Dock reopen, focus fallbacks).
  const options: Electron.BrowserWindowConstructorOptions = {
    show: false,
    webPreferences: {
      session,
      // Our own static page with no remote content; it needs ipcRenderer and no preload bundle.
      nodeIntegration: true,
      contextIsolation: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  };
  captureWindow = createWindow ? await createWindow(options) : new Electron.BrowserWindow(options);
  captureWindow.on("closed", () => {
    captureWindow = null;
    captureReady = null;
  });
  captureReady = new Promise<void>((resolve) => {
    Electron.ipcMain.once("arca:capture-ready", () => resolve());
  });
  void captureWindow.loadFile(page);
  return captureReady;
}

function fromCapture(event: Electron.IpcMainEvent): boolean {
  return captureWindow !== null && event.sender === captureWindow.webContents;
}

function installCaptureListeners() {
  Electron.ipcMain.on("arca:capture-started", (event, result) => {
    if (!fromCapture(event)) return;
    pendingStart?.(result);
    pendingStart = null;
  });
  Electron.ipcMain.on(
    "arca:capture-chunk",
    (event, chunk: { id: string; clip: number; bytes: Uint8Array }) => {
      if (!fromCapture(event) || chunk.id !== active?.id) return;
      Recordings.appendClipBytes(recordingsRoot(), chunk.id, chunk.clip, chunk.bytes);
    },
  );
  Electron.ipcMain.on(
    "arca:capture-clip",
    (event, clip: { id: string; clip: number; seconds: number }) => {
      if (!fromCapture(event)) return;
      const meta = Recordings.readMeta(recordingsRoot(), clip.id);
      if (!meta) return;
      const clips = [
        ...meta.clips.filter((c) => c.index !== clip.clip),
        { index: clip.clip, seconds: clip.seconds },
      ];
      Recordings.writeMeta(recordingsRoot(), {
        ...meta,
        clips: clips.toSorted((a, b) => a.index - b.index),
      });
    },
  );
  Electron.ipcMain.on("arca:capture-done", (event, done: { id: string | null }) => {
    if (!fromCapture(event)) return;
    if (done.id && active?.id === done.id) {
      Recordings.updateMeta(recordingsRoot(), done.id, {
        state: "recorded",
        durationSec: Math.round((Date.now() - active.startedAt) / 1000),
      });
    }
    active = null;
    pendingStop?.();
    pendingStop = null;
    publishRecorderState();
    // The hidden window exists only while recording, so it never counts as an app window.
    captureWindow?.destroy();
  });
}

async function startRecording(systemAudio: boolean) {
  if (active || starting) return { ok: false, error: "Already recording.", state: recorderState() };
  starting = true;
  try {
    return await startRecordingOnce(systemAudio);
  } finally {
    starting = false;
  }
}

async function startRecordingOnce(systemAudio: boolean) {
  if (hostPlatform === "darwin") {
    const granted = await Electron.systemPreferences.askForMediaAccess("microphone");
    if (!granted) {
      return {
        ok: false,
        error:
          "Microphone access is off. Turn it on in System Settings → Privacy & Security → Microphone.",
        state: recorderState(),
      };
    }
  }
  await ensureCaptureWindow();
  const id = `${new Date().toISOString().slice(0, 10)}-${crypto.randomUUID().slice(0, 8)}`;
  const startedAt = Date.now();
  Recordings.writeMeta(recordingsRoot(), {
    id,
    startedAt: new Date(startedAt).toISOString(),
    durationSec: null,
    systemAudio,
    state: "recording",
    clips: [],
  });
  const result = await new Promise<{
    ok: boolean;
    error?: string;
    systemAudio?: boolean;
    systemAudioError?: string | null;
  }>((resolve) => {
    pendingStart = resolve;
    // A user gesture lets getDisplayMedia run in a window nobody clicked.
    void captureWindow!.webContents.executeJavaScript(
      `start(${JSON.stringify({ id, systemAudio })})`,
      true,
    );
  });
  if (!result.ok) {
    Recordings.removeRecording(recordingsRoot(), id);
    return {
      ok: false,
      error: result.error ?? "Could not start recording.",
      state: recorderState(),
    };
  }
  Recordings.updateMeta(recordingsRoot(), id, { systemAudio: result.systemAudio === true });
  active = {
    id,
    startedAt,
    systemAudio: result.systemAudio === true,
    systemAudioError: result.systemAudioError ?? null,
    stopping: false,
  };
  publishRecorderState();
  return { ok: true, state: recorderState() };
}

/** One stop per recording: a second Stop waits for the same last clip to reach disk. */
let stopping: Promise<{ ok: true; id: string | null }> | null = null;

function stopRecording() {
  if (stopping) return stopping;
  if (!active || !captureWindow) return Promise.resolve({ ok: true as const, id: null });
  const id = active.id;
  active.stopping = true;
  publishRecorderState();
  stopping = new Promise<void>((resolve) => {
    pendingStop = resolve;
    captureWindow!.webContents.send("arca:capture-stop");
  })
    .then(() => ({ ok: true as const, id }))
    .finally(() => {
      stopping = null;
    });
  return stopping;
}

async function transcribeClip(
  id: string,
  clip: number,
  language: string | null,
): Promise<ApiResult> {
  const meta = Recordings.readMeta(recordingsRoot(), id);
  if (!meta) return { status: 404, data: { error: "Recording not found." } };
  let bytes: Buffer;
  try {
    bytes = NodeFS.readFileSync(Recordings.clipPath(recordingsRoot(), id, clip));
  } catch {
    return { status: 404, data: { error: `Clip ${clip} is missing on disk.` } };
  }
  const seconds = meta.clips.find((c) => c.index === clip)?.seconds ?? 0;
  const form = new FormData();
  form.set(
    "file",
    new Blob([new Uint8Array(bytes)], { type: "audio/webm" }),
    `meeting-${clip + 1}.webm`,
  );
  if (seconds > 0) form.set("audioSeconds", String(Math.round(seconds)));
  if (language) form.set("language", language);
  try {
    const response = await fetch(`${ARCA_API_BASE}/api/arca/transcribe`, {
      method: "POST",
      headers: { "x-arca-device": await deviceToken() },
      body: form,
    });
    return { status: response.status, data: await response.json().catch(() => ({})) };
  } catch (error) {
    return { status: 0, data: { error: error instanceof Error ? error.message : String(error) } };
  }
}

const Json = Schema.Unknown;

export const installArcaDesktop = Effect.fn("desktop.arca.install")(function* () {
  const ipc = yield* DesktopIpc.DesktopIpc;
  hostPlatform = yield* HostProcess.Platform;
  const windows = yield* ElectronWindow.ElectronWindow;
  const runPromise = Effect.runPromiseWith(yield* Effect.context<never>());
  createWindow = (options) => runPromise(windows.create(options, { auxiliary: true }));
  installCaptureListeners();

  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: Channels.ARCA_STATUS,
      payload: Schema.Struct({}),
      result: Json,
      handler: () =>
        Effect.promise(async () => {
          if (!readToken()) return { linked: false, hasDevice: false };
          const me = await arcaApi("GET", "/api/arca/me");
          if (me.status === 200) return { ...(me.data as object), hasDevice: true };
          return {
            linked: false,
            hasDevice: true,
            status: me.status,
            error: (me.data as { error?: string }).error ?? null,
          };
        }),
    }),
  );
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: Channels.ARCA_SIGN_IN,
      payload: Schema.Struct({}),
      result: Json,
      handler: () =>
        Effect.promise(async () => {
          try {
            // A token the server no longer accepts can never be linked; start over with a new one.
            if (readToken() && (await arcaApi("GET", "/api/arca/me")).status === 401) {
              NodeFS.rmSync(tokenFile(), { force: true });
            }
            const token = await deviceToken();
            await Electron.shell.openExternal(
              `${ARCA_API_BASE}/api/arca/auth/google?flow=device&device=${encodeURIComponent(token)}`,
            );
            return { ok: true };
          } catch (error) {
            return { ok: false, error: error instanceof Error ? error.message : String(error) };
          }
        }),
    }),
  );
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: Channels.ARCA_SIGN_OUT,
      payload: Schema.Struct({}),
      result: Json,
      // The server has no unlink; forgetting the token makes the next sign-in a new device.
      handler: () => Effect.sync(() => (NodeFS.rmSync(tokenFile(), { force: true }), { ok: true })),
    }),
  );
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: Channels.ARCA_API,
      payload: Schema.Struct({
        method: Schema.Literals(["GET", "POST", "PATCH", "PUT", "DELETE"]),
        path: Schema.String,
        body: Schema.optional(Schema.Unknown),
      }),
      result: Json,
      handler: ({ method, path, body }) => Effect.promise(() => arcaApi(method, path, body)),
    }),
  );
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: Channels.ARCA_RECORDER_START,
      payload: Schema.Struct({ systemAudio: Schema.Boolean }),
      result: Json,
      handler: ({ systemAudio }) => Effect.promise(() => startRecording(systemAudio)),
    }),
  );
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: Channels.ARCA_RECORDER_STOP,
      payload: Schema.Struct({}),
      result: Json,
      handler: () => Effect.promise(() => stopRecording()),
    }),
  );
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: Channels.ARCA_RECORDER_STATE,
      payload: Schema.Struct({}),
      result: Json,
      handler: () => Effect.sync(recorderState),
    }),
  );
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: Channels.ARCA_RECORDINGS_LIST,
      payload: Schema.Struct({}),
      result: Json,
      handler: () =>
        Effect.sync(() => Recordings.listRecordings(recordingsRoot(), active?.id ?? null)),
    }),
  );
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: Channels.ARCA_RECORDING_UPDATE,
      payload: Schema.Struct({
        id: Schema.String,
        patch: Schema.Struct({
          state: Schema.optional(Schema.Literals(["recorded", "transcribing", "done", "error"])),
          transcript: Schema.optional(Schema.String),
          meetingId: Schema.optional(Schema.String),
          title: Schema.optional(Schema.String),
          error: Schema.optional(Schema.String),
          note: Schema.optional(Schema.Unknown),
          clipTexts: Schema.optional(
            Schema.Array(Schema.Struct({ index: Schema.Number, text: Schema.String })),
          ),
        }),
      }),
      result: Json,
      handler: ({ id, patch }) =>
        Effect.sync(() => {
          const meta = Recordings.readMeta(recordingsRoot(), id);
          if (!meta) return null;
          const { clipTexts, ...rest } = patch;
          if (rest.state === "transcribing") Recordings.transcribing.add(id);
          else if (rest.state !== undefined) Recordings.transcribing.delete(id);
          const defined = Object.fromEntries(
            Object.entries(rest).filter(([, value]) => value !== undefined),
          );
          const texts = new Map(clipTexts?.map((c) => [c.index, c.text]));
          const clips = Recordings.clipsOnDisk(recordingsRoot(), meta).map((clip) =>
            texts.has(clip.index) ? { ...clip, text: texts.get(clip.index)! } : clip,
          );
          return Recordings.writeMeta(recordingsRoot(), { ...meta, ...defined, clips });
        }),
    }),
  );
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: Channels.ARCA_RECORDING_REMOVE,
      payload: Schema.Struct({ id: Schema.String }),
      result: Json,
      handler: ({ id }) =>
        Effect.sync(() => {
          if (active?.id === id) return { ok: false };
          Recordings.removeRecording(recordingsRoot(), id);
          return { ok: true };
        }),
    }),
  );
  yield* ipc.handle(
    DesktopIpc.makeIpcMethod({
      channel: Channels.ARCA_TRANSCRIBE_CLIP,
      payload: Schema.Struct({
        id: Schema.String,
        clip: Schema.Number,
        language: Schema.NullOr(Schema.String),
      }),
      result: Json,
      handler: ({ id, clip, language }) => Effect.promise(() => transcribeClip(id, clip, language)),
    }),
  );

  // One global shortcut toggles recording from anywhere, even with the app in the background.
  yield* Effect.acquireRelease(
    Effect.sync(() =>
      Electron.globalShortcut.register(Channels.ARCA_RECORDING_SHORTCUT, () =>
        broadcast(Channels.ARCA_TOGGLE_RECORDING_EVENT),
      ),
    ),
    () => Effect.sync(() => Electron.globalShortcut.unregister(Channels.ARCA_RECORDING_SHORTCUT)),
  );
});
