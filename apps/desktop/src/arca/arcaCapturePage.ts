// Arca T: hidden capture page, in its own session so it never takes the preview's display-media
// handler and an app reload can't stop a meeting. A fresh MediaRecorder per CLIP_MS keeps each
// clip a standalone webm under Arca's 4 MB upload cap; bytes reach disk every 5 s.

export const CLIP_MS = 4 * 60 * 1000;

export const CAPTURE_PAGE_HTML = `<!doctype html><meta charset="utf-8"><title>Arca capture</title><script>
const { ipcRenderer } = require("electron");
const CLIP_MS = ${CLIP_MS};
let session = null;

function send(channel, payload) { ipcRenderer.send(channel, payload); }

async function start(opts) {
  if (session) return send("arca:capture-started", { ok: false, error: "Already recording." });
  let mic;
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (error) {
    return send("arca:capture-started", { ok: false, error: "Microphone unavailable: " + (error && error.message || error) });
  }
  let display = null;
  let systemAudioError = null;
  if (opts.systemAudio) {
    try {
      display = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
      if (display.getAudioTracks().length === 0) {
        systemAudioError = "macOS returned no system audio track.";
        display.getTracks().forEach((t) => t.stop());
        display = null;
      }
    } catch (error) {
      systemAudioError = "System audio unavailable: " + (error && error.message || error);
    }
  }
  let stream = mic;
  let context = null;
  if (display) {
    context = new AudioContext();
    const destination = context.createMediaStreamDestination();
    context.createMediaStreamSource(mic).connect(destination);
    context.createMediaStreamSource(new MediaStream(display.getAudioTracks())).connect(destination);
    stream = destination.stream;
  }
  session = { id: opts.id, mic, display, context, stream, clip: -1, running: true, queue: Promise.resolve() };
  startClip();
  send("arca:capture-started", { ok: true, systemAudio: display !== null, systemAudioError });
}

function startClip() {
  const s = session;
  s.clip += 1;
  const index = s.clip;
  const startedAt = performance.now();
  const recorder = new MediaRecorder(s.stream, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 32000 });
  recorder.ondataavailable = (event) => {
    if (!event.data.size) return;
    s.queue = s.queue.then(async () => {
      const bytes = new Uint8Array(await event.data.arrayBuffer());
      send("arca:capture-chunk", { id: s.id, clip: index, bytes });
    });
  };
  recorder.onstop = () => {
    const seconds = (performance.now() - startedAt) / 1000;
    s.queue = s.queue.then(() => send("arca:capture-clip", { id: s.id, clip: index, seconds }));
    if (s.running) startClip();
    else s.queue = s.queue.then(finish);
  };
  recorder.start(5000);
  s.recorder = recorder;
  s.timer = setTimeout(() => recorder.state === "recording" && recorder.stop(), CLIP_MS);
}

function finish() {
  const s = session;
  session = null;
  s.mic.getTracks().forEach((t) => t.stop());
  if (s.display) s.display.getTracks().forEach((t) => t.stop());
  if (s.context) s.context.close();
  send("arca:capture-done", { id: s.id });
}

ipcRenderer.on("arca:capture-start", (_event, opts) => { start(opts); });
ipcRenderer.on("arca:capture-stop", () => {
  if (!session) return send("arca:capture-done", { id: null });
  session.running = false;
  clearTimeout(session.timer);
  if (session.recorder.state === "recording") session.recorder.stop();
});
send("arca:capture-ready", {});
</script>`;
