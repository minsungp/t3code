import { RouterContextProvider } from "@tanstack/react-router";
import { createRoot, type Root } from "react-dom/client";

import { whenLocaleReady } from "../i18n/runtime";
import { I18nProvider } from "../i18n/I18nProvider";
import { AppAtomRegistryProvider } from "../rpc/atomRegistry";
import { SharedTooltipProvider } from "../components/ui/shared-tooltip";
import type { AppRouter } from "../router";
import { readArcaBridge } from "./arcaBridge";
import { useArcaUiStore, type ArcaRailTab } from "./arcaStore";
import { ArcaHome, ArcaInstantContext, markInstantHomeShown } from "./ArcaHome";
import { ArcaRail } from "./ArcaShell";

// Arca T: T3 renders nothing until its local server answers; Home needs none of it. So Home
// paints from the last snapshot in its own root above the page as soon as the code loads, and
// hands over (same text and caret) once T3's real Home is on screen underneath.

/** Set by the real shell. Until then (first run, Welcome) the instant Home would be a wrong guess. */
export const INSTANT_HOME_OK_KEY = "arca-t:instant-home:v1";
const SKIPPED_PATHS = /^\/(welcome|pair|connect|connect-agent|approve-agent|guest|settings)/;

let root: Root | null = null;
let host: HTMLElement | null = null;

function shouldShow(router: AppRouter): boolean {
  if (!readArcaBridge()) return false;
  try {
    if (globalThis.localStorage?.getItem(INSTANT_HOME_OK_KEY) !== "1") return false;
  } catch {
    return false;
  }
  return shouldShowAt(router);
}

function shouldShowAt(router: AppRouter): boolean {
  if (useArcaUiStore.getState().tab !== "home") return false;
  return !SKIPPED_PATHS.test(router.state.location.pathname);
}

export function startArcaInstantHome(router: AppRouter): void {
  if (!shouldShow(router)) return;
  void whenLocaleReady().then(() => {
    const appRoot = document.getElementById("root");
    if (!appRoot || !appRoot.querySelector("#boot-shell")) return;
    host = document.createElement("div");
    host.dataset.arcaInstantHome = "";
    host.className = "fixed inset-0 z-[2147483000] flex bg-background";
    document.body.append(host);
    markInstantHomeShown();
    root = createRoot(host);
    root.render(
      <I18nProvider>
        <AppAtomRegistryProvider>
          <RouterContextProvider router={router}>
            <SharedTooltipProvider>
              <ArcaInstantContext.Provider value>
                <div className="flex h-dvh min-h-0 w-full">
                  <ArcaRail tab="home" onTab={leaveHome} />
                  <div className="relative flex h-dvh min-w-0 flex-1 flex-col">
                    <ArcaHome />
                  </div>
                </div>
              </ArcaInstantContext.Provider>
            </SharedTooltipProvider>
          </RouterContextProvider>
        </AppAtomRegistryProvider>
      </I18nProvider>,
    );
    // Hand over once the real Home is on screen under this copy, or T3 settled somewhere else
    // (setup, a link). A last timer keeps a wrong guess from covering the app.
    let fallback: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      if (appRoot.querySelector("#boot-shell")) return;
      fallback ??= setTimeout(finish, 8000);
      const realHome = appRoot.querySelector("textarea[data-arca-composer]");
      if (realHome || !shouldShowAt(router)) finish();
    };
    const observer = new MutationObserver(check);
    const finish = () => {
      observer.disconnect();
      clearTimeout(fallback);
      requestAnimationFrame(dismissArcaInstantHome);
    };
    observer.observe(appRoot, { childList: true, subtree: true });
  });
}

function leaveHome(tab: ArcaRailTab) {
  useArcaUiStore.getState().setTab(tab);
  // Meeting and Projects are T3's tree; the boot shell shows until it is ready.
  dismissArcaInstantHome();
}

export function dismissArcaInstantHome(): void {
  if (!root || !host) return;
  const active = document.activeElement;
  const caret =
    active instanceof HTMLTextAreaElement && host.contains(active)
      ? { start: active.selectionStart, end: active.selectionEnd }
      : null;
  root.unmount();
  host.remove();
  root = null;
  host = null;
  if (!caret) return;
  const composer = document.querySelector<HTMLTextAreaElement>(
    "#root textarea[data-arca-composer]",
  );
  composer?.focus();
  composer?.setSelectionRange(caret.start, caret.end);
}
