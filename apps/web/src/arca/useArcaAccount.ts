import { useEffect, useState } from "react";

import { readArcaBridge, type ArcaApiResult, type ArcaStatus } from "./arcaBridge";

// Arca T: account status and small GET hooks over the desktop bridge. A module cache keeps the
// last answer per path so switching tabs or meetings renders instantly, then refreshes.

const cache = new Map<string, ArcaApiResult>();
const listeners = new Set<() => void>();
let statusCache: ArcaStatus | null = null;

function emit() {
  for (const listener of listeners) listener();
}

export async function refreshArcaStatus(): Promise<ArcaStatus | null> {
  const bridge = readArcaBridge();
  if (!bridge) return null;
  statusCache = await bridge.status();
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
  const [, setTick] = useState(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to the module cache that IPC results land in
  useEffect(() => {
    const listener = () => setTick((tick) => tick + 1);
    listeners.add(listener);
    if (statusCache === null) void refreshArcaStatus();
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return { status: statusCache, loading: statusCache === null && readArcaBridge() !== null };
}

/** GETs an Arca route when `path` is set; `null` keeps it idle. */
export function useArcaGet<T>(path: string | null): {
  result: ArcaApiResult<T> | null;
  refresh: () => Promise<void>;
} {
  const [, setTick] = useState(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches through IPC into the module cache and re-renders when it lands
  useEffect(() => {
    const listener = () => setTick((tick) => tick + 1);
    listeners.add(listener);
    if (path !== null) void refreshArcaPath(path);
    return () => {
      listeners.delete(listener);
    };
  }, [path]);
  return {
    result: path === null ? null : readCachedArcaPath<T>(path),
    refresh: () => (path === null ? Promise.resolve() : refreshArcaPath(path)),
  };
}
