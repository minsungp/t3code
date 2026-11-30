import { useEffect, useSyncExternalStore } from "react";

import { readArcaBridge, type ArcaApiResult, type ArcaStatus } from "./arcaBridge";

// Arca T: account status and small GET hooks over the desktop bridge. A module cache keeps the
// last answer per path so switching tabs or meetings renders instantly, then refreshes.
// Read through useSyncExternalStore: the React Compiler would cache a plain module read.

const cache = new Map<string, ArcaApiResult>();
const listeners = new Set<() => void>();
let statusCache: ArcaStatus | null = null;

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
    statusCache = await bridge.status();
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
  cache.set(path, await bridge.api("GET", path));
  emit();
}

export function readCachedArcaPath<T>(path: string): ArcaApiResult<T> | null {
  return (cache.get(path) as ArcaApiResult<T> | undefined) ?? null;
}

export function useArcaStatus(): { status: ArcaStatus | null; loading: boolean } {
  const status = useSyncExternalStore(subscribe, () => statusCache);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the first reader asks the main process who this Mac belongs to
  useEffect(() => {
    if (statusCache === null) void refreshArcaStatus();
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
