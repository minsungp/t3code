import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope, MIN_SCHEDULED_TASK_INTERVAL_MS } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import { useId, useState } from "react";

import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { Textarea } from "../components/ui/textarea";
import { toastManager } from "../components/ui/toast";
import { serverEnvironment } from "../state/server";
import { readEnvironmentScope } from "../state/session";
import { useAtomCommand } from "../state/use-atom-command";
import { loopPrompt } from "./questModel";

// Arca T: "Make this a loop". A T3 scheduled task bound to this thread (continue mode), on an
// interval, with an optional stop condition the agent checks each run. No new scheduler.

const UNITS = { minutes: 60_000, hours: 3_600_000 } as const;

export function ArcaLoopDialog({
  thread,
  onClose,
}: {
  thread: EnvironmentThreadShell;
  onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const id = useId();
  const upsert = useAtomCommand(serverEnvironment.upsertScheduledTask, { label: "arca make loop" });
  const [what, setWhat] = useState("");
  const [every, setEvery] = useState("30");
  const [unit, setUnit] = useState<keyof typeof UNITS>("minutes");
  const [stopWhen, setStopWhen] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const everyMs = Math.round(Number(every) * UNITS[unit]);
    if (!what.trim()) return setError(gt("Say what the loop should do."));
    if (!Number.isFinite(everyMs) || everyMs < MIN_SCHEDULED_TASK_INTERVAL_MS) {
      return setError(gt("Run it at most once a minute."));
    }
    if (!readEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope)) {
      return setError(gt("This connection can't schedule work."));
    }
    setSaving(true);
    const title = what.trim().split(/\r?\n/, 1)[0]!.slice(0, 80);
    const result = await upsert({
      environmentId: thread.environmentId,
      input: {
        title,
        prompt: loopPrompt({ what, stopWhen }),
        enabled: true,
        schedule: { type: "interval", everyMs },
        projectId: thread.projectId,
        threadId: thread.id,
        threadMode: "continue",
        workspaceStrategy: { type: "root" },
        modelSelection: thread.modelSelection,
        runtimeMode: thread.runtimeMode,
        interactionMode: thread.interactionMode,
        creationSource: "web",
      },
    });
    setSaving(false);
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        const failure = squashAtomCommandFailure(result);
        setError(thrownErrorMessage(failure, m) ?? String(failure));
      }
      return;
    }
    toastManager.add({ type: "success", title: gt("Loop started"), description: title });
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPopup className="sm:max-w-md">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{gt("Make this a loop")}</DialogTitle>
            <DialogDescription>
              {gt(
                "Runs in this thread on a schedule, with the thread's model. Stop it any time from the panel.",
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <fieldset disabled={saving} className="flex min-w-0 flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor={`${id}-what`}>{gt("What")}</Label>
                <Textarea
                  id={`${id}-what`}
                  value={what}
                  autoFocus
                  placeholder={gt("Check CI on my PR and fix anything that fails")}
                  onChange={(event) => setWhat(event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor={`${id}-every`}>{gt("How often")}</Label>
                <div className="flex gap-2">
                  <Input
                    id={`${id}-every`}
                    inputMode="numeric"
                    className="w-24"
                    value={every}
                    onChange={(event) => setEvery(event.target.value.replace(/[^\d.]/g, ""))}
                  />
                  <Select
                    value={unit}
                    onValueChange={(value) => value && setUnit(value as keyof typeof UNITS)}
                  >
                    <SelectTrigger className="flex-1">
                      <SelectValue>{unit === "minutes" ? gt("minutes") : gt("hours")}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      <SelectItem value="minutes">{gt("minutes")}</SelectItem>
                      <SelectItem value="hours">{gt("hours")}</SelectItem>
                    </SelectPopup>
                  </Select>
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor={`${id}-stop`}>{gt("Stop when (optional)")}</Label>
                <Input
                  id={`${id}-stop`}
                  value={stopWhen}
                  placeholder={gt("All checks pass")}
                  onChange={(event) => setStopWhen(event.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  {gt("The agent checks this each run and stops the loop itself.")}
                </p>
              </div>
              {error ? <p className="text-sm text-destructive">{error}</p> : null}
            </fieldset>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {gt("Cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {gt("Start loop")}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
