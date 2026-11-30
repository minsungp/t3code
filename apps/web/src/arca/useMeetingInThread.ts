import { isListedThreadLineage, type ScopedThreadRef } from "@t3tools/contracts";
import { useRouter } from "@tanstack/react-router";
import { msg } from "gt-react";

import { m } from "../i18n/messages";

import { readComposerDraftPrompt, useComposerDraftStore } from "../composerDraftStore";
import { randomUUID } from "../lib/utils";
import { useQuietThreadShells } from "../state/entities";
import { buildThreadRouteParams } from "../threadRoutes";
import { toastManager } from "../components/ui/toast";
import { useArcaUiStore } from "./arcaStore";
import { meetingMarkdown, type ServerMeeting } from "./meetingPipeline";

// Arca T: "Use in thread". The finished note becomes a Markdown file attached to the thread's
// composer draft (T3's own attachment path), then the thread opens with it ready to send.

export function attachMeetingToThread(threadRef: ScopedThreadRef, meeting: ServerMeeting): boolean {
  const markdown = meetingMarkdown(meeting);
  const slug =
    meeting.title
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "meeting";
  const file = new File([markdown], `${slug}.md`, { type: "text/markdown" });
  const id = randomUUID();
  const accepted = useComposerDraftStore
    .getState()
    .addFiles(
      threadRef,
      [{ type: "file", id, name: file.name, mimeType: file.type, sizeBytes: file.size, file }],
      { appendReference: true },
    );
  return accepted.includes(id);
}

export function useRecentThreads(limit = 12) {
  const threads = useQuietThreadShells();
  return threads
    .filter(
      (thread) => !thread.archivedAt && !thread.deletedAt && isListedThreadLineage(thread.lineage),
    )
    .toSorted((a, b) =>
      (b.latestUserMessageAt ?? b.updatedAt).localeCompare(a.latestUserMessageAt ?? a.updatedAt),
    )
    .slice(0, limit);
}

/** The prompt an action item becomes in a thread: the item, then where it came from. */
export function actionItemPrompt(
  item: NonNullable<ServerMeeting["actionItems"]>[number],
  meeting: ServerMeeting,
): string {
  const meta = [item.counterpart, item.due].filter(Boolean).join(", ");
  // oxlint-disable-next-line t3code/no-untranslated-copy -- the agent reads this prompt
  return `${item.title}${meta ? ` (${meta})` : ""}\n\nFrom the meeting "${meeting.title}".`;
}

/** Puts `prompt` in the thread's composer (after anything already typed) and opens the thread. */
export function useSendToThread() {
  const router = useRouter();
  return (threadRef: ScopedThreadRef, prompt: string) => {
    const store = useComposerDraftStore.getState();
    const current = readComposerDraftPrompt(threadRef)?.trim() ?? "";
    store.setPrompt(threadRef, current ? `${current}\n\n${prompt}` : prompt);
    useArcaUiStore.getState().setTab("projects");
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(threadRef),
    });
  };
}

export function useUseMeetingInThread() {
  const router = useRouter();
  return (threadRef: ScopedThreadRef, meeting: ServerMeeting) => {
    if (!attachMeetingToThread(threadRef, meeting)) {
      toastManager.add({
        type: "error",
        title: m(msg("The thread's draft did not take the note")),
      });
      return;
    }
    useArcaUiStore.getState().setTab("projects");
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(threadRef),
    });
  };
}
