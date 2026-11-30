// @effect-diagnostics nodeBuiltinImport:off
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { make } from "./DesktopBackendRecoveryProcess.ts";

vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  fork: vi.fn(() => {
    throw new Error("no worker in tests");
  }),
}));

afterEach(() => vi.mocked(NodeChildProcess.fork).mockClear());

function recovery(withRecord: boolean) {
  const appDataDirectory = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "recovery-"));
  if (withRecord) {
    const directory = NodePath.join(appDataDirectory, "t3code-backend-recovery");
    NodeFS.mkdirSync(directory);
    NodeFS.writeFileSync(
      NodePath.join(directory, `${"a".repeat(64)}.00000000-0000-4000-8000-000000000000.json`),
      "{}",
    );
  }
  return make({
    appDataDirectory,
    stateDir: appDataDirectory,
    onRecovery: () => {},
    onError: () => {},
  });
}

it("skips the recovery helper when no backend was left behind", async () => {
  await recovery(false).recover(new AbortController().signal);
  expect(NodeChildProcess.fork).not.toHaveBeenCalled();
});

it("still runs the recovery helper when a backend record exists", async () => {
  await recovery(true).recover(new AbortController().signal);
  expect(NodeChildProcess.fork).toHaveBeenCalledTimes(1);
});
