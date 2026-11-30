import { toolGroupAction } from "@t3tools/client-runtime/work-log/presentation";
import { msg } from "gt-react";

import { m, type MessageResolver } from "../i18n/messages";
import type { WorkLogEntry } from "../session-logic";

// Arca T: one plain sentence for a group of agent steps, shown instead of T3's tool log while
// "Developer details" is off. Counts what happened; never names a command, path or tool.

const CHECK = /\b(test|tests|vitest|jest|pytest|lint|typecheck|tsc|check|build)\b/i;
const RUN_APP = /\b(dev|start|serve|preview|run)\b/i;

export function plainWorkSummary(
  entries: ReadonlyArray<WorkLogEntry>,
  resolve: MessageResolver = m,
): { text: string; failed: boolean } {
  const changed = new Set<string>();
  let edits = 0;
  let looked = 0;
  let searched = 0;
  let previewed = 0;
  let saved = 0;
  let shared = 0;
  let checks = 0;
  let ranApp = 0;
  let other = 0;
  let notes = 0;
  let failed = false;
  for (const entry of entries) {
    if (entry.tone === "error" || entry.toolLifecycleStatus === "failed") failed = true;
    if (entry.tone === "thinking") continue;
    if (entry.tone === "info" || entry.itemType === "system_notice" || entry.itemType === "error") {
      notes += 1;
      continue;
    }
    const action = toolGroupAction(entry);
    const command = entry.rawCommand ?? entry.command ?? "";
    if (action === "edit") {
      for (const file of entry.changedFiles ?? []) changed.add(file);
      edits += 1;
    } else if (action === "read" || action === "file-search" || action === "code-search")
      looked += 1;
    else if (action === "search") searched += 1;
    else if (action === "browser" || action === "device") previewed += 1;
    else if (action === "command" && /\bgit\s+commit\b/.test(command)) saved += 1;
    else if (action === "command" && /\bgit\s+push\b/.test(command)) shared += 1;
    else if (action === "command" && CHECK.test(command)) checks += 1;
    else if (action === "command" && RUN_APP.test(command)) ranApp += 1;
    else other += 1;
  }
  const files = changed.size || edits;
  const parts = [
    files
      ? resolve(
          msg("{count, plural, =1 {Changed a file} other {Changed {count} files}}", {
            count: files,
          }),
        )
      : null,
    saved ? resolve(msg("Saved a version")) : null,
    shared ? resolve(msg("Shared the version")) : null,
    checks ? resolve(msg("Checked the work")) : null,
    ranApp ? resolve(msg("Ran your app")) : null,
    previewed ? resolve(msg("Looked at the preview")) : null,
    searched ? resolve(msg("Searched the web")) : null,
    looked
      ? resolve(
          msg("{count, plural, =1 {Looked at a file} other {Looked through {count} files}}", {
            count: looked,
          }),
        )
      : null,
    other
      ? resolve(
          msg("{count, plural, =1 {Did one more step} other {Did {count} more steps}}", {
            count: other,
          }),
        )
      : null,
    notes
      ? resolve(
          msg("{count, plural, =1 {1 note needs a look} other {{count} notes need a look}}", {
            count: notes,
          }),
        )
      : null,
  ].filter((part): part is string => part !== null);
  return { text: parts.length ? parts.join(" · ") : resolve(msg("Worked on it")), failed };
}
