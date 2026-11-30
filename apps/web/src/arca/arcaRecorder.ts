import { readArcaBridge } from "./arcaBridge";
import { useArcaLiveStore, useArcaUiStore } from "./arcaStore";
import { createTasks } from "./arcaTasks";
import { processRecording, transcriptError } from "./meetingPipeline";
import { msg } from "gt-react";

import { toastManager } from "../components/ui/toast";
import { m } from "../i18n/messages";

// Arca T: recorder actions shared by the rail, the Meeting tab and the global shortcut.

export async function refreshRecordings() {
  const bridge = readArcaBridge();
  if (!bridge) return;
  useArcaLiveStore.getState().setRecordings(await bridge.listRecordings());
}

export async function startRecording() {
  const bridge = readArcaBridge();
  if (!bridge) return;
  const result = await bridge.startRecording(useArcaUiStore.getState().systemAudio);
  useArcaLiveStore.getState().setRecorder(result.state);
  if (!result.ok) {
    toastManager.add({
      type: "error",
      title: m(msg("Could not start recording")),
      description: result.error,
    });
    return;
  }
  if (result.state.recording && result.state.systemAudioError) {
    toastManager.add({
      type: "warning",
      title: m(msg("Recording the microphone only")),
      description: result.state.systemAudioError,
    });
  }
  await refreshRecordings();
}

export async function stopRecording() {
  const bridge = readArcaBridge();
  if (!bridge) return;
  const { id } = await bridge.stopRecording();
  await refreshRecordings();
  if (id) await transcribeRecording(id);
}

export async function toggleRecording() {
  const live = useArcaLiveStore.getState();
  if (live.recorder.recording && live.recorder.id === live.dictationId) await stopDictation();
  else if (live.recorder.recording) await stopRecording();
  else await startRecording();
}

/** Home's spoken brain dump: the same recorder, then Arca's transcription, never a meeting note. */
export async function startDictation() {
  const bridge = readArcaBridge();
  if (!bridge) return;
  const result = await bridge.startRecording(false);
  useArcaLiveStore.getState().setRecorder(result.state);
  if (!result.ok || !result.state.recording) {
    toastManager.add({
      type: "error",
      title: m(msg("Could not start the microphone")),
      description: result.error,
    });
    return;
  }
  useArcaLiveStore.getState().setDictationId(result.state.id);
  // The words belong to the account in use when they were spoken, not when they're written down.
  dictationScope = useArcaUiStore.getState().accountScope;
}

let dictationScope = 0;

/** Stops dictation and hands the words to Home through `dictatedText`. */
export async function stopDictation() {
  const bridge = readArcaBridge();
  const live = useArcaLiveStore.getState();
  const id = live.dictationId;
  if (!bridge || !id) return;
  await bridge.stopRecording();
  const recording = (await bridge.listRecordings()).find((entry) => entry.id === id);
  const texts: string[] = [];
  let error: string | null = null;
  for (const clip of recording?.clips ?? []) {
    const response = await bridge.transcribeClip(id, clip.index, null);
    if (response.status !== 200) {
      error = transcriptError(response.status, response.data.error);
      break;
    }
    texts.push(String(response.data.text ?? "").trim());
  }
  if (error) {
    // The audio stays on disk under Meeting, so nothing said is lost.
    toastManager.add({
      type: "error",
      title: m(msg("Couldn't write that down")),
      description: error,
    });
  } else {
    const spoken = texts.filter(Boolean).join("\n");
    // The words are saved with the audio first, so quitting before they're used loses neither.
    await bridge.updateRecording(id, { transcript: spoken, title: m(msg("Spoken note")) });
    if (spoken) useArcaUiStore.getState().setDictatedText({ owner: dictationScope, text: spoken });
    else toastManager.add({ type: "info", title: m(msg("I didn't hear anything.")) });
  }
  useArcaLiveStore.getState().setDictationId(null);
  await refreshRecordings();
}

export async function transcribeRecording(id: string) {
  const bridge = readArcaBridge();
  const live = useArcaLiveStore.getState();
  if (!bridge || live.processing.has(id)) return;
  // Claimed before the first await, so a second Stop or Retry can't transcribe it twice.
  live.setProcessing(id, true);
  try {
    const recording = (await bridge.listRecordings()).find((entry) => entry.id === id);
    if (!recording) return;
    const result = await processRecording(bridge, recording, {
      language: null,
      onProgress: (text) => {
        useArcaLiveStore.getState().setProgress(id, text);
        void refreshRecordings();
      },
      // Signed out, the note's action items become tasks on this Mac, linked back to the note.
      onLocalNote: async (note) => {
        await createTasks(
          (note.actionItems ?? []).map((item) => ({
            title: item.title,
            project: null,
            due: item.due ?? null,
            waiting: false,
          })),
          false,
          {
            kind: "meeting",
            ref: note.id,
            quotes: (note.actionItems ?? []).map((item) => item.title),
          },
        );
      },
    });
    if (result.ok) {
      useArcaUiStore.getState().selectMeeting(`server:${result.meeting.id}`);
      toastManager.add({
        type: "success",
        title: m(msg("Meeting note ready")),
        description: result.meeting.title,
      });
    } else {
      toastManager.add({
        type: "error",
        title: m(msg("Meeting note failed")),
        description: result.error,
      });
    }
  } finally {
    useArcaLiveStore.getState().setProcessing(id, false);
    useArcaLiveStore.getState().setProgress(id, null);
    await refreshRecordings();
  }
}
