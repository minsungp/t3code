import { useGT, useMessages } from "gt-react";
import {
  ArrowRightIcon,
  CheckIcon,
  CircleIcon,
  ClockIcon,
  FileTextIcon,
  LogInIcon,
  MicIcon,
  RefreshCwIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useState } from "react";

import mascotUrl from "../assets/arca-mascot.png";
import { SettingsGroup } from "../components/settings/SettingsGroup";
import { Button } from "../components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../components/ui/menu";
import { Spinner } from "../components/ui/spinner";
import { Textarea } from "../components/ui/textarea";
import { toastManager } from "../components/ui/toast";
import { WorkspacePageContainer } from "../components/WorkspacePageContainer";
import { cn } from "../lib/utils";
import { useProjects } from "../state/entities";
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
  useArcaBoard,
  type BoardTask,
  type TaskDraft,
  type TaskGroup,
} from "./arcaTasks";
import { ArcaPageHeader, ArcaSection, EmptyNote } from "./arcaUi";
import { refreshArcaStatus } from "./useArcaAccount";

// Arca T: Home. Empty your head into one box, confirm what Arca made of it, and see what's
// next. Every task is a row on the Arca board; nothing is sample data and nothing is deleted.

export function ArcaMascot({ className }: { className?: string }) {
  return <img src={mascotUrl} alt="" aria-hidden className={cn("select-none", className)} draggable={false} />;
}

export function ArcaHome() {
  const gt = useGT();
  const bridge = readArcaBridge();
  const { linked, status, result } = useArcaBoard();
  const [today] = useState(() => localDay(new Date()));
  const [heading] = useState(() =>
    new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }),
  );

  if (!bridge) {
    return (
      <Page title={gt("Home")} subtitle={heading}>
        <Greeting title={gt("Open Arca on your Mac")}>
          {gt("Your tasks and meetings live in the Arca desktop app, which keeps your sign-in in the Mac's keychain.")}
        </Greeting>
      </Page>
    );
  }
  return (
    <Page
      title={gt("Home")}
      subtitle={heading}
      action={
        linked ? (
          <Button size="icon-sm" variant="ghost" aria-label={gt("Refresh")} onClick={() => void refreshBoard()}>
            <RefreshCwIcon />
          </Button>
        ) : null
      }
    >
      {status === null ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : !linked ? (
        <SignIn status={status.status} error={status.error ?? null} />
      ) : (
        <>
          <BrainDump />
          {result === null ? (
            <div className="flex justify-center py-8">
              <Spinner />
            </div>
          ) : result.status !== 200 ? (
            <EmptyNote title={gt("Tasks unavailable")}>
              {gt("{error} (HTTP {status})", {
                error: result.data.error ?? gt("Arca returned an error."),
                status: result.status,
              })}
            </EmptyNote>
          ) : (
            <TaskGroups board={result.data} today={today} />
          )}
          <p className="px-1 text-xs text-muted-foreground">
            {gt("Signed in as {email}", { email: status.email ?? "" })}
          </p>
        </>
      )}
    </Page>
  );
}

function Page(props: { title: string; subtitle: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ArcaPageHeader title={props.title} subtitle={props.subtitle} action={props.action} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <WorkspacePageContainer className="gap-7">{props.children}</WorkspacePageContainer>
      </div>
    </div>
  );
}

function Greeting(props: { title: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-4">
      <ArcaMascot className="size-16 shrink-0" />
      <div className="min-w-0">
        <h2 className="text-base font-semibold">{props.title}</h2>
        {props.children ? <p className="mt-0.5 text-sm text-muted-foreground">{props.children}</p> : null}
      </div>
    </div>
  );
}

function SignIn({ status, error }: { status: number | undefined; error: string | null }) {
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
    <SettingsGroup className="flex flex-col items-start gap-4 p-5">
      <Greeting title={gt("Connect your Arca account")}>
        {gt("Arca keeps your tasks and meeting notes. Sign in once and they show up here.")}
      </Greeting>
      {status !== undefined && status !== 401 && error ? <p className="text-xs text-destructive">{error}</p> : null}
      <div className="flex gap-2">
        <Button
          onClick={async () => {
            const result = await readArcaBridge()!.signIn();
            if (!result.ok) {
              toastManager.add({ type: "error", title: gt("Could not start sign-in"), description: result.error });
              return;
            }
            setWaiting(true);
          }}
        >
          <LogInIcon />
          {gt("Sign in with Google")}
        </Button>
        {waiting ? (
          <Button variant="outline" onClick={() => void refreshArcaStatus()}>
            {gt("I've signed in")}
          </Button>
        ) : null}
      </div>
    </SettingsGroup>
  );
}

function BrainDump() {
  const gt = useGT();
  const projects = useProjects();
  const projectNames = [...new Set(projects.map((project) => project.title))];
  const [text, setText] = useState("");
  const [sorting, setSorting] = useState(false);
  const [drafts, setDrafts] = useState<Array<TaskDraft & { key: string }> | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const recorder = useArcaLiveStore((state) => state.recorder);
  const dictationId = useArcaLiveStore((state) => state.dictationId);
  const dictating = recorder.recording && recorder.id === dictationId;
  const transcribing = dictationId !== null && !dictating;
  const meetingRecording = recorder.recording && !dictating;
  // Spoken words wait in the store until this box takes them, so a dictation the global
  // shortcut stops lands here too.
  const dictatedText = useArcaLiveStore((state) => state.dictatedText);
  const shownText = dictatedText ? (text.trim() ? `${text.trim()}\n${dictatedText}` : dictatedText) : text;
  const takeText = (next: string) => {
    if (dictatedText !== null) useArcaLiveStore.getState().setDictatedText(null);
    setText(next);
  };

  const sort = async () => {
    if (!shownText.trim() || sorting) return;
    takeText(shownText);
    setSorting(true);
    const result = await sortBrainDump(shownText, projectNames);
    setSorting(false);
    setDrafts(result.drafts.map((draft, index) => ({ ...draft, key: `${draft.title}:${index}` })));
    setNotice(result.error ?? null);
  };
  const confirm = async () => {
    if (!drafts?.length) return;
    setSaving(true);
    const created = await createTasks(drafts);
    setSaving(false);
    if (created < drafts.length) {
      toastManager.add({
        type: "error",
        title: gt("Arca saved {created} of {total} tasks", { created, total: drafts.length }),
      });
    }
    if (created > 0) {
      setDrafts(null);
      takeText("");
      setNotice(null);
    }
  };

  if (drafts) {
    return (
      <ArcaSection
        title={gt("Is this right?")}
        meta={gt("{count, plural, =1 {1 task} other {{count} tasks}}", { count: drafts.length })}
      >
        <SettingsGroup>
          {drafts.map((draft) => (
            <div key={draft.key} className="flex items-center gap-3 px-3.5 py-2.5 text-sm">
              <CircleIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">{draft.title}</span>
              {draft.project ? <Chip>{draft.project}</Chip> : null}
              {draft.waiting ? <Chip>{gt("Waiting")}</Chip> : null}
              {draft.due ? <Chip>{dueLabel(draft.due, localDay(new Date())) ?? draft.due}</Chip> : null}
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={gt("Remove")}
                onClick={() => setDrafts(drafts.filter((other) => other.key !== draft.key))}
              >
                <XIcon />
              </Button>
            </div>
          ))}
        </SettingsGroup>
        {notice ? <p className="px-1 text-xs text-muted-foreground">{notice}</p> : null}
        <div className="flex gap-2">
          <Button disabled={saving || drafts.length === 0} onClick={() => void confirm()}>
            {saving ? <Spinner className="size-4" /> : <CheckIcon />}
            {gt("{count, plural, =1 {Add 1 task} other {Add {count} tasks}}", { count: drafts.length })}
          </Button>
          <Button variant="ghost" disabled={saving} onClick={() => setDrafts(null)}>
            {gt("Edit note")}
          </Button>
        </div>
      </ArcaSection>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <Greeting title={gt("What's on your mind?")}>
        {gt("Write or say everything at once. Arca splits it into tasks, and you check them before they're saved.")}
      </Greeting>
      <div className="flex flex-col gap-2">
        <Textarea
          value={shownText}
          rows={3}
          placeholder={gt("e.g. send Joon the deck tomorrow, fix the login bug, waiting on Brian's reply")}
          disabled={sorting || transcribing}
          onChange={(event) => takeText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void sort();
            }
          }}
        />
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={dictating ? "destructive" : "ghost"}
            disabled={meetingRecording || transcribing}
            onClick={() => void (dictating ? stopDictation() : startDictation())}
          >
            {transcribing ? <Spinner className="size-4" /> : dictating ? <SquareIcon className="fill-current" /> : <MicIcon />}
            {transcribing ? gt("Writing it down") : dictating ? gt("Done talking") : gt("Say it")}
          </Button>
          <div className="flex-1" />
          <Button size="sm" disabled={!shownText.trim() || sorting || transcribing} onClick={() => void sort()}>
            {sorting ? <Spinner className="size-4" /> : <ArrowRightIcon />}
            {sorting ? gt("Sorting") : gt("Make tasks")}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{children}</span>;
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
          <Button size="sm" variant="ghost" className="self-start" onClick={() => setShowDone(!showDone)}>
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

function TaskRow({ task, group, today }: { task: BoardTask; group: TaskGroup | "done"; today: string }) {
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
      <span className={cn("min-w-0 flex-1", done && "text-muted-foreground line-through")}>{task.title}</span>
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
      {task.state === "doing" ? <span className="shrink-0 text-xs text-primary">{gt("In progress")}</span> : null}
      {due ? (
        <span className={cn("shrink-0 text-xs", task.due! < today && !done ? "text-destructive" : "text-muted-foreground")}>
          {due}
        </span>
      ) : null}
      {done ? null : (
        <Menu>
          <MenuTrigger
            render={
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={gt("Move")}
              />
            }
          >
            <ClockIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            {group !== "today" ? (
              <MenuItem onClick={() => void run(() => moveTask(task, "today", today))}>{gt("Do today")}</MenuItem>
            ) : null}
            {group !== "later" ? (
              <MenuItem onClick={() => void run(() => moveTask(task, "later", today))}>{gt("Later")}</MenuItem>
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
