import { msg } from "gt-react";

import { m, type MessageResolver } from "../i18n/messages";
import { randomUUID } from "../lib/utils";
import { readArcaBridge } from "./arcaBridge";
import { useArcaUiStore } from "./arcaStore";
import { refreshArcaPath, useArcaGet, useArcaStatus } from "./useArcaAccount";

// Arca T: the one task list. Home, the meeting note and the quest panel all read Arca's own
// board (`/api/arca/team`, the same tasks Arca for Teams and the meeting pipeline write).
// Arca has no project or "waiting" field yet, so those two live on this Mac, keyed by task id.
// Signed out, the same tasks live on this Mac (`localTasks`); signing in uploads them to Arca.

export const BOARD_PATH = "/api/arca/team";

export interface BoardTask {
  readonly id: string;
  readonly title: string;
  readonly state: "todo" | "doing" | "done";
  readonly due: string | null;
  readonly assigneeId: string | null;
  readonly createdBy?: string;
  readonly sourceKind: string;
  readonly sourceRef: string | null;
  readonly sourceQuote: string | null;
  readonly createdAt?: string;
  readonly updatedAt?: string;
}

export interface Board {
  readonly me: string;
  readonly tasks: ReadonlyArray<BoardTask>;
  readonly members?: ReadonlyArray<{ userId: string; displayName: string | null; email: string }>;
}

export interface TaskMeta {
  readonly project?: string;
  readonly waiting?: boolean;
}

export type TaskGroup = "today" | "later" | "waiting";

export function localDay(date: Date): string {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

/** Open tasks that are mine (or nobody's), sorted into Today / Later / Waiting on others. */
export function groupTasks(
  board: Board,
  meta: Readonly<Record<string, TaskMeta>>,
  today: string,
): Record<TaskGroup, BoardTask[]> & { done: BoardTask[] } {
  const groups: Record<TaskGroup, BoardTask[]> & { done: BoardTask[] } = {
    today: [],
    later: [],
    waiting: [],
    done: [],
  };
  for (const task of board.tasks) {
    const mine = task.assigneeId === null || task.assigneeId === board.me;
    const createdByMe = task.createdBy === undefined || task.createdBy === board.me;
    if (task.state === "done") {
      if (mine || createdByMe) groups.done.push(task);
      continue;
    }
    if (meta[task.id]?.waiting || (!mine && createdByMe)) groups.waiting.push(task);
    else if (!mine) continue;
    else if (task.state === "doing" || (task.due !== null && task.due <= today))
      groups.today.push(task);
    else groups.later.push(task);
  }
  const byDue = (a: BoardTask, b: BoardTask) => (a.due ?? "9999").localeCompare(b.due ?? "9999");
  groups.today.sort(byDue);
  groups.later.sort(byDue);
  groups.waiting.sort(byDue);
  groups.done.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  return groups;
}

export const LOCAL_ME = "local";
const isLocalId = (id: string) => id.startsWith("local:");

export function useArcaBoard() {
  const { status } = useArcaStatus();
  const linked = status?.linked === true;
  const { result } = useArcaGet<Board & { error?: string }>(linked ? BOARD_PATH : null);
  const localTasks = useArcaUiStore((state) => state.localTasks);
  // Until Arca answers, the board is this Mac's own list: nothing waits on a sign-in.
  const local = status !== null && !linked;
  return {
    linked,
    local,
    status,
    result: local ? { status: 200, data: { me: LOCAL_ME, tasks: localTasks } } : result,
  };
}

/** One upload at a time: Home re-mounting during an upload must not send the list twice. */
let uploading: Promise<number> | null = null;

/** After sign-in: this Mac's tasks go up to Arca once, then live there. */
export function uploadLocalTasks(): Promise<number> {
  uploading ??= uploadEach().finally(() => {
    uploading = null;
  });
  return uploading;
}

const store0 = () => useArcaUiStore.getState();

async function uploadEach(): Promise<number> {
  const bridge = readArcaBridge();
  if (!bridge) return 0;
  let moved = 0;
  // Arca has no idempotency key. Only a task this Mac already sent once (its answer lost) is
  // looked up on the board, and only among tasks created after that attempt began. A task never
  // sent is always sent: two different tasks that look alike must both survive.
  const board = await bridge.api<Board>("GET", BOARD_PATH);
  // Without the board we can't tell what's already there: keep everything here and try later.
  if (board.status !== 200) return 0;
  const existing = board.data.tasks;
  for (const task of useArcaUiStore.getState().localTasks) {
    const attempt = store0().uploadAttempts[task.id];
    const already =
      attempt === undefined
        ? undefined
        : existing.find(
            (other) =>
              other.title === task.title &&
              other.due === task.due &&
              other.createdBy === board.data.me &&
              other.sourceRef === task.sourceRef &&
              other.sourceQuote === task.sourceQuote &&
              (other.createdAt ?? "") >= attempt,
          );
    if (already) {
      const store = useArcaUiStore.getState();
      const meta = store.taskMeta[task.id];
      if (meta) store.setTaskMeta(already.id, meta);
      store.removeLocalTasks([task.id]);
      moved += 1;
      continue;
    }
    // Saved before sending, so a lost answer is recognised next time. Not backdated: if the
    // server clock runs behind, the worst case is a duplicate, never a lost task.
    store0().markUploadAttempt(task.id, new Date().toISOString());
    const response = await bridge.api<{ task?: BoardTask }>("POST", "/api/arca/team/tasks", {
      title: task.title,
      due: task.due,
      state: task.state,
      // A note written on this Mac keeps its link: "From a meeting" still opens it here.
      ...(task.sourceRef ? { sourceRef: task.sourceRef, sourceQuote: task.sourceQuote } : {}),
    });
    const created = response.data.task;
    // Anything Arca didn't take stays on this Mac and goes up on the next sign-in. Arca answered,
    // so nothing was saved: forget the attempt, and the next try sends it again without matching.
    if (response.status !== 0 && (response.status !== 200 || !created))
      store0().clearUploadAttempt(task.id);
    if (response.status !== 200 || !created) continue;
    const store = useArcaUiStore.getState();
    const meta = store.taskMeta[task.id];
    if (meta) store.setTaskMeta(created.id, meta);
    // Recorded per task, so a crash mid-upload never sends one twice.
    store.removeLocalTasks([task.id]);
    moved += 1;
  }
  await refreshBoard();
  return moved;
}

export function refreshBoard() {
  return refreshArcaPath(BOARD_PATH);
}

async function patchTask(id: string, patch: Partial<Pick<BoardTask, "state" | "due">>) {
  if (isLocalId(id)) {
    useArcaUiStore.getState().patchLocalTask(id, patch);
    return { status: 200 };
  }
  const bridge = readArcaBridge();
  if (!bridge) return { status: 0 };
  const response = await bridge.api(
    "PATCH",
    `/api/arca/team/tasks/${encodeURIComponent(id)}`,
    patch,
  );
  await refreshBoard();
  return response;
}

export const setTaskState = (id: string, state: BoardTask["state"]) => patchTask(id, { state });

export function moveTask(task: BoardTask, to: TaskGroup, today: string) {
  const meta = useArcaUiStore.getState();
  if (to === "waiting") {
    meta.setTaskMeta(task.id, { waiting: true });
    return Promise.resolve({ status: 200 });
  }
  meta.setTaskMeta(task.id, { waiting: false });
  if (to === "today") return patchTask(task.id, { due: today });
  // Later: drop a due date that put it on today.
  return task.due !== null && task.due <= today
    ? patchTask(task.id, { due: null })
    : Promise.resolve({ status: 200 });
}

export interface TaskDraft {
  readonly title: string;
  readonly project: string | null;
  readonly due: string | null;
  readonly waiting: boolean;
}

/** Adds confirmed drafts to Arca's board; returns how many Arca accepted. */
export async function createTasks(
  drafts: ReadonlyArray<TaskDraft>,
  linked: boolean,
  source?: { kind: "meeting"; ref: string; quotes: ReadonlyArray<string> },
): Promise<number> {
  if (!linked) {
    const now = new Date().toISOString();
    const store = useArcaUiStore.getState();
    for (const [index, draft] of drafts.entries()) {
      const id = `local:${randomUUID()}`;
      store.addLocalTask({
        id,
        title: draft.title,
        state: "todo",
        due: draft.due,
        assigneeId: null,
        createdBy: LOCAL_ME,
        sourceKind: source?.kind ?? "manual",
        sourceRef: source?.ref ?? null,
        sourceQuote: source?.quotes[index] ?? null,
        createdAt: now,
        updatedAt: now,
      });
      store.setTaskMeta(id, {
        ...(draft.project ? { project: draft.project } : {}),
        ...(draft.waiting ? { waiting: true } : {}),
      });
    }
    return drafts.length;
  }
  const bridge = readArcaBridge();
  if (!bridge) return 0;
  let created = 0;
  for (const draft of drafts) {
    const response = await bridge.api<{ task?: BoardTask }>("POST", "/api/arca/team/tasks", {
      title: draft.title,
      due: draft.due,
    });
    const task = response.data.task;
    if (response.status !== 200 || !task) continue;
    created += 1;
    useArcaUiStore.getState().setTaskMeta(task.id, {
      ...(draft.project ? { project: draft.project } : {}),
      ...(draft.waiting ? { waiting: true } : {}),
    });
  }
  await refreshBoard();
  return created;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Arca's answer, as JSON in text; anything malformed is dropped rather than guessed. */
export function parseTaskDrafts(text: string, projects: ReadonlyArray<string>): TaskDraft[] {
  const body = text.replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1));
  } catch {
    return [];
  }
  const list = (parsed as { tasks?: unknown }).tasks;
  if (!Array.isArray(list)) return [];
  const known = new Map(projects.map((name) => [name.toLowerCase(), name]));
  return list.flatMap((raw): TaskDraft[] => {
    if (typeof raw !== "object" || raw === null) return [];
    const item = raw as Record<string, unknown>;
    const title = typeof item.title === "string" ? item.title.trim().slice(0, 300) : "";
    if (!title) return [];
    const project =
      typeof item.project === "string" ? (known.get(item.project.toLowerCase()) ?? null) : null;
    const due = typeof item.due === "string" && DAY.test(item.due) ? item.due : null;
    return [{ title, project, due, waiting: item.waiting === true }];
  });
}

/** When Arca can't sort the note, each non-empty line becomes one task. */
export function splitLines(text: string): TaskDraft[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter(Boolean)
    .map((title) => ({ title: title.slice(0, 300), project: null, due: null, waiting: false }));
}

export function brainDumpSystemPrompt(today: Date, projects: ReadonlyArray<string>): string {
  const weekday = today.toLocaleDateString("en-US", { weekday: "long" });
  return [
    "You turn a messy note into a clean to-do list.",
    `Today is ${weekday} ${localDay(today)}.`,
    'Return JSON only, no prose: {"tasks":[{"title":string,"project":string|null,"due":"YYYY-MM-DD"|null,"waiting":boolean}]}',
    "- One task per separate thing to do. Short, starts with a verb, in the note's own language.",
    "- due only when the note states a day or time (resolve words like tomorrow, Friday, 내일, 금요일). Otherwise null.",
    `- project: one of ${JSON.stringify(projects)} only when the note clearly refers to it, else null.`,
    "- waiting: true when the task is waiting on someone else to act.",
    "- Skip feelings and context that are not things to do.",
  ].join("\n");
}

export async function sortBrainDump(
  text: string,
  projects: ReadonlyArray<string>,
): Promise<{ drafts: TaskDraft[]; sortedByArca: boolean; error?: string }> {
  const bridge = readArcaBridge();
  if (!bridge) return { drafts: splitLines(text), sortedByArca: false };
  const response = await bridge.api<{ text?: string; error?: string }>("POST", "/api/arca/chat", {
    system: brainDumpSystemPrompt(new Date(), projects),
    messages: [{ role: "user", content: text }],
  });
  const drafts = response.status === 200 ? parseTaskDrafts(response.data.text ?? "", projects) : [];
  if (drafts.length > 0) return { drafts, sortedByArca: true };
  return {
    drafts: splitLines(text),
    sortedByArca: false,
    error:
      response.status === 200
        ? m(msg("Arca couldn't sort this note, so each line became a task."))
        : (response.data.error ??
          m(msg("Arca is unreachable (HTTP {status}).", { status: response.status }))),
  };
}

export function dueLabel(
  due: string | null,
  today: string,
  resolve: MessageResolver = m,
): string | null {
  if (!due) return null;
  if (due < today) return resolve(msg("Overdue · {date}", { date: due.slice(5) }));
  if (due === today) return resolve(msg("Today"));
  const tomorrow = localDay(new Date(Date.parse(`${today}T12:00:00`) + 86_400_000));
  if (due === tomorrow) return resolve(msg("Tomorrow"));
  return due.slice(5).replace("-", "/");
}
