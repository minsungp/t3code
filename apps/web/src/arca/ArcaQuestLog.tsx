import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ScheduledTaskId,
  type ThreadId,
} from "@t3tools/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import {
  CheckIcon,
  ChevronRightIcon,
  CircleDotIcon,
  CircleIcon,
  ExternalLinkIcon,
  LoaderIcon,
  RepeatIcon,
  SquareIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { ThreadDetailsSection } from "../components/chat/ThreadDetailsSection";
import { ThreadDetailsControl } from "../components/chat/ThreadDetailsControl";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { toastManager } from "../components/ui/toast";
import { cn } from "../lib/utils";
import type { TaskListPlan } from "../session-logic";
import { useProject, useQuietThreadShell, useQuietThreadShells } from "../state/entities";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";
import { readEnvironmentScope } from "../state/session";
import { useAtomCommand } from "../state/use-atom-command";
import { readLocalApi } from "../localApi";
import { useArcaUiStore } from "./arcaStore";
import { groupTasks, localDay, setTaskState, useArcaBoard, type BoardTask } from "./arcaTasks";
import { ArcaLoopDialog } from "./ArcaLoopDialog";
import { deriveQuestItems, type QuestTone } from "./questModel";
import { useArcaGet, useArcaStatus } from "./useArcaAccount";

// Arca T: the quest log that leads the right panel: the one life goal, this thread's goal, this
// project's open tasks (the same Arca board Home shows), then the work running for it.

interface NowCard {
  readonly title: string;
}

const TONE_CLASS: Record<QuestTone, string> = {
  running: "bg-sky-500",
  waiting: "bg-amber-500",
  done: "bg-emerald-500",
  failed: "bg-destructive",
  idle: "bg-muted-foreground/40",
};

export function ArcaQuestLog(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly isServerThread: boolean;
  readonly taskList: TaskListPlan | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const ref = scopeThreadRef(props.environmentId, props.threadId);
  const thread = useQuietThreadShell(props.isServerThread ? ref : null);
  const threads = useQuietThreadShells();
  const tasksQuery = useEnvironmentQuery(
    props.isServerThread
      ? serverEnvironment.scheduledTasksLive({ environmentId: props.environmentId, input: {} })
      : null,
    m,
  );
  const setTaskEnabled = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    label: "arca quest stop loop",
  });
  const [loopOpen, setLoopOpen] = useState(false);
  const [stopping, setStopping] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a 30 s tick keeps "next in 5m" honest without re-rendering on every stream event
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const items = deriveQuestItems({ thread, threads, tasks: tasksQuery.data?.tasks ?? [], now });
  const goalKey = `${props.environmentId}:${props.threadId}`;
  const localGoal = useArcaUiStore((state) => state.goals[goalKey] ?? "");
  const setGoal = useArcaUiStore((state) => state.setGoal);
  const goal = thread?.goal?.objective ?? localGoal;
  const project = useProject(
    thread ? scopeProjectRef(props.environmentId, thread.projectId) : null,
  );

  const stopLoop = async (id: string) => {
    if (stopping || !readEnvironmentScope(props.environmentId, AuthOrchestrationOperateScope))
      return;
    setStopping(id);
    const result = await setTaskEnabled({
      environmentId: props.environmentId,
      input: { id: id as ScheduledTaskId, enabled: false },
    });
    setStopping(null);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: gt("Could not stop the loop"),
        description: thrownErrorMessage(error, m) ?? String(error),
      });
    }
  };

  return (
    <div data-arca-quest-log="">
      <LifeRow />
      <ThreadDetailsSection headingId="arca-quest-goal" title={gt("Goal")}>
        <EditableLine
          value={goal}
          placeholder={gt("What is this thread for?")}
          readOnly={thread?.goal != null}
          onCommit={(value) => setGoal(goalKey, value)}
        />
      </ThreadDetailsSection>
      {project ? <ProjectTasks projectName={project.title} /> : null}
      {props.taskList && props.taskList.steps.length > 0 ? (
        <ThreadDetailsSection
          headingId="arca-quest-steps"
          title={gt("Agent's checklist")}
          actions={
            <span className="text-2xs text-muted-foreground">
              {props.taskList.steps.filter((step) => step.status === "completed").length}/
              {props.taskList.steps.length}
            </span>
          }
        >
          <ul className="m-0 max-h-48 list-none overflow-y-auto p-0">
            {props.taskList.steps.map((step) => (
              <li key={step.id} className="flex items-start gap-2.5 px-2.5 py-1 text-sm">
                <span className="mt-0.5 shrink-0 text-muted-foreground">
                  {step.status === "completed" ? (
                    <CheckIcon className="size-3.5 text-success" />
                  ) : step.status === "running" ? (
                    <LoaderIcon className="size-3.5 animate-spin motion-reduce:animate-none" />
                  ) : (
                    <CircleIcon className="size-3.5" />
                  )}
                </span>
                <span
                  className={cn(
                    "min-w-0",
                    step.status === "completed" && "text-muted-foreground line-through",
                  )}
                >
                  {step.text}
                </span>
              </li>
            ))}
          </ul>
        </ThreadDetailsSection>
      ) : null}
      {props.isServerThread ? (
        <ThreadDetailsSection
          headingId="arca-quest-running"
          title={gt("Running")}
          actions={
            <SharedTooltipTrigger
              label={gt("Make this a loop")}
              render={
                <ThreadDetailsControl
                  size="icon-xs"
                  variant="ghost"
                  part="icon"
                  aria-label={gt("Make this a loop")}
                  disabled={thread === null}
                  onClick={() => setLoopOpen(true)}
                >
                  <RepeatIcon className="size-3.5" />
                </ThreadDetailsControl>
              }
            />
          }
        >
          {items.length === 0 ? (
            <button
              type="button"
              disabled={thread === null}
              onClick={() => setLoopOpen(true)}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm text-muted-foreground hover:bg-black/[0.035] dark:hover:bg-white/[0.08]"
            >
              <RepeatIcon className="size-4 shrink-0" />
              {gt("Nothing running. Make this a loop")}
            </button>
          ) : (
            <ul className="m-0 max-h-64 list-none overflow-y-auto p-0">
              {items.map((item) => (
                <QuestRow
                  key={item.key}
                  tone={item.tone}
                  title={item.title}
                  detail={item.detail}
                  onOpen={
                    item.threadId
                      ? () =>
                          void navigate({
                            to: "/$environmentId/$threadId",
                            params: {
                              environmentId: props.environmentId,
                              threadId: item.threadId!,
                            },
                          })
                      : item.url
                        ? () => void readLocalApi()?.shell.openExternal(item.url!)
                        : undefined
                  }
                  openIcon={
                    item.url ? (
                      <ExternalLinkIcon className="size-3.5" />
                    ) : (
                      <ChevronRightIcon className="size-3.5" />
                    )
                  }
                  action={
                    item.scheduledTaskId && item.tone !== "idle" ? (
                      <SharedTooltipTrigger
                        label={gt("Stop loop")}
                        render={
                          <ThreadDetailsControl
                            size="icon-xs"
                            variant="ghost"
                            part="icon"
                            aria-label={gt("Stop loop")}
                            disabled={stopping === item.scheduledTaskId}
                            onClick={() => void stopLoop(item.scheduledTaskId!)}
                          >
                            <SquareIcon className="size-3 fill-current" />
                          </ThreadDetailsControl>
                        }
                      />
                    ) : null
                  }
                />
              ))}
            </ul>
          )}
        </ThreadDetailsSection>
      ) : null}
      {loopOpen && thread ? (
        <ArcaLoopDialog thread={thread} onClose={() => setLoopOpen(false)} />
      ) : null}
    </div>
  );
}

/** Open Arca tasks tagged with this thread's project, from the board Home reads. */
function ProjectTasks({ projectName }: { projectName: string }) {
  const gt = useGT();
  const { result } = useArcaBoard();
  const taskMeta = useArcaUiStore((state) => state.taskMeta);
  const [today] = useState(() => localDay(new Date()));
  const [busy, setBusy] = useState<string | null>(null);
  if (result?.status !== 200) return null;
  const groups = groupTasks(result.data, taskMeta, today);
  const open = [...groups.today, ...groups.later, ...groups.waiting].filter(
    (task) => taskMeta[task.id]?.project === projectName,
  );
  const complete = async (task: BoardTask) => {
    setBusy(task.id);
    await setTaskState(task.id, "done");
    setBusy(null);
  };
  return (
    <ThreadDetailsSection
      headingId="arca-quest-tasks"
      title={gt("Tasks")}
      actions={
        open.length ? <span className="text-2xs text-muted-foreground">{open.length}</span> : null
      }
    >
      {open.length === 0 ? (
        <p className="px-2.5 py-1 text-xs text-muted-foreground">
          {gt("No open tasks for {project}. Add them on Home.", { project: projectName })}
        </p>
      ) : (
        <ul className="m-0 max-h-48 list-none overflow-y-auto p-0">
          {open.map((task) => (
            <li
              key={task.id}
              className="group flex items-start gap-2.5 rounded-lg px-2.5 py-1 text-sm hover:bg-black/[0.035] dark:hover:bg-white/[0.08]"
            >
              <button
                type="button"
                aria-label={gt("Mark done")}
                disabled={busy === task.id}
                onClick={() => void complete(task)}
                className="mt-0.5 shrink-0 text-muted-foreground hover:text-foreground"
              >
                {busy === task.id ? (
                  <LoaderIcon className="size-3.5 animate-spin motion-reduce:animate-none" />
                ) : (
                  <CircleIcon className="size-3.5" />
                )}
              </button>
              <span className="min-w-0 flex-1">{task.title}</span>
              {task.due ? (
                <span className="shrink-0 text-xs text-muted-foreground">{task.due.slice(5)}</span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </ThreadDetailsSection>
  );
}

function QuestRow(props: {
  tone: QuestTone;
  title: string;
  detail: string;
  onOpen: (() => void) | undefined;
  openIcon: ReactNode;
  action: ReactNode;
}) {
  const body = (
    <>
      <span
        className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", TONE_CLASS[props.tone])}
        aria-hidden
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-foreground/85">{props.title}</span>
        <span className="block truncate text-xs text-muted-foreground">{props.detail}</span>
      </span>
    </>
  );
  return (
    <li className="group flex items-center gap-1 rounded-lg hover:bg-black/[0.035] dark:hover:bg-white/[0.08]">
      {props.onOpen ? (
        <button
          type="button"
          onClick={props.onOpen}
          className="flex min-w-0 flex-1 items-start gap-2.5 px-2.5 py-1.5 text-left"
        >
          {body}
          <span className="mt-1 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100">
            {props.openIcon}
          </span>
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-start gap-2.5 px-2.5 py-1.5">{body}</div>
      )}
      {props.action ? <span className="pr-1.5">{props.action}</span> : null}
    </li>
  );
}

function LifeRow() {
  const gt = useGT();
  const life = useArcaUiStore((state) => state.life);
  const setLife = useArcaUiStore((state) => state.setLife);
  const { status } = useArcaStatus();
  const now = useArcaGet<NowCard>(status?.linked && !life ? "/api/arca/now" : null);
  const fromArca = now.result?.status === 200 ? now.result.data.title : "";
  return (
    <ThreadDetailsSection
      headingId="arca-quest-life"
      title={gt("Life")}
      separated={false}
      actions={
        !life && fromArca ? (
          <span className="text-2xs text-muted-foreground">{gt("from Arca")}</span>
        ) : null
      }
    >
      <div className="flex items-start gap-2 rounded-lg border border-primary/25 bg-primary/6 px-0.5 dark:bg-primary/10">
        <CircleDotIcon className="mt-2 ml-2 size-3.5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <EditableLine
            value={life || fromArca}
            placeholder={gt("Your one goal right now")}
            onCommit={(value) => setLife(value === fromArca ? "" : value)}
            bare
          />
        </div>
      </div>
    </ThreadDetailsSection>
  );
}

function EditableLine(props: {
  value: string;
  placeholder: string;
  readOnly?: boolean;
  bare?: boolean;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  if (props.readOnly) {
    return <p className="px-2.5 py-1.5 text-sm font-medium text-foreground/85">{props.value}</p>;
  }
  return (
    <textarea
      rows={1}
      value={draft ?? props.value}
      placeholder={props.placeholder}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== props.value) props.onCommit(draft);
        setDraft(null);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
          event.currentTarget.blur();
        }
        if (event.key === "Escape") {
          setDraft(null);
          event.currentTarget.blur();
        }
      }}
      className={cn(
        "field-sizing-content block w-full resize-none bg-transparent px-2.5 py-1.5 text-sm font-medium text-foreground/85 outline-none placeholder:font-normal placeholder:text-muted-foreground/70",
        !props.bare &&
          "rounded-lg hover:bg-black/[0.035] focus:bg-black/[0.035] dark:hover:bg-white/[0.08] dark:focus:bg-white/[0.08]",
      )}
    />
  );
}

/** The right panel in Arca T: the quest log first, T3's own controls folded under "Workspace". */
export function ArcaQuestPanelFrame(props: {
  readonly quest: ReactNode;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const open = useArcaUiStore((state) => state.workspaceOpen);
  const setOpen = useArcaUiStore((state) => state.setWorkspaceOpen);
  return (
    <>
      {props.quest}
      <div className="border-t border-border/65 px-2 pt-2 pb-1">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex h-8 w-full items-center gap-1.5 rounded-lg px-2.5 text-2xs font-medium text-muted-foreground hover:bg-black/[0.035] dark:hover:bg-white/[0.08]"
        >
          <ChevronRightIcon className={cn("size-3.5 transition-transform", open && "rotate-90")} />
          {gt("Project files and versions")}
        </button>
      </div>
      <div hidden={!open}>{props.children}</div>
    </>
  );
}
