import { describe, expect, it } from "vite-plus/test";

import {
  EMPTY_TODAY_SESSION,
  advanceTodaySession,
  buildTodayQueue,
  setTodayCardAside,
  todayReason,
  todayScreenState,
  todaySourceState,
  type TodayShell,
} from "./todayQueue";

const NOW = Date.parse("2026-12-03T12:00:00.000Z");

function shell(id: string, patch: Record<string, unknown> = {}): TodayShell {
  return {
    environmentId: "env-a",
    id,
    projectId: "p1",
    title: `Thread ${id}`,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingUserInputAt: null,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    hasActionableProposedPlan: false,
    interactionMode: "default",
    runtime: null,
    latestRun: null,
    lastVisitedAt: null,
    archivedAt: null,
    deletedAt: null,
    snoozedUntil: null,
    updatedAt: "2026-12-03T10:00:00.000Z",
    ...patch,
  } as unknown as TodayShell;
}

const runtime = (status: string, extra: object = {}) => ({
  status,
  activeRunId: null,
  providerInstanceId: "codex",
  providerName: null,
  lastError: null,
  updatedAt: "2026-12-03T09:00:00.000Z",
  ...extra,
});

describe("todayReason", () => {
  it("ranks the user's requests above run states", () => {
    expect(
      todayReason(shell("a", { hasPendingApprovals: true, runtime: runtime("running") })),
    ).toBe("approval");
    expect(todayReason(shell("a", { hasPendingUserInput: true }))).toBe("input");
    expect(todayReason(shell("a", { pendingSubagentRequest: "approval" }))).toBe("approval");
    expect(todayReason(shell("a", { pendingGuestMessageCount: 2 }))).toBe("request");
  });

  it("leaves working and quiet threads out", () => {
    expect(todayReason(shell("a", { runtime: runtime("running") }))).toBeNull();
    expect(todayReason(shell("a", { runtime: runtime("idle") }))).toBeNull();
    expect(todayReason(shell("a"))).toBeNull();
  });

  it("reads plans, failures and limits", () => {
    expect(
      todayReason(shell("a", { interactionMode: "plan", hasActionableProposedPlan: true })),
    ).toBe("plan");
    expect(todayReason(shell("a", { runtime: runtime("failed") }))).toBe("failed");
    expect(
      todayReason(shell("a", { runtime: runtime("failed", { lastErrorClass: "usage_limit" }) })),
    ).toBe("limited");
  });

  it("counts a finish as unread only with visit tracking", () => {
    const run = { status: "completed", completedAt: "2026-12-03T11:00:00.000Z" };
    expect(
      todayReason(shell("a", { latestRun: run, lastVisitedAt: "2026-12-03T10:00:00.000Z" })),
    ).toBe("finished");
    expect(
      todayReason(shell("a", { latestRun: run, lastVisitedAt: "2026-12-03T11:30:00.000Z" })),
    ).toBeNull();
    expect(todayReason(shell("a", { latestRun: run, lastVisitedAt: undefined }))).toBeNull();
  });
});

describe("buildTodayQueue", () => {
  it("orders by urgency, then the longest wait", () => {
    const queue = buildTodayQueue(
      [
        shell("fail", { runtime: runtime("failed") }),
        shell("late", {
          hasPendingApprovals: true,
          runtime: runtime("waiting", { updatedAt: "2026-12-03T11:00:00.000Z" }),
        }),
        shell("early", {
          hasPendingApprovals: true,
          runtime: runtime("waiting", { updatedAt: "2026-12-03T08:00:00.000Z" }),
        }),
        shell("ask", { hasPendingUserInput: true }),
      ],
      NOW,
    );
    expect(queue.map((card) => card.threadId)).toEqual(["early", "late", "ask", "fail"]);
    expect(queue[0]?.key).toBe("env-a/early");
  });

  it("drops archived, deleted and snoozed threads unless a request wakes them", () => {
    const later = "2026-12-04T00:00:00.000Z";
    const queue = buildTodayQueue(
      [
        shell("archived", { hasPendingApprovals: true, archivedAt: "2026-12-01T00:00:00.000Z" }),
        shell("deleted", { hasPendingApprovals: true, deletedAt: "2026-12-01T00:00:00.000Z" }),
        shell("snoozedFail", { runtime: runtime("failed"), snoozedUntil: later }),
        shell("snoozedAsk", { hasPendingUserInput: true, snoozedUntil: later }),
        shell("expired", { runtime: runtime("failed"), snoozedUntil: "2026-12-02T00:00:00.000Z" }),
      ],
      NOW,
    );
    expect(queue.map((card) => card.threadId).sort()).toEqual(["expired", "snoozedAsk"]);
  });
});

describe("Today session", () => {
  const cards = buildTodayQueue(
    [shell("a", { hasPendingApprovals: true }), shell("b", { hasPendingUserInput: true })],
    NOW,
  );

  it("counts a card done only when it leaves while its desktop is connected", () => {
    let session = advanceTodaySession(EMPTY_TODAY_SESSION, cards, new Set(["env-a"]));
    expect(session.done).toEqual([]);
    expect(advanceTodaySession(session, [cards[1]!], new Set()).done).toEqual([]);
    session = advanceTodaySession(session, [cards[1]!], new Set(["env-a"]));
    expect(session.done).toEqual(["env-a/a"]);
    expect(advanceTodaySession(session, [cards[1]!], new Set(["env-a"]))).toBe(session);
  });

  it("sets a card aside, then starts over when all are aside", () => {
    let session = advanceTodaySession(EMPTY_TODAY_SESSION, cards, new Set(["env-a"]));
    session = setTodayCardAside(session, "env-a/a");
    const shown = todayScreenState({ source: "ready", queue: cards, session });
    expect(shown.kind === "card" && shown.card.threadId).toBe("b");
    session = setTodayCardAside(session, "env-a/b");
    const again = todayScreenState({ source: "ready", queue: cards, session });
    expect(again.kind === "card" && again.card.threadId).toBe("a");
  });

  it("never claims an empty day without a live desktop", () => {
    expect(
      todayScreenState({ source: "offline", queue: [], session: EMPTY_TODAY_SESSION }),
    ).toEqual({ kind: "offline", card: null, remaining: 0 });
    expect(
      todayScreenState({ source: "ready", queue: [], session: EMPTY_TODAY_SESSION }).kind,
    ).toBe("all-done");
    expect(
      todayScreenState({ source: "loading", queue: cards, session: EMPTY_TODAY_SESSION }).kind,
    ).toBe("loading");
  });
});

describe("todaySourceState", () => {
  const base = {
    isLoadingConnections: false,
    hasConnections: true,
    hasReadyEnvironment: true,
    hasConnectingEnvironment: false,
    hasLoadedShellSnapshot: true,
    hasPendingShellSnapshot: false,
  };
  it("reads the workspace", () => {
    expect(todaySourceState(base)).toBe("ready");
    expect(todaySourceState({ ...base, isLoadingConnections: true })).toBe("loading");
    expect(todaySourceState({ ...base, hasConnections: false })).toBe("no-connections");
    expect(
      todaySourceState({ ...base, hasReadyEnvironment: false, hasConnectingEnvironment: true }),
    ).toBe("loading");
    expect(todaySourceState({ ...base, hasReadyEnvironment: false })).toBe("offline");
    expect(todaySourceState({ ...base, hasLoadedShellSnapshot: false })).toBe("offline");
  });
});
