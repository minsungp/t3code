import type { ReactNode } from "react";

import { SettingsGroup } from "../components/settings/SettingsGroup";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { isElectron } from "../env";

// Arca T: page chrome shared by Home and Meeting, built from T3's own page header and groups.

export function ArcaPageHeader(props: {
  title: string;
  subtitle?: string | undefined;
  action?: ReactNode;
}) {
  return (
    <WorkspacePageHeader electron={isElectron} className="border-b border-border/60">
      <div className="flex min-w-0 flex-1 items-baseline gap-2">
        <h1 className="truncate text-sm font-semibold">{props.title}</h1>
        {props.subtitle ? (
          <span className="truncate text-xs text-muted-foreground">{props.subtitle}</span>
        ) : null}
      </div>
      {props.action ? (
        <div className="flex shrink-0 items-center gap-1 [-webkit-app-region:no-drag]">
          {props.action}
        </div>
      ) : null}
    </WorkspacePageHeader>
  );
}

export function ArcaSection(props: {
  title: string;
  meta?: string | undefined;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2.5">
      <h2 className="flex items-baseline gap-2 px-1 text-sm font-semibold">
        {props.title}
        {props.meta ? (
          <span className="text-xs font-normal text-muted-foreground">{props.meta}</span>
        ) : null}
      </h2>
      {props.children}
    </section>
  );
}

export function EmptyNote(props: { title: string; children?: ReactNode }) {
  return (
    <SettingsGroup className="px-4 py-3.5">
      <p className="text-sm font-medium">{props.title}</p>
      {props.children ? (
        <p className="mt-0.5 text-sm text-muted-foreground">{props.children}</p>
      ) : null}
    </SettingsGroup>
  );
}
