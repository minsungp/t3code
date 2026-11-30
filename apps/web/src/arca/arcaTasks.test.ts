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
