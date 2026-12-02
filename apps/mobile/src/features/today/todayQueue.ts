import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";

/**
 * Today owns no work: each card is a thread the paired desktop reports as waiting on the user.
 * The screen only orders and opens them; approving or answering happens in the thread on a tap.
 */

export type TodayReason =
  | "approval"
  | "input"
  | "request"
  | "plan"
  | "failed"
  | "limited"
  | "finished";

/** Lower is more urgent. */
const REASON_RANK: Readonly<Record<TodayReason, number>> = {
  approval: 0,
  input: 1,
  request: 2,
  plan: 3,
  failed: 4,
  limited: 5,
  finished: 6,
};

export interface TodayCard {
  /** `environmentId/threadId`: unique across paired desktops. */
  readonly key: string;
  readonly environmentId: string;
  readonly threadId: string;
  readonly projectId: string;
  readonly reason: TodayReason;
  readonly title: string;
  /** When the thing started waiting (ISO), for "2m ago". */
  readonly since: string;
}

export type TodayShell = Pick<
  EnvironmentThreadShell,
  | "environmentId"
  | "id"
  | "projectId"
  | "title"
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "pendingUserInputAt"
  | "pendingSubagentRequest"
  | "pendingGuestMessageCount"
  | "hasActionableProposedPlan"
  | "interactionMode"
  | "runtime"
  | "latestRun"
  | "lastVisitedAt"
  | "archivedAt"
  | "deletedAt"
  | "snoozedUntil"
  | "updatedAt"
>;

function runIsOpen(shell: TodayShell): boolean {
  const status = shell.runtime?.status;
  return (
    status === "preparing" ||
    status === "queued" ||
    status === "starting" ||
    status === "running" ||
    status === "waiting"
  );
}

/** A finished run the user has not opened since. Servers without visit tracking: never. */
function hasUnseenFinish(shell: TodayShell): boolean {
  const run = shell.latestRun;
  if (run?.status !== "completed" || !run.completedAt) return false;
  if (shell.lastVisitedAt === undefined || shell.lastVisitedAt === null) return false;
  const completed = Date.parse(run.completedAt);
  const visited = Date.parse(shell.lastVisitedAt);
  return !Number.isNaN(completed) && (Number.isNaN(visited) || completed > visited);
}

/** Why a thread is waiting on the user, or null when it is not. */
export function todayReason(shell: TodayShell): TodayReason | null {
  if (shell.hasPendingApprovals || shell.pendingSubagentRequest === "approval") return "approval";
  if (shell.hasPendingUserInput || shell.pendingSubagentRequest === "user_input") return "input";
  if ((shell.pendingGuestMessageCount ?? 0) > 0) return "request";
  // Agents still working are not waiting on anyone.
  if (runIsOpen(shell)) return null;
  if (shell.interactionMode === "plan" && shell.hasActionableProposedPlan) return "plan";
  if (shell.runtime?.status === "failed") {
    return shell.runtime.lastErrorClass === "usage_limit" ? "limited" : "failed";
  }
  if (hasUnseenFinish(shell)) return "finished";
  return null;
}

function since(shell: TodayShell, reason: TodayReason): string {
  if (reason === "input" && shell.pendingUserInputAt) return shell.pendingUserInputAt;
  if (reason === "finished" && shell.latestRun?.completedAt) return shell.latestRun.completedAt;
  return shell.runtime?.updatedAt ?? shell.updatedAt;
}

export function todayCardKey(environmentId: string, threadId: string): string {
  return `${environmentId}/${threadId}`;
}

function isSnoozed(shell: TodayShell, nowMs: number): boolean {
  if (!shell.snoozedUntil) return false;
  const until = Date.parse(shell.snoozedUntil);
  return !Number.isNaN(until) && until > nowMs;
}

/**
 * The cards in the order Today shows them: most urgent reason first, then the longest wait.
 * Archived, deleted and snoozed threads are left out, except a snoozed thread asking for an
 * approval or an answer, which wakes it (as the thread list does).
 */
export function buildTodayQueue(
  shells: ReadonlyArray<TodayShell>,
  nowMs: number,
): ReadonlyArray<TodayCard> {
  const cards: TodayCard[] = [];
  for (const shell of shells) {
    if (shell.archivedAt || shell.deletedAt) continue;
    const reason = todayReason(shell);
    if (reason === null) continue;
    if (isSnoozed(shell, nowMs) && reason !== "approval" && reason !== "input") continue;
    cards.push({
      key: todayCardKey(shell.environmentId, shell.id),
      environmentId: shell.environmentId,
      threadId: shell.id,
      projectId: shell.projectId,
      reason,
      title: shell.title,
      since: since(shell, reason),
    });
  }
  return cards.sort(
    (left, right) =>
      REASON_RANK[left.reason] - REASON_RANK[right.reason] ||
      (Date.parse(left.since) || 0) - (Date.parse(right.since) || 0) ||
      left.key.localeCompare(right.key),
  );
}

/** Whether the workspace can say anything true about what is waiting. */
export type TodaySourceState = "loading" | "no-connections" | "offline" | "ready";

export function todaySourceState(workspace: {
  readonly isLoadingConnections: boolean;
  readonly hasConnections: boolean;
  readonly hasReadyEnvironment: boolean;
  readonly hasConnectingEnvironment: boolean;
  readonly hasLoadedShellSnapshot: boolean;
  readonly hasPendingShellSnapshot: boolean;
}): TodaySourceState {
  if (workspace.isLoadingConnections) return "loading";
  if (!workspace.hasConnections) return "no-connections";
  if (workspace.hasReadyEnvironment && workspace.hasLoadedShellSnapshot) return "ready";
  if (workspace.hasConnectingEnvironment || workspace.hasPendingShellSnapshot) return "loading";
  return "offline";
}

export interface TodaySession {
  /** Cards that were in the queue at some point while Today was open. */
  readonly seen: ReadonlySet<string>;
  /** Cards that left the queue while their desktop stayed connected: confirmed handled. */
  readonly done: ReadonlyArray<string>;
  /** Cards set aside with "Later" in this visit. */
  readonly later: ReadonlyArray<string>;
}

export const EMPTY_TODAY_SESSION: TodaySession = { seen: new Set(), done: [], later: [] };

/**
 * Folds a new queue into the visit. A seen card that left the queue counts as done only when
 * its desktop is connected now, so a dropped connection never reads as finished work.
 */
export function advanceTodaySession(
  session: TodaySession,
  queue: ReadonlyArray<TodayCard>,
  connectedEnvironments: ReadonlySet<string>,
): TodaySession {
  const queued = new Set(queue.map((card) => card.key));
  const done = [...session.done];
  for (const key of session.seen) {
    if (queued.has(key) || done.includes(key)) continue;
    if (connectedEnvironments.has(key.slice(0, key.indexOf("/")))) done.push(key);
  }
  const seen = new Set([...session.seen, ...queued]);
  const later = session.later.filter((key) => queued.has(key));
  if (
    done.length === session.done.length &&
    later.length === session.later.length &&
    seen.size === session.seen.size
  ) {
    return session;
  }
  return { seen, done, later };
}

export function setTodayCardAside(session: TodaySession, key: string): TodaySession {
  return session.later.includes(key) ? session : { ...session, later: [...session.later, key] };
}

/** The card on screen: the first not set aside; when all are set aside, start over. */
export function currentTodayCard(
  queue: ReadonlyArray<TodayCard>,
  session: TodaySession,
): TodayCard | null {
  return queue.find((card) => !session.later.includes(card.key)) ?? queue[0] ?? null;
}

export type TodayScreenState =
  | { readonly kind: "loading" }
  | { readonly kind: "no-connections" }
  | { readonly kind: "offline"; readonly card: TodayCard | null; readonly remaining: number }
  | { readonly kind: "card"; readonly card: TodayCard; readonly remaining: number }
  | { readonly kind: "all-done"; readonly doneCount: number };

/**
 * What Today shows. "All done" needs a live connection: offline, the last known card stays
 * with an offline note, and an empty cache never reads as an empty day.
 */
export function todayScreenState(input: {
  readonly source: TodaySourceState;
  readonly queue: ReadonlyArray<TodayCard>;
  readonly session: TodaySession;
}): TodayScreenState {
  if (input.source === "loading") return { kind: "loading" };
  if (input.source === "no-connections") return { kind: "no-connections" };
  const card = currentTodayCard(input.queue, input.session);
  if (input.source === "offline") return { kind: "offline", card, remaining: input.queue.length };
  if (card === null) return { kind: "all-done", doneCount: input.session.done.length };
  return { kind: "card", card, remaining: input.queue.length };
}
