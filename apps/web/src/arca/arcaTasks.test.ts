import { describe, expect, it } from "vite-plus/test";

import type { WorkLogEntry } from "../session-logic";
import { dueLabel, groupTasks, parseTaskDrafts, splitLines, type Board } from "./arcaTasks";
import { plainWorkSummary } from "./devDetails";

const today = "2026-11-30";

function task(id: string, overrides: Partial<Board["tasks"][number]> = {}): Board["tasks"][number] {
  return {
    id,
    title: id,
    state: "todo",
    due: null,
    assigneeId: "me",
    createdBy: "me",
    sourceKind: "manual",
    sourceRef: null,
    sourceQuote: null,
    ...overrides,
  };
}

describe("groupTasks", () => {
  it("sorts my open tasks into today, later and waiting, and hides other people's", () => {
    const board: Board = {
      me: "me",
      tasks: [
        task("due-today", { due: today }),
        task("overdue", { due: "2026-11-28" }),
        task("doing", { state: "doing" }),
        task("next-week", { due: "2026-12-07" }),
        task("no-date"),
        task("marked-waiting"),
        task("delegated", { assigneeId: "joon" }),
        task("theirs", { assigneeId: "joon", createdBy: "joon" }),
        task("finished", { state: "done" }),
      ],
    };
    const groups = groupTasks(board, { "marked-waiting": { waiting: true } }, today);
    expect(groups.today.map((t) => t.id)).toEqual(["overdue", "due-today", "doing"]);
    expect(groups.later.map((t) => t.id)).toEqual(["next-week", "no-date"]);
    expect(groups.waiting.map((t) => t.id).toSorted()).toEqual(["delegated", "marked-waiting"]);
    expect(groups.done.map((t) => t.id)).toEqual(["finished"]);
  });
});

describe("brain dump parsing", () => {
  it("keeps valid tasks, known projects and real dates only", () => {
    const drafts = parseTaskDrafts(
      '```json\n{"tasks":[{"title":"Send Joon the deck","project":"arca","due":"2026-12-01","waiting":false},' +
        '{"title":"  ","project":null},{"title":"Fix login","project":"Unknown","due":"Friday"},' +
        '{"title":"Brian to reply","waiting":true}]}\n```',
      ["Arca", "MINT"],
    );
    expect(drafts).toEqual([
      { title: "Send Joon the deck", project: "Arca", due: "2026-12-01", waiting: false },
      { title: "Fix login", project: null, due: null, waiting: false },
      { title: "Brian to reply", project: null, due: null, waiting: true },
    ]);
    expect(parseTaskDrafts("sorry, I can't", [])).toEqual([]);
  });

  it("falls back to one task per line", () => {
    expect(splitLines("- buy milk\n\n2) call mom\n• 내일 덱 보내기").map((d) => d.title)).toEqual([
      "buy milk",
      "call mom",
      "내일 덱 보내기",
    ]);
  });

  it("labels due dates plainly", () => {
    expect(dueLabel("2026-11-30", today)).toBe("Today");
    expect(dueLabel("2026-12-01", today)).toBe("Tomorrow");
    expect(dueLabel("2026-11-20", today)).toBe("Overdue · 11-20");
    expect(dueLabel("2026-12-09", today)).toBe("12/09");
  });
});

describe("plainWorkSummary", () => {
  const entry = (overrides: Partial<WorkLogEntry>): WorkLogEntry =>
    ({
      id: Math.random().toString(),
      createdAt: "",
      label: "",
      tone: "tool",
      ...overrides,
    }) as WorkLogEntry;

  it("says what changed without naming tools, commands or paths", () => {
    const { text, failed } = plainWorkSummary([
      entry({ itemType: "file_change", changedFiles: ["a.ts", "b.ts"] }),
      entry({ itemType: "file_change", changedFiles: ["b.ts", "c.ts"] }),
      entry({
        itemType: "command_execution",
        command: "git commit -m x",
        rawCommand: "git commit -m x",
      }),
      entry({ itemType: "command_execution", command: "vp test run", rawCommand: "vp test run" }),
    ]);
    expect(text).toBe("Changed 3 files · Saved a version · Checked the work");
    expect(text).not.toMatch(/git|vp|\.ts/);
    expect(failed).toBe(false);
  });

  it("flags a failed step and never returns an empty line", () => {
    expect(plainWorkSummary([entry({ tone: "error" })]).failed).toBe(true);
    expect(plainWorkSummary([]).text).toBe("Worked on it");
    expect(plainWorkSummary([entry({ tone: "info", itemType: "system_notice" })]).text).toBe(
      "1 note needs a look",
    );
  });
});

describe("uploadLocalTasks", () => {
  it("runs once at a time, skips tasks Arca already has, and keeps meeting links", async () => {
    const { useArcaUiStore } = await import("./arcaStore");
    const { uploadLocalTasks } = await import("./arcaTasks");
    const posts: unknown[] = [];
    const saved = task("srv-1", { title: "Already there", createdBy: "me" });
    (globalThis as { window?: unknown }).window = {
      arcaBridge: {
        api: async (method: string, path: string, body?: unknown) => {
          if (method === "GET") return { status: 200, data: { me: "me", tasks: [saved] } };
          posts.push(body);
          return { status: 200, data: { task: task(`srv-${posts.length + 1}`) } };
        },
      },
    };
    // "Already there" was sent once before and its answer was lost.
    const saved2 = { ...saved, createdAt: "2026-11-30T12:00:05.000Z" };
    Object.assign(saved, saved2);
    useArcaUiStore.setState({
      uploadAttempts: { "local:a": "2026-11-30T12:00:00.000Z" },
      localTasks: [
        task("local:a", { title: "Already there", createdBy: "local" }),
        task("local:b", {
          title: "From a note",
          sourceKind: "meeting",
          sourceRef: "local:2026-11-30-abcd1234",
          sourceQuote: "From a note",
        }),
      ],
    });
    const [first, second] = await Promise.all([uploadLocalTasks(), uploadLocalTasks()]);
    expect(first).toBe(2);
    expect(second).toBe(2);
    expect(posts).toEqual([
      expect.objectContaining({ title: "From a note", sourceRef: "local:2026-11-30-abcd1234" }),
    ]);
    expect(useArcaUiStore.getState().localTasks).toEqual([]);
  });
});

describe("uploadLocalTasks safety", () => {
  it("keeps every task when the board can't be read, and never merges tasks from other notes", async () => {
    const { useArcaUiStore } = await import("./arcaStore");
    const { uploadLocalTasks } = await import("./arcaTasks");
    const posts: unknown[] = [];
    let boardStatus = 503;
    const lookalike = task("srv-9", {
      title: "Same title",
      createdBy: "me",
      sourceRef: "meeting-a",
      sourceQuote: "Same title",
      createdAt: "2026-11-30T12:00:00.000Z",
    });
    (globalThis as { window?: unknown }).window = {
      arcaBridge: {
        api: async (method: string, _path: string, body?: unknown) => {
          if (method === "GET")
            return { status: boardStatus, data: { me: "me", tasks: [lookalike] } };
          posts.push(body);
          return { status: 200, data: { task: task(`srv-${posts.length + 10}`) } };
        },
      },
    };
    const mine = task("local:c", {
      title: "Same title",
      createdBy: "local",
      sourceRef: "local:meeting-b",
      sourceQuote: "Same title",
      createdAt: "2026-11-30T11:00:00.000Z",
    });
    useArcaUiStore.setState({ localTasks: [mine] });
    expect(await uploadLocalTasks()).toBe(0);
    expect(posts).toEqual([]);
    expect(useArcaUiStore.getState().localTasks).toHaveLength(1);
    boardStatus = 200;
    expect(await uploadLocalTasks()).toBe(1);
    expect(posts).toHaveLength(1);
  });
});

describe("uploadLocalTasks lookalikes", () => {
  it("sends a task never sent before even when the board has one that looks the same", async () => {
    const { useArcaUiStore } = await import("./arcaStore");
    const { uploadLocalTasks } = await import("./arcaTasks");
    const posts: unknown[] = [];
    const otherDevice = task("srv-noon", {
      title: "Call mom",
      createdBy: "me",
      createdAt: "2026-11-30T12:00:00.000Z",
    });
    (globalThis as { window?: unknown }).window = {
      arcaBridge: {
        api: async (method: string, _path: string, body?: unknown) => {
          if (method === "GET") return { status: 200, data: { me: "me", tasks: [otherDevice] } };
          posts.push(body);
          return { status: 200, data: { task: task("srv-new") } };
        },
      },
    };
    useArcaUiStore.setState({
      uploadAttempts: {},
      localTasks: [
        task("local:m", {
          title: "Call mom",
          createdBy: "local",
          createdAt: "2026-11-30T11:00:00.000Z",
        }),
      ],
    });
    expect(await uploadLocalTasks()).toBe(1);
    expect(posts).toHaveLength(1);
    expect(useArcaUiStore.getState().uploadAttempts).toEqual({});
  });
});

describe("uploadLocalTasks failed answers", () => {
  it("forgets an attempt Arca refused, so a lookalike can't stand in for it later", async () => {
    const { useArcaUiStore } = await import("./arcaStore");
    const { uploadLocalTasks } = await import("./arcaTasks");
    const posts: unknown[] = [];
    let postStatus = 503;
    const lookalike = task("srv-other", {
      title: "Pay rent",
      createdBy: "me",
      createdAt: "2999-01-01T00:00:00.000Z",
    });
    (globalThis as { window?: unknown }).window = {
      arcaBridge: {
        api: async (method: string, _path: string, body?: unknown) => {
          if (method === "GET") return { status: 200, data: { me: "me", tasks: [lookalike] } };
          posts.push(body);
          return postStatus === 200
            ? { status: 200, data: { task: task("srv-mine") } }
            : { status: postStatus, data: {} };
        },
      },
    };
    useArcaUiStore.setState({
      uploadAttempts: {},
      localTasks: [task("local:r", { title: "Pay rent", createdBy: "local" })],
    });
    expect(await uploadLocalTasks()).toBe(0);
    expect(useArcaUiStore.getState().uploadAttempts).toEqual({});
    postStatus = 200;
    expect(await uploadLocalTasks()).toBe(1);
    expect(posts).toHaveLength(2);
  });

  it("never restores unused dictation from an older save", async () => {
    const { useArcaUiStore } = await import("./arcaStore");
    window.localStorage?.setItem(
      "arca-t:ui:v1",
      JSON.stringify({
        state: { dictatedText: { owner: 3, text: "secret" }, accountScope: 3 },
        version: 0,
      }),
    );
    await useArcaUiStore.persist.rehydrate();
    expect(useArcaUiStore.getState().dictatedText).toBeNull();
    expect(useArcaUiStore.getState().accountScope).toBe(0);
  });
});
