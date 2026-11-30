import type { ScheduledTask } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { describe, expect, it } from "vite-plus/test";

import { deriveQuestItems, formatEvery, loopPrompt, relativeTime } from "./questModel";

const now = Date.parse("2026-11-30T12:00:00.000Z");

function shell(overrides: Partial<EnvironmentThreadShell>): EnvironmentThreadShell {
  return {
    environmentId: "env",
    id: "t1",
    title: "Main",
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: "t1" },
    runtime: null,
    latestRun: null,
    pendingBackgroundTasks: [],
    pullRequests: [],
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    archivedAt: null,
    deletedAt: null,
    ...overrides,
  } as unknown as EnvironmentThreadShell;
}

describe("deriveQuestItems", () => {
  it("lists the active run, live workers, loops and watched PRs", () => {
    const thread = shell({
      runtime: { status: "running", activityStartedAt: "2026-11-30T11:50:00.000Z" } as never,
      pullRequests: [
        {
          host: "github.com",
          repository: "minsungp/t3code",
          number: 7,
          url: "https://github.com/minsungp/t3code/pull/7",
          snapshot: { title: "Arca T" },
          watch: { failedChecks: [], passed: false },
        } as never,
      ],
    });
    const worker = shell({
      id: "t2" as never,
      title: "Build rail",
      lineage: {
        parentThreadId: "t1",
        relationshipToParent: "subagent",
        rootThreadId: "t1",
      } as never,
      runtime: { status: "running" } as never,
    });
    const archived = shell({
      id: "t3" as never,
      lineage: {
        parentThreadId: "t1",
        relationshipToParent: "subagent",
        rootThreadId: "t1",
      } as never,
      archivedAt: "2026-11-30T10:00:00.000Z",
    });
    const loop = {
      id: "scheduled-task:1",
      title: "Check CI",
      threadId: "t1",
      enabled: true,
      schedule: { type: "interval", everyMs: 1_800_000 },
      nextRunAt: "2026-11-30T12:30:00.000Z",
      lastRunStatus: "succeeded",
      runCount: 3,
    } as unknown as ScheduledTask;
    const items = deriveQuestItems({
      thread,
      threads: [thread, worker, archived],
      tasks: [loop],
      now,
    });
    expect(items.map((item) => item.kind)).toEqual(["run", "worker", "loop", "pr"]);
    expect(items[0]!.detail).toBe("Working · 10m");
    expect(items[1]).toMatchObject({ threadId: "t2", tone: "running" });
    expect(items[2]).toMatchObject({
      detail: "Every 30m · next in 30m · 3 runs",
      scheduledTaskId: "scheduled-task:1",
    });
    expect(items[3]).toMatchObject({ detail: "#7 · watching checks", tone: "running" });
  });

  it("is empty for an idle thread with nothing attached", () => {
    expect(deriveQuestItems({ thread: shell({}), threads: [], tasks: [], now })).toEqual([]);
  });
});

describe("helpers", () => {
  it("formats intervals, relative times and loop prompts", () => {
    expect(formatEvery(3_600_000)).toBe("1h");
    expect(formatEvery(300_000)).toBe("5m");
    expect(relativeTime("2026-11-30T14:00:00.000Z", now)).toBe("in 2h");
    expect(relativeTime("2026-11-30T11:59:50.000Z", now)).toBe("now");
    expect(loopPrompt({ what: "Check CI", stopWhen: "" })).toBe("Check CI");
    expect(loopPrompt({ what: "Check CI", stopWhen: "all green" })).toContain("enabled=false");
  });
});
