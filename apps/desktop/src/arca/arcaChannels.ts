// Arca T: IPC channel names shared by the main process and the preload.
export const ARCA_STATUS = "arca:status";
export const ARCA_SIGN_IN = "arca:sign-in";
export const ARCA_SIGN_OUT = "arca:sign-out";
export const ARCA_API = "arca:api";
export const ARCA_RECORDER_START = "arca:recorder-start";
export const ARCA_RECORDER_STOP = "arca:recorder-stop";
export const ARCA_RECORDER_STATE = "arca:recorder-state";
export const ARCA_RECORDINGS_LIST = "arca:recordings-list";
export const ARCA_RECORDING_UPDATE = "arca:recording-update";
export const ARCA_RECORDING_REMOVE = "arca:recording-remove";
export const ARCA_TRANSCRIBE_CLIP = "arca:transcribe-clip";
/** Main → renderer pushes. */
export const ARCA_RECORDER_EVENT = "arca:recorder-event";
export const ARCA_TOGGLE_RECORDING_EVENT = "arca:toggle-recording";
export const ARCA_RECORDING_SHORTCUT = "CommandOrControl+Shift+Alt+M";
