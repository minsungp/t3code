import { useAtomValue } from "@effect/atom-react";
import { useLocation, useParams } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { FolderIcon, HouseIcon, MicIcon, SlidersHorizontalIcon, SquareIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

import { Button } from "../components/ui/button";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../components/ui/menu";
import { refreshArcaStatus, resetArcaAccountCache, useArcaStatus } from "./useArcaAccount";
import { isElectron } from "../env";
import {
  resolveShortcutCommand,
  threadJumpIndexFromCommand,
  threadTraversalDirectionFromCommand,
} from "../keybindings";
import { cn, isMacPlatform } from "../lib/utils";
import { primaryServerKeybindingsAtom } from "../state/server";
import { resolveThreadRouteRef } from "../threadRoutes";
import { formatAccelerator, readArcaBridge } from "./arcaBridge";
import { refreshRecordings, toggleRecording } from "./arcaRecorder";
import { useArcaLiveStore, useArcaUiStore, type ArcaRailTab } from "./arcaStore";
import { ArcaHome } from "./ArcaHome";
import { ArcaMeeting } from "./ArcaMeeting";
import { INSTANT_HOME_OK_KEY } from "./instantHome";

// Arca T: the left-most rail (Home, Meeting, Projects) and the pages it opens. T3 stays mounted
// under Home and Meeting, so its thread shortcuts keep working; a thread shortcut or any
// navigation returns to Projects, which is T3 exactly as it is.

const RAIL_WIDTH = 48;

export function ArcaShell({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const tab = useArcaUiStore((state) => state.tab);
  const setTab = useArcaUiStore((state) => state.setTab);
  const pathname = useLocation({ select: (location) => location.pathname });
  const params = useParams({ strict: false });
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const contentRef = useRef<HTMLDivElement>(null);
  const lastPathname = useRef(pathname);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the rail tab lives in a persisted store; any navigation (a thread opened from anywhere) brings Projects forward
  useEffect(() => {
    const threadRef = resolveThreadRouteRef(params);
    if (threadRef) useArcaUiStore.getState().setLastThread(threadRef);
    const previous = lastPathname.current;
    lastPathname.current = pathname;
    // The index route opens a draft by itself; only a navigation the user made leaves Home.
    const autoDraft = previous === "/" && pathname.startsWith("/draft/");
    if (pathname !== previous && !autoDraft) useArcaUiStore.getState().setTab("projects");
  }, [pathname, params]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener: a thread shortcut on Home or Meeting also brings Projects forward
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (useArcaUiStore.getState().tab === "projects") return;
      const command = resolveShortcutCommand(event, keybindings, { platform: navigator.platform });
      if (
        threadJumpIndexFromCommand(command ?? "") !== null ||
        threadTraversalDirectionFromCommand(command) !== null
      ) {
        useArcaUiStore.getState().setTab("projects");
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [enabled, keybindings]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to the desktop recorder and global shortcut, which live in Electron's main process
  useEffect(() => {
    const bridge = readArcaBridge();
    if (!bridge || !enabled) return;
    void bridge.recorderState().then((state) => useArcaLiveStore.getState().setRecorder(state));
    void refreshRecordings();
    const offState = bridge.onRecorderState((state) =>
      useArcaLiveStore.getState().setRecorder(state),
    );
    const offToggle = bridge.onToggleRecording(() => void toggleRecording());
    return () => {
      offState();
      offToggle();
    };
  }, [enabled]);

  // The macOS traffic lights sit over the rail, so T3's titlebar controls move left by its width.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors the preload's zoom-aware traffic-light inset, which is set on <html> outside React
  useEffect(() => {
    const element = contentRef.current;
    if (!enabled || !element || !isElectron || !isMacPlatform(navigator.platform)) return;
    const sync = () => {
      const inset = Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(
          "--desktop-window-controls-inset",
        ),
      );
      element.style.setProperty(
        "--desktop-window-controls-inset",
        `${Math.max(0, (Number.isFinite(inset) ? inset : 90) - RAIL_WIDTH)}px`,
      );
    };
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, [enabled]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records in localStorage that this window reached the app shell, so the next launch may paint Home before the server answers
  useEffect(() => {
    if (!enabled) return;
    try {
      localStorage.setItem(INSTANT_HOME_OK_KEY, "1");
    } catch {}
  }, [enabled]);

  if (!enabled) return <>{children}</>;
  return (
    <div className="flex h-dvh min-h-0 w-full" data-arca-shell="">
      <ArcaRail tab={tab} onTab={setTab} />
      {/* Layout containment makes this the containing block for T3's fixed sidebar and controls. */}
      <div ref={contentRef} className="relative h-dvh min-w-0 flex-1 [contain:layout]">
        {children}
        {tab !== "projects" ? (
          <div className="absolute inset-0 z-[60] flex min-h-0 flex-col bg-background">
            {tab === "home" ? <ArcaHome /> : <ArcaMeeting />}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function ArcaRail({ tab, onTab }: { tab: ArcaRailTab; onTab: (tab: ArcaRailTab) => void }) {
  const gt = useGT();
  const recorder = useArcaLiveStore((state) => state.recorder);
  const bridge = readArcaBridge();
  const mac = isMacPlatform(navigator.platform);
  const items: ReadonlyArray<{
    id: ArcaRailTab;
    label: string;
    icon: ReactNode;
    shortcut?: string;
  }> = [
    { id: "home", label: gt("Home"), icon: <HouseIcon /> },
    { id: "meeting", label: gt("Meeting"), icon: <MicIcon /> },
    { id: "projects", label: gt("Projects"), icon: <FolderIcon /> },
  ];
  const recordLabel = recorder.recording ? gt("Stop recording") : gt("Record a meeting");
  return (
    <nav
      aria-label={gt("Arca")}
      className={cn(
        "flex h-dvh w-12 shrink-0 flex-col items-center gap-1 border-r border-sidebar-border bg-sidebar pb-3 text-sidebar-foreground [-webkit-app-region:drag]",
        isElectron && mac ? "pt-14" : "pt-3",
      )}
    >
      {items.map((item) => (
        <SharedTooltipTrigger
          key={item.id}
          side="right"
          label={item.label}
          render={
            <button
              type="button"
              aria-label={item.label}
              aria-current={tab === item.id ? "page" : undefined}
              onClick={() => onTab(item.id)}
              className={cn(
                "relative flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors [-webkit-app-region:no-drag] hover:bg-black/[0.05] hover:text-foreground dark:hover:bg-white/[0.08] [&_svg]:size-[18px]",
                tab === item.id && "bg-black/[0.06] text-foreground dark:bg-white/[0.1]",
              )}
            >
              {item.icon}
              {item.id === "meeting" && recorder.recording ? (
                <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-primary" />
              ) : null}
            </button>
          }
        />
      ))}
      <div className="flex-1" />
      <RailSettings />
      {bridge ? (
        <SharedTooltipTrigger
          side="right"
          label={`${recordLabel} (${formatAccelerator(bridge.recordingShortcut, mac)})`}
          render={
            <button
              type="button"
              aria-label={recordLabel}
              disabled={recorder.recording && recorder.stopping}
              onClick={() => void toggleRecording()}
              className={cn(
                "flex size-9 items-center justify-center rounded-full transition-colors [-webkit-app-region:no-drag] disabled:opacity-60",
                recorder.recording
                  ? "bg-primary text-primary-foreground hover:bg-primary/90"
                  : "text-muted-foreground hover:bg-black/[0.05] hover:text-foreground dark:hover:bg-white/[0.08]",
              )}
            >
              {recorder.recording ? (
                <SquareIcon className="size-3.5 fill-current" />
              ) : (
                <span className="size-3 rounded-full border-2 border-current" />
              )}
            </button>
          }
        />
      ) : null}
    </nav>
  );
}

function RailSettings() {
  const gt = useGT();
  const developerDetails = useArcaUiStore((state) => state.developerDetails);
  const setDeveloperDetails = useArcaUiStore((state) => state.setDeveloperDetails);
  const { status } = useArcaStatus();
  const bridge = readArcaBridge();
  return (
    <Menu>
      <SharedTooltipTrigger
        side="right"
        label={gt("View options")}
        render={
          <MenuTrigger
            aria-label={gt("View options")}
            render={<Button size="icon" variant="ghost-muted" />}
          />
        }
      >
        <SlidersHorizontalIcon />
      </SharedTooltipTrigger>
      <MenuPopup side="right" align="end" className="min-w-60">
        <MenuCheckboxItem
          variant="switch"
          checked={developerDetails}
          onCheckedChange={setDeveloperDetails}
        >
          <span className="flex flex-col">
            <span>{gt("Developer details")}</span>
            <span className="text-xs text-muted-foreground">
              {gt("Show tool logs, code changes and versions")}
            </span>
          </span>
        </MenuCheckboxItem>
        {bridge && status?.linked ? (
          <>
            <MenuSeparator />
            <MenuGroupLabel>{status.email}</MenuGroupLabel>
            <MenuItem
              onClick={async () => {
                await bridge.signOut();
                resetArcaAccountCache();
                await refreshArcaStatus();
              }}
            >
              {gt("Sign out of Arca")}
            </MenuItem>
          </>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}
