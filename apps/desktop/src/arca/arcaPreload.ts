import { contextBridge, ipcRenderer } from "electron";

import * as Channels from "./arcaChannels.ts";

// Arca T: the renderer's only way to the Arca account and recorder. The device token stays in
// the main process; this exposes calls, never the token.
const subscribe = (channel: string) => (listener: (payload: unknown) => void) => {
  const wrapped = (_event: unknown, payload: unknown) => listener(payload);
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
};

export function exposeArcaBridge() {
  contextBridge.exposeInMainWorld("arcaBridge", {
    status: () => ipcRenderer.invoke(Channels.ARCA_STATUS, {}),
    signIn: () => ipcRenderer.invoke(Channels.ARCA_SIGN_IN, {}),
    signOut: () => ipcRenderer.invoke(Channels.ARCA_SIGN_OUT, {}),
    api: (method: string, path: string, body?: unknown) =>
      ipcRenderer.invoke(
        Channels.ARCA_API,
        body === undefined ? { method, path } : { method, path, body },
      ),
    startRecording: (systemAudio: boolean) =>
      ipcRenderer.invoke(Channels.ARCA_RECORDER_START, { systemAudio }),
    stopRecording: () => ipcRenderer.invoke(Channels.ARCA_RECORDER_STOP, {}),
    recorderState: () => ipcRenderer.invoke(Channels.ARCA_RECORDER_STATE, {}),
    listRecordings: () => ipcRenderer.invoke(Channels.ARCA_RECORDINGS_LIST, {}),
    updateRecording: (id: string, patch: unknown) =>
      ipcRenderer.invoke(Channels.ARCA_RECORDING_UPDATE, { id, patch }),
    removeRecording: (id: string) => ipcRenderer.invoke(Channels.ARCA_RECORDING_REMOVE, { id }),
    transcribeClip: (id: string, clip: number, language: string | null) =>
      ipcRenderer.invoke(Channels.ARCA_TRANSCRIBE_CLIP, { id, clip, language }),
    onRecorderState: subscribe(Channels.ARCA_RECORDER_EVENT),
    onToggleRecording: subscribe(Channels.ARCA_TOGGLE_RECORDING_EVENT),
    recordingShortcut: Channels.ARCA_RECORDING_SHORTCUT,
  });
}
