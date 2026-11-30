import { afterEach, expect, it, vi } from "vite-plus/test";

import type { ArcaStatus } from "./arcaBridge";

const SNAPSHOT_KEY = "arca-t:home-snapshot:v1";

function fakeStorage(initial: Record<string, string>) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    data,
  };
}

async function launchWith(snapshotStatus: ArcaStatus, liveStatus: ArcaStatus) {
  vi.resetModules();
  const storage = fakeStorage({
    [SNAPSHOT_KEY]: JSON.stringify({
      status: snapshotStatus,
      paths: { "/api/arca/team": { status: 200, data: { me: "a", tasks: [{ id: "a-task" }] } } },
    }),
  });
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("window", {
    arcaBridge: { status: async () => liveStatus, api: async () => ({ status: 200, data: {} }) },
  });
  const account = await import("./useArcaAccount");
  return { account, storage };
}

afterEach(() => vi.unstubAllGlobals());

it("paints the last snapshot before Arca answers", async () => {
  const a = { linked: true, hasDevice: true, email: "a@x" };
  const { account } = await launchWith(a, a);
  expect(account.readCachedArcaPath("/api/arca/team")?.status).toBe(200);
});

it("drops another account's snapshot as soon as Arca answers", async () => {
  const { account, storage } = await launchWith(
    { linked: true, hasDevice: true, email: "a@x" },
    { linked: true, hasDevice: true, email: "b@x" },
  );
  await account.refreshArcaStatus();
  expect(account.readCachedArcaPath("/api/arca/team")).toBeNull();
  expect(storage.data.get(SNAPSHOT_KEY)).not.toContain("a-task");
});

it("drops the snapshot after signing out", async () => {
  const { account, storage } = await launchWith(
    { linked: true, hasDevice: true, email: "a@x" },
    { linked: false, hasDevice: false },
  );
  await account.refreshArcaStatus();
  expect(account.readCachedArcaPath("/api/arca/team")).toBeNull();
  expect(storage.data.get(SNAPSHOT_KEY)).not.toContain("a-task");
});
