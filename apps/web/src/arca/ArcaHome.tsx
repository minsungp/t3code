import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ThreadId } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import {
  ArrowUpIcon,
  CheckIcon,
  CircleIcon,
  ClockIcon,
  FileTextIcon,
  FolderIcon,
  LogInIcon,
  MicIcon,
  RefreshCwIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import mascotUrl from "../assets/arca-mascot.png";
import { SettingsGroup } from "../components/settings/SettingsGroup";
import { Button } from "../components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../components/ui/menu";
import { Spinner } from "../components/ui/spinner";
import { Textarea } from "../components/ui/textarea";
import { toastManager } from "../components/ui/toast";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { cn } from "../lib/utils";
import { useProjects, useQuietThreadShells } from "../state/entities";
import { readArcaBridge } from "./arcaBridge";
import { startDictation, stopDictation } from "./arcaRecorder";
import { useArcaLiveStore, useArcaUiStore } from "./arcaStore";
import {
  createTasks,
  dueLabel,
  groupTasks,
  localDay,
  moveTask,
  refreshBoard,
  setTaskState,
  sortBrainDump,
  uploadLocalTasks,
  useArcaBoard,
  type Board,
  type BoardTask,
  type TaskDraft,
  type TaskGroup,
} from "./arcaTasks";
import { ArcaPageHeader, ArcaSection } from "./arcaUi";
import type { ServerMeeting } from "./meetingPipeline";
import { refreshArcaStatus, resetArcaAccountCache, useArcaGet } from "./useArcaAccount";
import { useSendToThread } from "./useMeetingInThread";

// Arca T: Home is a conversation with Arca. Arca speaks first (today's tasks, the latest
// meeting note), you empty your head into one composer, and Arca answers with cards you
// confirm. Tasks live on Arca's board, or on this Mac until you sign in. Nothing is deleted.

/**
 * True while Home is the instant copy painted before the local server answers (see instantHome).
 * Actions that need the server wait for the real Home, which takes over a moment later.
 */
export const ArcaInstantContext = createContext(false);
/** False when this Home replaces the instant copy: the lines are already on screen. */
const ArcaEnterContext = createContext(true);
let instantShown = false;
export function markInstantHomeShown() {
  instantShown = true;
}

export function ArcaMascot({ className }: { className?: string }) {
  return (
    <img
      src={mascotUrl}
      alt=""
      aria-hidden
      className={cn("select-none", className)}
      draggable={false}
    />
  );
}

interface Turn {
  readonly id: string;
  readonly text: string;
  readonly drafts: Array<TaskDraft & { key: string }> | null;
  readonly notice: string | null;
  readonly saved: number | null;
}

export function ArcaHome() {
  const gt = useGT();
  const bridge = readArcaBridge();
  const { linked, status, result } = useArcaBoard();
  const [today] = useState(() => localDay(new Date()));
  const [heading] = useState(() =>
    new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }),
  );
  const [turns, setTurns] = useState<Turn[]>([]);
  const board = result?.status === 200 ? result.data : null;
  const instant = useContext(ArcaInstantContext);
  // The copy that takes over from the instant Home must not replay the entrance.
  const [enter] = useState(() => instant || !instantShown);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tasks made while signed out move up to Arca the first time the account is linked
  useEffect(() => {
    // The instant copy leaves this to the real Home, so tasks move up once.
    if (!linked || instant) return;
    void uploadLocalTasks().then((moved) => {
      if (moved > 0)
        toastManager.add({
          type: "success",
          title: gt("Moved {count} tasks into Arca", { count: moved }),
        });
    });
  }, [linked, instant, gt]);

  return (
    <ArcaEnterContext.Provider value={enter}>
      <div className="flex min-h-0 flex-1 flex-col">
        <ArcaPageHeader
          // oxlint-disable-next-line t3code/no-untranslated-copy -- the product name stays English
          title="Arca"
          subtitle={heading}
          action={
            !bridge ? null : linked ? (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={gt("Refresh")}
                onClick={() => void refreshBoard()}
              >
                <RefreshCwIcon />
              </Button>
            ) : status !== null ? (
              <SignInButton />
            ) : null
          }
        />
        <div className="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-both">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-5 pt-6 pb-8">
            {status === null && bridge ? (
              <div className="flex justify-center py-16">
                <Spinner />
              </div>
            ) : (
              <>
                <ArcaSays>
                  <Greeting board={board} today={today} linked={linked} />
                </ArcaSays>
                {linked && board ? <RecentNotes board={board} /> : null}
                {turns.map((turn) => (
                  <TurnView
                    key={turn.id}
                    turn={turn}
                    linked={linked}
                    onChange={(next) =>
                      setTurns((all) => all.map((t) => (t.id === turn.id ? next : t)))
                    }
                  />
                ))}
                {result && result.status !== 200 ? (
                  <ArcaSays>
                    {gt("I couldn't load your tasks: {error} (HTTP {status})", {
                      error:
                        (result.data as { error?: string }).error ?? gt("Arca returned an error."),
                      status: result.status,
                    })}
                  </ArcaSays>
                ) : board ? (
                  <TaskGroups board={board} today={today} />
                ) : null}
              </>
            )}
          </div>
        </div>
        <Composer
          onTurn={(turn) => setTurns((all) => [...all, turn])}
          onUpdate={(next) => setTurns((all) => all.map((t) => (t.id === next.id ? next : t)))}
        />
      </div>
    </ArcaEnterContext.Provider>
  );
}

/** One of Arca's lines: the character, then what it says, then any cards. */
function ArcaSays({ children, cards }: { children: ReactNode; cards?: ReactNode }) {
  const enter = useContext(ArcaEnterContext);
  return (
    <div className={cn("flex items-start gap-3", enter && "motion-safe:animate-step-in")}>
      <ArcaMascot className="mt-0.5 size-8 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <div className="text-sm leading-relaxed text-foreground">{children}</div>
        {cards}
      </div>
    </div>
  );
}

function YouSaid({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[80%] rounded-2xl rounded-br-md bg-muted px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap">
        {text}
      </p>
    </div>
  );
}

function Greeting({
  board,
  today,
  linked,
}: {
  board: Board | null;
  today: string;
  linked: boolean;
}) {
  const gt = useGT();
  const taskMeta = useArcaUiStore((state) => state.taskMeta);
  const [hour] = useState(() => new Date().getHours());
  const hello =
    hour < 12 ? gt("Good morning.") : hour < 18 ? gt("Good afternoon.") : gt("Good evening.");
  const now = useArcaGet<{
    title?: string;
    next?: ReadonlyArray<{ title: string; kind: string; due_at?: string | null }>;
  }>(linked ? "/api/arca/now" : null);
  const nextMeeting =
    now.result?.status === 200
      ? now.result.data.next?.find((item) => item.kind === "meeting" || item.kind === "event")
      : undefined;
  const groups = board ? groupTasks(board, taskMeta, today) : null;
  const todayCount = groups?.today.length ?? 0;
  const first = groups?.today[0]?.title;
  return (
    <>
      <p className="text-base font-semibold">{hello}</p>
      <p className="mt-1 text-muted-foreground">
        {todayCount === 0
          ? gt("Nothing is due today. Tell me what's on your mind and I'll sort it into tasks.")
          : gt(
              "{count, plural, =1 {You have 1 thing today: {first}.} other {You have {count} things today, starting with {first}.}}",
              {
                count: todayCount,
                first: first ?? "",
              },
            )}
        {nextMeeting ? ` ${gt("Next meeting: {title}.", { title: nextMeeting.title })}` : ""}
      </p>
      {!linked && readArcaBridge() ? (
        <p className="mt-1 text-xs text-muted-foreground">
          {gt(
            "Your tasks are saved on this Mac. Sign in to keep them in Arca and get meeting notes.",
          )}
        </p>
      ) : null}
    </>
  );
}

/** Meeting notes from the last day, the way Arca reports them. */
function RecentNotes({ board }: { board: Board }) {
  const gt = useGT();
  const openMeetingAt = useArcaUiStore((state) => state.openMeetingAt);
  const [since] = useState(() => new Date(Date.now() - 24 * 3600_000).toISOString());
  const { result } = useArcaGet<{ meetings?: ServerMeeting[] }>("/api/arca/team/meetings");
  const recent = (result?.data.meetings ?? [])
    .filter((meeting) => meeting.startedAt >= since)
    .slice(0, 3);
  return (
    <>
      {recent.map((meeting) => {
        const made = board.tasks.filter((task) => task.sourceRef === meeting.id).length;
        return (
          <ArcaSays
            key={meeting.id}
            cards={
              <button
                type="button"
                onClick={() => openMeetingAt(meeting.id, null)}
                className="flex items-center gap-3 rounded-xl border border-border/60 bg-card/40 px-3.5 py-3 text-left transition-colors hover:bg-black/[0.035] dark:hover:bg-white/[0.06]"
              >
                <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{meeting.title}</span>
                  {meeting.summary ? (
                    <span className="block truncate text-xs text-muted-foreground">
                      {meeting.summary}
                    </span>
                  ) : null}
                </span>
              </button>
            }
          >
            {made
              ? gt(
                  "{count, plural, =1 {I wrote up the meeting notes and added 1 task.} other {I wrote up the meeting notes and added {count} tasks.}}",
                  { count: made },
                )
              : gt("I wrote up the meeting notes.")}
          </ArcaSays>
        );
      })}
    </>
  );
}

function TurnView({
  turn,
  linked,
  onChange,
}: {
  turn: Turn;
  linked: boolean;
  onChange: (turn: Turn) => void;
}) {
  const gt = useGT();
  const [saving, setSaving] = useState(false);
  const drafts = turn.drafts;
  const confirm = async () => {
    if (!drafts?.length) return;
    setSaving(true);
    const created = await createTasks(drafts, linked);
    setSaving(false);
    if (created < drafts.length) {
      toastManager.add({
        type: "error",
        title: gt("Arca saved {created} of {total} tasks", { created, total: drafts.length }),
      });
    }
    onChange({ ...turn, saved: created });
  };
  return (
    <>
      <YouSaid text={turn.text} />
      {drafts === null ? (
        <ArcaSays>
          <span className="inline-flex items-center gap-2 text-muted-foreground">
            <Spinner className="size-3.5" />
            {gt("Sorting that out")}
          </span>
        </ArcaSays>
      ) : turn.saved !== null ? (
        <ArcaSays>
          {gt(
            "{count, plural, =0 {I couldn't save those.} =1 {Added 1 task.} other {Added {count} tasks.}}",
            { count: turn.saved },
          )}
        </ArcaSays>
      ) : (
        <ArcaSays
          cards={
            <>
              <SettingsGroup>
                {drafts.map((draft) => (
                  <div key={draft.key} className="flex items-center gap-3 px-3.5 py-2.5 text-sm">
                    <CircleIcon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">{draft.title}</span>
                    {draft.project ? <Chip>{draft.project}</Chip> : null}
                    {draft.waiting ? <Chip>{gt("Waiting")}</Chip> : null}
                    {draft.due ? (
                      <Chip>{dueLabel(draft.due, localDay(new Date())) ?? draft.due}</Chip>
                    ) : null}
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={gt("Remove")}
                      onClick={() =>
                        onChange({
                          ...turn,
                          drafts: drafts.filter((other) => other.key !== draft.key),
                        })
                      }
                    >
                      <XIcon />
                    </Button>
                  </div>
                ))}
              </SettingsGroup>
              {turn.notice ? <p className="text-xs text-muted-foreground">{turn.notice}</p> : null}
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={saving || drafts.length === 0}
                  onClick={() => void confirm()}
                >
                  {saving ? <Spinner className="size-4" /> : <CheckIcon />}
                  {gt("{count, plural, =1 {Add 1 task} other {Add {count} tasks}}", {
                    count: drafts.length,
                  })}
                </Button>
              </div>
            </>
          }
        >
          {drafts.length === 0
            ? gt("I didn't find anything to do in that.")
            : gt(
                "{count, plural, =1 {That's 1 task. Look right?} other {That's {count} tasks. Look right?}}",
                { count: drafts.length },
              )}
        </ArcaSays>
      )}
    </>
  );
}

function SignInButton() {
  const gt = useGT();
  const [waiting, setWaiting] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- sign-in finishes in the browser, which can't call back into the app; check every 2 s for 10 minutes
  useEffect(() => {
    if (!waiting) return;
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > 10 * 60_000) clearInterval(timer);
      else void refreshArcaStatus();
    }, 2000);
    return () => clearInterval(timer);
  }, [waiting]);
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={async () => {
        resetArcaAccountCache();
        const result = await readArcaBridge()!.signIn();
        if (!result.ok) {
          toastManager.add({
            type: "error",
            title: gt("Could not start sign-in"),
            description: result.error,
          });
          return;
        }
        setWaiting(true);
      }}
    >
      {waiting ? <Spinner className="size-4" /> : <LogInIcon />}
      {gt("Sign in")}
    </Button>
  );
}

/** "Do it in a project": the Arca thread on T3's own composer, started once and reused. */
function useAskArca() {
  const gt = useGT();
  const { defaultProjectRef, handleNewThread } = useHandleNewThread();
  const threads = useQuietThreadShells();
  const send = useSendToThread();
  return async (prompt: string) => {
    const saved = useArcaUiStore.getState().arcaThread;
    const live = saved
      ? threads.find(
          (t) =>
            t.environmentId === saved.environmentId && t.id === saved.threadId && !t.archivedAt,
        )
      : undefined;
    if (live) return send(scopeThreadRef(live.environmentId, live.id as ThreadId), prompt);
    if (!defaultProjectRef) {
      toastManager.add({
        type: "info",
        title: gt("Add a project first, then Arca can work on it."),
      });
      useArcaUiStore.getState().setTab("projects");
      return;
    }
    useArcaUiStore.getState().setTab("projects");
    const created = await handleNewThread(defaultProjectRef, { prompt });
    if (created)
      useArcaUiStore.getState().setArcaThread({
        environmentId: defaultProjectRef.environmentId,
        threadId: created.threadId,
      });
  };
}

function Composer({
  onTurn,
  onUpdate,
}: {
  onTurn: (turn: Turn) => void;
  onUpdate: (turn: Turn) => void;
}) {
  const gt = useGT();
  const projects = useProjects();
  const projectNames = [...new Set(projects.map((project) => project.title))];
  const instant = useContext(ArcaInstantContext);
  const text = useArcaLiveStore((state) => state.composerText);
  const setText = useArcaLiveStore((state) => state.setComposerText);
  const recorder = useArcaLiveStore((state) => state.recorder);
  const dictationId = useArcaLiveStore((state) => state.dictationId);
  const dictating = recorder.recording && recorder.id === dictationId;
  const transcribing = dictationId !== null && !dictating;
  const meetingRecording = recorder.recording && !dictating;
  // Spoken words wait in the store until this box takes them, so a dictation the global
  // shortcut stops lands here too.
  // Only words spoken under the account in use now; another account's stay put until it's back.
  const scope = useArcaUiStore((state) => state.accountScope);
  const pending = useArcaUiStore((state) => state.dictatedText);
  const dictatedText = pending && pending.owner === scope ? pending.text : null;
  const shownText = dictatedText
    ? text.trim()
      ? `${text.trim()}\n${dictatedText}`
      : dictatedText
    : text;
  const takeText = (next: string) => {
    if (dictatedText !== null) useArcaUiStore.getState().setDictatedText(null);
    setText(next);
  };
  const submit = async () => {
    const note = shownText.trim();
    if (!note || instant) return;
    takeText("");
    const id = `${Date.now()}`;
    const base: Turn = { id, text: note, drafts: null, notice: null, saved: null };
    onTurn(base);
    const result = await sortBrainDump(note, projectNames);
    onUpdate({
      ...base,
      drafts: result.drafts.map((draft, index) => ({ ...draft, key: `${id}:${index}` })),
      notice: result.error ?? null,
    });
  };
  return (
    <div className="shrink-0 border-t border-border/60 bg-background px-5 py-3">
      <div className="mx-auto flex w-full max-w-3xl items-end gap-3">
        <ArcaMascot
          className={cn(
            "mb-1 size-11 shrink-0 transition-transform duration-300",
            dictating && "motion-safe:scale-110",
          )}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <Textarea
            data-arca-composer=""
            value={shownText}
            rows={2}
            placeholder={gt("What should I take care of?")}
            disabled={transcribing}
            onChange={(event) => takeText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void submit();
              }
            }}
          />
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant={dictating ? "destructive" : "ghost"}
              disabled={meetingRecording || transcribing}
              onClick={() => void (dictating ? stopDictation() : startDictation())}
            >
              {transcribing ? (
                <Spinner className="size-4" />
              ) : dictating ? (
                <SquareIcon className="fill-current" />
              ) : (
                <MicIcon />
              )}
              {transcribing ? gt("Writing it down") : dictating ? gt("Done talking") : gt("Say it")}
            </Button>
            <div className="flex-1" />
            {/* Projects come from the local server: the instant copy shows the button, disabled. */}
            {instant ? (
              <Button size="sm" variant="ghost" disabled>
                <FolderIcon />
                {gt("Do it in a project")}
              </Button>
            ) : (
              <AskInProjectButton
                disabled={!shownText.trim() || transcribing}
                onAsk={() => {
                  const prompt = shownText.trim();
                  takeText("");
                  return prompt;
                }}
              />
            )}
            <Button
              size="icon-sm"
              aria-label={gt("Make tasks")}
              disabled={!shownText.trim() || transcribing || instant}
              onClick={() => void submit()}
            >
              <ArrowUpIcon />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
function AskInProjectButton({ disabled, onAsk }: { disabled: boolean; onAsk: () => string }) {
  const gt = useGT();
  const askArca = useAskArca();
  return (
    <Button size="sm" variant="ghost" disabled={disabled} onClick={() => void askArca(onAsk())}>
      <FolderIcon />
      {gt("Do it in a project")}
    </Button>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
      {children}
    </span>
  );
}

function TaskGroups({ board, today }: { board: Parameters<typeof groupTasks>[0]; today: string }) {
  const gt = useGT();
  const taskMeta = useArcaUiStore((state) => state.taskMeta);
  const groups = groupTasks(board, taskMeta, today);
  const [showDone, setShowDone] = useState(false);
  const sections: ReadonlyArray<{ id: TaskGroup; title: string; empty: string }> = [
    { id: "today", title: gt("Today"), empty: gt("Nothing due today.") },
    { id: "later", title: gt("Later"), empty: gt("Nothing saved for later.") },
    { id: "waiting", title: gt("Waiting on others"), empty: gt("Not waiting on anyone.") },
  ];
  return (
    <>
      {sections.map((section) => (
        <ArcaSection
          key={section.id}
          title={section.title}
          meta={groups[section.id].length ? String(groups[section.id].length) : undefined}
        >
          {groups[section.id].length === 0 ? (
            <p className="px-1 text-sm text-muted-foreground">{section.empty}</p>
          ) : (
            <SettingsGroup>
              {groups[section.id].map((task) => (
                <TaskRow key={task.id} task={task} group={section.id} today={today} />
              ))}
            </SettingsGroup>
          )}
        </ArcaSection>
      ))}
      {groups.done.length ? (
        <ArcaSection title={gt("Done")} meta={String(groups.done.length)}>
          <Button
            size="sm"
            variant="ghost"
            className="self-start"
            onClick={() => setShowDone(!showDone)}
          >
            {showDone ? gt("Hide") : gt("Show")}
          </Button>
          {showDone ? (
            <SettingsGroup>
              {groups.done.slice(0, 30).map((task) => (
                <TaskRow key={task.id} task={task} group="done" today={today} />
              ))}
            </SettingsGroup>
          ) : null}
        </ArcaSection>
      ) : null}
    </>
  );
}

function TaskRow({
  task,
  group,
  today,
}: {
  task: BoardTask;
  group: TaskGroup | "done";
  today: string;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const project = useArcaUiStore((state) => state.taskMeta[task.id]?.project);
  const openMeetingAt = useArcaUiStore((state) => state.openMeetingAt);
  const [busy, setBusy] = useState(false);
  const done = task.state === "done";
  const due = dueLabel(task.due, today, resolve);
  const run = async (work: () => Promise<{ status: number }>) => {
    setBusy(true);
    const response = await work();
    setBusy(false);
    if (response.status !== 200) {
      toastManager.add({
        type: "error",
        title: gt("Arca didn't save that"),
        description: gt("HTTP {status}", { status: response.status }),
      });
    }
  };
  return (
    <div className="group flex items-center gap-3 px-3 py-2.5 text-sm">
      <button
        type="button"
        aria-label={done ? gt("Mark not done") : gt("Mark done")}
        disabled={busy}
        onClick={() => void run(() => setTaskState(task.id, done ? "todo" : "done"))}
        className="flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground disabled:opacity-50"
      >
        {busy ? (
          <Spinner className="size-3.5" />
        ) : done ? (
          <CheckIcon className="size-4 text-success" />
        ) : (
          <>
            <CircleIcon className="size-4 group-hover:hidden" />
            <CheckIcon className="hidden size-4 group-hover:block" />
          </>
        )}
      </button>
      <span className={cn("min-w-0 flex-1", done && "text-muted-foreground line-through")}>
        {task.title}
      </span>
      {task.sourceKind === "meeting" && task.sourceRef ? (
        <Button
          size="xs"
          variant="ghost-muted"
          onClick={() => openMeetingAt(task.sourceRef!, task.sourceQuote)}
        >
          <FileTextIcon />
          {gt("From a meeting")}
        </Button>
      ) : null}
      {project ? <Chip>{project}</Chip> : null}
      {task.state === "doing" ? (
        <span className="shrink-0 text-xs text-primary">{gt("In progress")}</span>
      ) : null}
      {due ? (
        <span
          className={cn(
            "shrink-0 text-xs",
            task.due! < today && !done ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {due}
        </span>
      ) : null}
      {done ? null : (
        <Menu>
          <MenuTrigger render={<Button size="icon-xs" variant="ghost" aria-label={gt("Move")} />}>
            <ClockIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            {group !== "today" ? (
              <MenuItem onClick={() => void run(() => moveTask(task, "today", today))}>
                {gt("Do today")}
              </MenuItem>
            ) : null}
            {group !== "later" ? (
              <MenuItem onClick={() => void run(() => moveTask(task, "later", today))}>
                {gt("Later")}
              </MenuItem>
            ) : null}
            {group !== "waiting" ? (
              <MenuItem onClick={() => void run(() => moveTask(task, "waiting", today))}>
                {gt("Waiting on someone")}
              </MenuItem>
            ) : null}
          </MenuPopup>
        </Menu>
      )}
    </div>
  );
}
