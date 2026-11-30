import { useEffect, useSyncExternalStore } from "react";

import { readArcaBridge, type ArcaApiResult, type ArcaStatus } from "./arcaBridge";
import { useArcaLiveStore, useArcaUiStore } from "./arcaStore";

// Arca T: account status and small GET hooks over the desktop bridge. A module cache keeps the
// last answer per path so switching tabs or meetings renders instantly, then refreshes.
// Read through useSyncExternalStore: the React Compiler would cache a plain module read.

// What Home last showed is kept in localStorage too, so the next launch paints Home from it at
// once and revalidates. It is shown, never trusted: the first reader of a launch still asks, and
// an answer for another account replaces it before anything of the old one stays on screen.
const SNAPSHOT_KEY = "arca-t:home-snapshot:v1";
const SNAPSHOT_PATHS = new Set(["/api/arca/team", "/api/arca/now", "/api/arca/team/meetings"]);

function readSnapshot(): {
  status: ArcaStatus | null;
  paths: Record<string, ArcaApiResult>;
} | null {
  try {
    const raw = globalThis.localStorage?.getItem(SNAPSHOT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

const snapshot = readSnapshot();
const cache = new Map<string, ArcaApiResult>(Object.entries(snapshot?.paths ?? {}));
const listeners = new Set<() => void>();
let statusCache: ArcaStatus | null = snapshot?.status ?? null;
let statusFresh = false;

function writeSnapshot() {
  try {
    const paths: Record<string, ArcaApiResult> = {};
    for (const [path, result] of cache) {
      if (SNAPSHOT_PATHS.has(path) && result.status === 200) paths[path] = result;
    }
    globalThis.localStorage?.setItem(SNAPSHOT_KEY, JSON.stringify({ status: statusCache, paths }));
  } catch {}
}
/** Which account the cache belongs to. A sign-in, sign-out or account switch starts a new one. */
let generation = 0;
export const accountOf = (status: ArcaStatus | null) =>
  status?.linked ? (status.email ?? "linked") : "signed-out";

/** Signing in or out always starts a new account scope, even when Arca names no email. */
export function resetArcaAccountCache() {
  useArcaUiStore.getState().bumpAccountScope();
  useArcaLiveStore.getState().setComposerText("");
  generation += 1;
  cache.clear();
  writeSnapshot();
  emit();
}

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function refreshArcaStatus(): Promise<ArcaStatus | null> {
  const bridge = readArcaBridge();
  if (!bridge) return null;
  try {
    const next = await bridge.status();
    // The first answer after launch isn't a change (a snapshot isn't one); a different account later is.
    if (statusFresh && statusCache !== null && accountOf(next) !== accountOf(statusCache)) {
      useArcaUiStore.getState().bumpAccountScope();
      useArcaLiveStore.getState().setComposerText("");
    }
    if (accountOf(next) !== accountOf(statusCache)) {
      // Another account's tasks and notes must never show, even for a frame.
      generation += 1;
      cache.clear();
    }
    statusCache = next;
    statusFresh = true;
    writeSnapshot();
  } catch {
    // At launch the main process may not answer yet (Home is the first screen); try again.
    setTimeout(() => void refreshArcaStatus(), 1000);
    return statusCache;
  }
  emit();
  return statusCache;
}

export async function refreshArcaPath(path: string) {
  const bridge = readArcaBridge();
  if (!bridge) return;
  const started = generation;
  const result = await bridge.api("GET", path);
  // An answer that began before the account changed belongs to the old account.
  if (started !== generation) return;
  cache.set(path, result);
  if (SNAPSHOT_PATHS.has(path)) writeSnapshot();
  emit();
}

export function readCachedArcaPath<T>(path: string): ArcaApiResult<T> | null {
  return (cache.get(path) as ArcaApiResult<T> | undefined) ?? null;
}

export function useArcaStatus(): { status: ArcaStatus | null; loading: boolean } {
  const status = useSyncExternalStore(subscribe, () => statusCache);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the first reader asks the main process who this Mac belongs to
  useEffect(() => {
    if (!statusFresh) void refreshArcaStatus();
  }, []);
  return { status, loading: status === null && readArcaBridge() !== null };
}

/** GETs an Arca route when `path` is set; `null` keeps it idle. */
export function useArcaGet<T>(path: string | null): {
  result: ArcaApiResult<T> | null;
  refresh: () => Promise<void>;
} {
  const result = useSyncExternalStore(subscribe, () =>
    path === null ? null : readCachedArcaPath<T>(path),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches through IPC into the module cache
  useEffect(() => {
    if (path !== null) void refreshArcaPath(path);
  }, [path]);
  return {
    result,
    refresh: () => (path === null ? Promise.resolve() : refreshArcaPath(path)),
  };
}
