import { useGT, useMessages } from "gt-react";
import { ChevronRightIcon, CircleAlertIcon, LoaderIcon, ListChecksIcon } from "lucide-react";
import { use, type ReactNode } from "react";
import { create } from "zustand";

import { WorkLogBlock, WorkLogButton } from "../components/chat/WorkLog";
import type { MessagesTimelineRow } from "../components/chat/MessagesTimeline.logic";
import { TimelineRowCtx } from "../components/chat/timelineRowContext";
import { useArcaUiStore } from "./arcaStore";
import { plainWorkSummary } from "./devDetails";

// Arca T: with "Developer details" off, a group of agent steps is one plain line ("Changed 3
// files · Ran your app") with "Show details" for T3's own rows. The row list and keys never
// change, so the virtualized timeline keeps its scroll position.

type WorkRow = Extract<
  MessagesTimelineRow,
  { kind: "work" | "work-live" | "work-toggle" | "thinking" }
>;

/** Groups the reader opened this session; not persisted. */
const useRevealed = create<{ ids: ReadonlySet<string>; reveal: (id: string) => void }>()((set) => ({
  ids: new Set(),
  reveal: (id) => set((state) => ({ ids: new Set(state.ids).add(id) })),
}));

function groupKey(row: WorkRow): string {
  if (row.kind === "work-toggle" || row.kind === "work-live") return row.groupId;
  if (row.kind === "work" && row.isExpandedToolGroup) return row.id.replace(/:details$/, "");
  return row.id;
}

export function useDeveloperDetails(): boolean {
  return useArcaUiStore((state) => state.developerDetails);
}

export function ArcaPlainWork({
  row,
  continues,
  children,
}: {
  row: WorkRow;
  continues: boolean | undefined;
  children: ReactNode;
}) {
  const developer = useDeveloperDetails();
  const key = groupKey(row);
  const revealed = useRevealed((state) => state.ids.has(key));
  const reveal = useRevealed((state) => state.reveal);
  const onToggle = use(TimelineRowCtx).onToggleWorkGroup;
  const gt = useGT();
  const resolve = useMessages();
  // A group someone opened (T3's own expand, or Show details) shows T3's rows, header and details
  // alike, so an open group is never an empty space.
  const expanded =
    (row.kind === "work" && row.isExpandedToolGroup) ||
    ((row.kind === "work-toggle" || row.kind === "work-live" || row.kind === "thinking") &&
      row.expanded === true);
  if (developer || revealed || expanded || row.kind === "thinking") return children;
  const live = row.kind === "work-live";
  const { text, failed } = plainWorkSummary(row.groupedEntries, resolve);
  return (
    <WorkLogBlock continues={continues}>
      <WorkLogButton
        aria-label={gt("{summary}. Show details", { summary: text })}
        onClick={() => {
          // T3's own expand state opens it, so the toggle and its details stay in step.
          if (row.kind === "work-toggle" || row.kind === "work-live") onToggle(row.groupId, row.id);
          else reveal(key);
        }}
        icon={
          failed ? (
            <CircleAlertIcon className="size-4 text-destructive" />
          ) : live ? (
            <LoaderIcon className="size-4 animate-spin text-icon-muted motion-reduce:animate-none" />
          ) : (
            <ListChecksIcon className="size-4 text-icon-muted" />
          )
        }
        label={
          <span className="block truncate">
            {live ? gt("Working: {summary}", { summary: text }) : text}
          </span>
        }
        trailing={
          <span className="flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground opacity-0 transition-opacity group-hover/timeline-row:opacity-100 group-focus-visible/timeline-row:opacity-100">
            {gt("Show details")}
            <ChevronRightIcon className="size-3.5" />
          </span>
        }
      />
    </WorkLogBlock>
  );
}
