import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "../lib/storage";
import type { LocalRecording, RecorderState } from "./arcaBridge";
import type { BoardTask, TaskMeta } from "./arcaTasks";

export type ArcaRailTab = "home" | "meeting" | "projects";

interface ArcaUiState {
  tab: ArcaRailTab;
  systemAudio: boolean;
  /** Minsung's pinned "life" goal, typed over the Now card's title. Empty = follow the card. */
  life: string;
  /** Per-thread goal, keyed `environmentId:threadId`. */
  goals: Record<string, string>;
  selectedMeetingKey: string | null;
  /** T3's own panel controls, folded under the quest log. */
  workspaceOpen: boolean;
  /** Off: tool logs, diffs, terminal output and git words fold into one plain line. */
  developerDetails: boolean;
  /** What Arca has no field for yet: a task's project and "waiting on others", keyed by task id. */
  taskMeta: Record<string, TaskMeta>;
  /** Tasks kept on this Mac while signed out; uploaded to Arca on sign-in. Never auto-deleted. */
  localTasks: BoardTask[];
  /** Words from the last dictation, until Home's box takes them. Persisted: a quit keeps them. */
  /** Bumped on every sign-in, sign-out or account change; data tagged with an older scope stays hidden. */
  accountScope: number;
  bumpAccountScope: () => void;
  dictatedText: { readonly owner: number; readonly text: string } | null;
  setDictatedText: (dictated: { readonly owner: number; readonly text: string } | null) => void;
  /** The thread "Ask Arca" continues; a new one starts when it's gone. */
  arcaThread: { environmentId: string; threadId: string } | null;
  /** When this Mac first sent each local task to Arca; set before the request goes out. */
  uploadAttempts: Record<string, string>;
  markUploadAttempt: (taskId: string, at: string) => void;
  clearUploadAttempt: (taskId: string) => void;
  addLocalTask: (task: BoardTask) => void;
  patchLocalTask: (id: string, patch: Partial<Pick<BoardTask, "state" | "due">>) => void;
  removeLocalTasks: (ids: ReadonlyArray<string>) => void;
  setArcaThread: (thread: { environmentId: string; threadId: string } | null) => void;
  /** The thread last open in Projects, the one-click target for "Send to thread". */
  lastThread: { environmentId: string; threadId: string } | null;
  /** An action item to scroll to when a meeting note opens. */
  focusQuote: string | null;
  setDeveloperDetails: (on: boolean) => void;
  setTaskMeta: (taskId: string, patch: TaskMeta) => void;
  setLastThread: (thread: { environmentId: string; threadId: string }) => void;
  openMeetingAt: (meetingId: string, quote: string | null) => void;
  setWorkspaceOpen: (open: boolean) => void;
  setTab: (tab: ArcaRailTab) => void;
  setSystemAudio: (on: boolean) => void;
  setLife: (life: string) => void;
  setGoal: (threadKey: string, goal: string) => void;
  selectMeeting: (key: string | null) => void;
}

export const useArcaUiStore = create<ArcaUiState>()(
  persist(
    (set) => ({
      // The first screen is a conversation with Arca; Projects is one click away.
      tab: "home",
      systemAudio: false,
      life: "",
      goals: {},
      selectedMeetingKey: null,
      workspaceOpen: false,
      developerDetails: false,
      taskMeta: {},
      localTasks: [],
      uploadAttempts: {},
      clearUploadAttempt: (taskId) =>
        set((state) => {
          const { [taskId]: _gone, ...rest } = state.uploadAttempts;
          return { uploadAttempts: rest };
        }),
      markUploadAttempt: (taskId, at) =>
        set((state) =>
          state.uploadAttempts[taskId]
            ? {}
            : { uploadAttempts: { ...state.uploadAttempts, [taskId]: at } },
        ),
      arcaThread: null,
      accountScope: 0,
      bumpAccountScope: () => set((state) => ({ accountScope: state.accountScope + 1 })),
      dictatedText: null,
      setDictatedText: (dictatedText) => set({ dictatedText }),
      addLocalTask: (task) => set((state) => ({ localTasks: [task, ...state.localTasks] })),
      patchLocalTask: (id, patch) =>
        set((state) => ({
          localTasks: state.localTasks.map((task) =>
            task.id === id ? { ...task, ...patch, updatedAt: new Date().toISOString() } : task,
          ),
        })),
      removeLocalTasks: (ids) =>
        set((state) => ({
          localTasks: state.localTasks.filter((task) => !ids.includes(task.id)),
          uploadAttempts: Object.fromEntries(
            Object.entries(state.uploadAttempts).filter(([id]) => !ids.includes(id)),
          ),
        })),
      setArcaThread: (arcaThread) => set({ arcaThread }),
      lastThread: null,
      focusQuote: null,
      setDeveloperDetails: (developerDetails) => set({ developerDetails }),
      setTaskMeta: (taskId, patch) =>
        set((state) => ({
          taskMeta: { ...state.taskMeta, [taskId]: { ...state.taskMeta[taskId], ...patch } },
        })),
      setLastThread: (lastThread) => set({ lastThread }),
      openMeetingAt: (meetingId, quote) =>
        set({
          tab: "meeting",
          // A note written on this Mac is listed under its recording.
          selectedMeetingKey: `server:${meetingId}`,
          focusQuote: quote,
        }),
      setWorkspaceOpen: (workspaceOpen) => set({ workspaceOpen }),
      setTab: (tab) => set({ tab }),
      setSystemAudio: (systemAudio) => set({ systemAudio }),
      setLife: (life) => set({ life: life.trim() }),
      setGoal: (threadKey, goal) =>
        set((state) => {
          const { [threadKey]: _previous, ...rest } = state.goals;
          return { goals: goal.trim() ? { ...rest, [threadKey]: goal.trim() } : rest };
        }),
      selectMeeting: (selectedMeetingKey) => set({ selectedMeetingKey, focusQuote: null }),
    }),
    {
      name: "arca-t:ui:v1",
      // Unused dictation stays in memory: its words are already saved on disk with the recording
      // (Meeting, "Spoken note"), so a relaunch never shows them to whoever signs in next.
      partialize: ({
        focusQuote: _focusQuote,
        dictatedText: _dictatedText,
        accountScope: _accountScope,
        ...rest
      }) => rest,
      // Also on load: a value an older build saved is dropped, never restored.
      merge: (persisted, current) => ({
        ...current,
        ...(persisted as Partial<ArcaUiState>),
        dictatedText: null,
        accountScope: 0,
      }),
      storage: createJSONStorage(() =>
        resolveStorage(typeof window === "undefined" ? null : window.localStorage),
      ),
    },
  ),
);

/** Live, not persisted: what the recorder and transcription pipeline are doing right now. */
interface ArcaLiveState {
  recorder: RecorderState;
  recordings: ReadonlyArray<LocalRecording>;
  /** Recording ids whose transcription runs in this window. */
  processing: ReadonlySet<string>;
  progress: Readonly<Record<string, string>>;
  /** A recording made for Home's spoken brain dump: never a meeting. */
  dictationId: string | null;
  /** Home's composer text. In this store, not the component, so it survives the instant-Home hand-off. */
  composerText: string;
  setComposerText: (text: string) => void;
  setDictationId: (id: string | null) => void;
  setRecorder: (recorder: RecorderState) => void;
  setRecordings: (recordings: ReadonlyArray<LocalRecording>) => void;
  setProcessing: (id: string, on: boolean) => void;
  setProgress: (id: string, text: string | null) => void;
}

export const useArcaLiveStore = create<ArcaLiveState>()((set) => ({
  recorder: { recording: false },
  recordings: [],
  processing: new Set(),
  progress: {},
  dictationId: null,
  composerText: "",
  setComposerText: (composerText) => set({ composerText }),
  setDictationId: (dictationId) => set({ dictationId }),
  setRecorder: (recorder) => set({ recorder }),
  setRecordings: (recordings) => set({ recordings }),
  setProcessing: (id, on) =>
    set((state) => {
      const next = new Set(state.processing);
      if (on) next.add(id);
      else next.delete(id);
      return { processing: next };
    }),
  setProgress: (id, text) =>
    set((state) => {
      const { [id]: _previous, ...rest } = state.progress;
      return { progress: text === null ? rest : { ...rest, [id]: text } };
    }),
}));
