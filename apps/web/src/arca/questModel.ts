import type { ScheduledTask } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { msg } from "gt-react";

import { m } from "../i18n/messages";

// Arca T: the quest log's "Running" list, derived only from T3's own state: the thread's run,
// its child threads (subagents and delegate_task workers), its background work, its loops and
// scheduled tasks, and its pull request watches.

export type QuestTone = "running" | "waiting" | "done" | "failed" | "idle";

export interface QuestItem {
  readonly key: string;
  readonly kind: "run" | "worker" | "background" | "loop" | "pr";
  readonly title: string;
  readonly detail: string;
  readonly tone: QuestTone;
  /** A child thread to open, when the item is one. */
  readonly threadId?: string;
  /** A scheduled task that can be stopped. */
  readonly scheduledTaskId?: string;
  readonly url?: string;
}

const ACTIVE = new Set(["preparing", "queued", "starting", "running"]);

export function runTone(status: string | undefined | null): QuestTone {
  if (!status || status === "idle") return "idle";
  if (ACTIVE.has(status)) return "running";
  if (status === "waiting") return "waiting";
  if (status === "completed") return "done";
  return "failed";
}

const RUN_LABEL: Record<QuestTone, string> = {
  running: msg("Working"),
  waiting: msg("Waiting for you"),
  done: msg("Finished"),
  failed: msg("Stopped"),
  idle: msg("Idle"),
};
const label = (tone: QuestTone) => m(RUN_LABEL[tone]);

function span(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)}h`;
  return `${Math.round(minutes / 1440)}d`;
}

function elapsed(iso: string, now: number): string {
  return span(Math.max(1, Math.round((now - Date.parse(iso)) / 60_000)));
}

export function relativeTime(iso: string, now: number): string {
  const ms = Date.parse(iso) - now;
  const abs = Math.abs(ms);
  const minutes = Math.round(abs / 60_000);
  if (minutes < 1) return m(msg("now"));
  const text = span(minutes);
  return ms >= 0 ? m(msg("in {span}", { span: text })) : m(msg("{span} ago", { span: text }));
}

export function deriveQuestItems(input: {
  readonly thread: EnvironmentThreadShell | null;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly tasks: ReadonlyArray<ScheduledTask>;
  readonly now: number;
}): QuestItem[] {
  const { thread, now } = input;
  if (!thread) return [];
  const items: QuestItem[] = [];
  const tone = runTone(thread.runtime?.status);
  if (
    tone === "running" ||
    tone === "waiting" ||
    thread.hasPendingApprovals ||
    thread.hasPendingUserInput
  ) {
    items.push({
      key: `run:${thread.id}`,
      kind: "run",
      title: m(msg("This thread")),
      detail:
        thread.hasPendingApprovals || thread.hasPendingUserInput
          ? m(msg("Needs your answer"))
          : thread.runtime?.activityStartedAt
            ? `${label(tone)} · ${elapsed(thread.runtime.activityStartedAt, now)}`
            : label(tone),
      tone: thread.hasPendingApprovals || thread.hasPendingUserInput ? "waiting" : tone,
    });
  }
  for (const child of input.threads) {
    if (child.environmentId !== thread.environmentId) continue;
    if (child.lineage.parentThreadId !== thread.id || child.archivedAt || child.deletedAt) continue;
    if (child.lineage.sideChat) continue;
    const childTone = runTone(child.runtime?.status ?? child.latestRun?.status);
    items.push({
      key: `worker:${child.id}`,
      kind: "worker",
      title: child.title || m(msg("Worker")),
      detail: `${child.lineage.relationshipToParent === "fork" ? m(msg("Fork")) : m(msg("Worker"))} · ${label(childTone)}`,
      tone: childTone,
      threadId: child.id,
    });
  }
  for (const work of thread.pendingBackgroundTasks) {
    items.push({
      key: `bg:${work.taskId}`,
      kind: "background",
      title:
        work.description ??
        ("command" in work && work.command ? work.command : m(msg("Background work"))),
      detail:
        work.kind === "monitor"
          ? m(msg("Monitor · running"))
          : work.kind === "command"
            ? m(msg("Command · running"))
            : m(msg("Background · running")),
      tone: "running",
    });
  }
  for (const task of input.tasks) {
    if (task.threadId !== thread.id) continue;
    const next =
      task.enabled && task.nextRunAt
        ? m(msg("next {when}", { when: relativeTime(task.nextRunAt, now) }))
        : task.enabled
          ? ""
          : m(msg("stopped"));
    const cadence =
      task.schedule.type === "interval"
        ? m(msg("Every {interval}", { interval: formatEvery(task.schedule.everyMs) }))
        : task.schedule.type === "once"
          ? m(msg("Once"))
          : task.schedule.type === "webhook"
            ? m(msg("Webhook"))
            : m(msg("Scheduled"));
    items.push({
      key: `task:${task.id}`,
      kind: "loop",
      title: task.title,
      detail: [cadence, next, m(msg("{count} runs", { count: task.runCount }))]
        .filter(Boolean)
        .join(" · "),
      tone:
        task.lastRunStatus === "running"
          ? "running"
          : task.lastRunStatus === "failed"
            ? "failed"
            : task.enabled
              ? "waiting"
              : "idle",
      scheduledTaskId: task.id,
    });
  }
  for (const pr of thread.pullRequests) {
    if (!pr.watch) continue;
    const failed = pr.watch.failedChecks.length;
    items.push({
      key: `pr:${pr.repository}#${pr.number}`,
      kind: "pr",
      title: pr.snapshot?.title ?? `#${pr.number}`,
      detail: `#${pr.number} · ${failed ? m(msg("{count} checks failing", { count: failed })) : pr.watch.passed ? m(msg("checks passed")) : m(msg("watching checks"))}`,
      tone: failed ? "failed" : pr.watch.passed ? "done" : "running",
      url: pr.url,
    });
  }
  return items;
}

export function formatEvery(ms: number): string {
  if (ms % 86_400_000 === 0) return `${ms / 86_400_000}d`;
  if (ms % 3_600_000 === 0) return `${ms / 3_600_000}h`;
  return `${Math.round(ms / 60_000)}m`;
}

/** The prompt a loop runs with: the work, then how it ends itself. */
export function loopPrompt(input: { readonly what: string; readonly stopWhen: string }): string {
  const what = input.what.trim();
  const stop = input.stopWhen.trim();
  if (!stop) return what;
  // oxlint-disable-next-line t3code/no-untranslated-copy -- the agent reads this prompt, not the user
  return `${what}\n\nStop condition: ${stop}\nWhen this is true, report it and stop this loop: call list_scheduled_tasks, find the task bound to this thread with this prompt, and call schedule_task with that scheduledTaskId and enabled=false.`;
}
