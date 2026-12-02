import { useAtomValue } from "@effect/atom-react";
import { StackActions, useNavigation } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { RelativeTime } from "../../components/RelativeTime";
import { LoadingScreen } from "../../components/LoadingScreen";
import { useNowMinuteMs } from "../../lib/clock";
import { useProjects } from "../../state/entities";
import { steadyNavigationThreadShellsAtom } from "../../state/threads";
import { useWorkspaceState } from "../../state/workspace";
import { openSettings } from "../settings/settings-navigation";
import {
  EMPTY_TODAY_SESSION,
  advanceTodaySession,
  buildTodayQueue,
  setTodayCardAside,
  todayScreenState,
  todaySourceState,
  type TodayCard,
  type TodayReason,
  type TodaySession,
} from "./todayQueue";

type GT = ReturnType<typeof useGT>;

const REASON_ICON: Readonly<Record<TodayReason, AppSymbolName>> = {
  approval: "exclamationmark.shield",
  input: "questionmark.bubble",
  request: "person.badge.clock",
  plan: "list.number",
  failed: "exclamationmark.triangle",
  limited: "chart.bar.xaxis",
  finished: "checkmark.circle",
};

function reasonChip(reason: TodayReason, gt: GT): string {
  switch (reason) {
    case "approval":
      return gt("Approval", { $context: "Today chip: an agent waits for an approval" });
    case "input":
      return gt("Question", { $context: "Today chip: an agent asked the user a question" });
    case "request":
      return gt("Guest", { $context: "Today chip: a guest message waits for the owner" });
    case "plan":
      return gt("Plan", { $context: "Today chip: a proposed plan waits for review" });
    case "failed":
      return gt("Failed", { $context: "Today chip: the agent's last run failed" });
    case "limited":
      return gt("Limit", { $context: "Today chip: the agent hit a usage limit" });
    case "finished":
      return gt("Done", { $context: "Today chip: the agent finished, not yet read" });
  }
}

function reasonLead(reason: TodayReason, gt: GT): string {
  switch (reason) {
    case "approval":
      return gt("Needs your approval");
    case "input":
      return gt("Asked you something");
    case "request":
      return gt("A guest is waiting");
    case "plan":
      return gt("Plan ready to review");
    case "failed":
      return gt("Stopped with an error");
    case "limited":
      return gt("Hit a usage limit");
    case "finished":
      return gt("Finished, not read yet");
  }
}

function reasonButton(reason: TodayReason, gt: GT): string {
  switch (reason) {
    case "approval":
      return gt("Open to approve");
    case "input":
      return gt("Open to answer");
    case "request":
      return gt("Open the message");
    case "plan":
      return gt("Open the plan");
    case "failed":
    case "limited":
      return gt("Open the thread");
    case "finished":
      return gt("Read the result");
  }
}

/**
 * Today on the phone: one waiting thing at a time, from the paired desktops' real threads.
 * The big button opens the thread, where the existing approval and answer cards act on an
 * explicit tap. Later moves to the next card for this visit only.
 */
export function TodayRouteScreen() {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const nowMs = useNowMinuteMs();
  const shells = useAtomValue(steadyNavigationThreadShellsAtom);
  const projects = useProjects();
  const { environments, state } = useWorkspaceState();
  const connected = useMemo(
    () =>
      new Set<string>(
        environments
          .filter((env) => env.isEnabled && env.connectionState === "connected")
          .map((env) => String(env.environmentId)),
      ),
    [environments],
  );
  const source = todaySourceState(state);
  const queue = useMemo(() => buildTodayQueue(shells, nowMs), [shells, nowMs]);

  // The visit's memory: seen, set aside, and confirmed handled while Today is open. Only a live
  // queue moves it; advanceTodaySession returns the same object when nothing changed.
  const [session, setSession] = useState<TodaySession>(EMPTY_TODAY_SESSION);
  if (source === "ready") {
    const next = advanceTodaySession(session, queue, connected);
    if (next !== session) setSession(next);
  }
  const screen = todayScreenState({ source, queue, session });

  const openCard = (card: TodayCard) =>
    navigation.dispatch(
      StackActions.push("Thread", { environmentId: card.environmentId, threadId: card.threadId }),
    );
  const close = () => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.dispatch(StackActions.replace("Home"));
  };
  const projectTitle = (card: TodayCard) =>
    projects.find(
      (project) =>
        String(project.environmentId) === card.environmentId &&
        String(project.id) === card.projectId,
    )?.title ?? null;

  return (
    <View className="flex-1 bg-screen" testID="today-screen">
      <View
        className="flex-row items-center justify-between px-6"
        style={{ paddingTop: insets.top + 12 }}
      >
        <Text textRole="headline" className="font-t3-bold text-foreground">
          {gt("Today", { $context: "screen title: what waits on the user now" })}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt("Close")}
          hitSlop={12}
          onPress={close}
          className="h-11 w-11 items-center justify-center"
        >
          <SymbolView name="xmark.circle.fill" size={26} tintColorClassName="accent-icon-muted" />
        </Pressable>
      </View>
      {screen.kind === "loading" ? (
        <LoadingScreen message={gt("Checking what needs you…")} embedded />
      ) : screen.kind === "no-connections" ? (
        <TodayMessage
          icon="server.rack"
          title={gt("Pair a desktop first")}
          detail={gt("Today shows what your Arca desktop is waiting on. Nothing is paired yet.")}
          action={gt("Add a connection")}
          onAction={() => openSettings(navigation as never, "SettingsEnvironmentNew")}
          bottom={insets.bottom}
        />
      ) : screen.kind === "all-done" ? (
        <TodayMessage
          icon="checkmark.circle.fill"
          title={gt("Nothing is waiting on you")}
          detail={
            screen.doneCount > 0
              ? gt("{count} handled since you opened Today.", { count: screen.doneCount })
              : gt("Your agents are working or idle. New requests show up here.")
          }
          action={gt("Back to chats")}
          onAction={close}
          bottom={insets.bottom}
        />
      ) : screen.card === null ? (
        <TodayMessage
          icon="wifi.slash"
          title={gt("Desktop offline")}
          detail={gt("Today can't tell what is waiting until your desktop reconnects.")}
          action={gt("Manage connections")}
          onAction={() => openSettings(navigation as never, "SettingsEnvironments")}
          bottom={insets.bottom}
        />
      ) : (
        <TodayCardView
          card={screen.card}
          project={projectTitle(screen.card)}
          remaining={screen.remaining}
          offline={screen.kind === "offline"}
          doneCount={session.done.length}
          bottom={insets.bottom}
          onOpen={openCard}
          onLater={(card) => setSession((current) => setTodayCardAside(current, card.key))}
        />
      )}
    </View>
  );
}

function TodayCardView(props: {
  readonly card: TodayCard;
  readonly project: string | null;
  readonly remaining: number;
  readonly offline: boolean;
  readonly doneCount: number;
  readonly bottom: number;
  readonly onOpen: (card: TodayCard) => void;
  readonly onLater: (card: TodayCard) => void;
}) {
  const gt = useGT();
  const { card } = props;
  return (
    <View className="flex-1 px-6" style={{ paddingBottom: Math.max(props.bottom, 16) + 8 }}>
      <Text textRole="footnote" className="mt-2 text-foreground-muted" testID="today-count">
        {props.doneCount > 0
          ? gt("{waiting} waiting · {done} handled", {
              waiting: props.remaining,
              done: props.doneCount,
            })
          : gt("{waiting} waiting", { waiting: props.remaining })}
      </Text>
      <ScrollView className="flex-1" contentContainerClassName="flex-grow justify-center py-6">
        <View className="items-start">
          <View
            className="flex-row items-center gap-1.5 rounded-full bg-foreground px-3.5 py-2"
            testID="today-chip"
          >
            <SymbolView
              name={REASON_ICON[card.reason]}
              size={15}
              tintColorClassName="accent-screen"
            />
            <Text textRole="footnote" className="font-t3-bold text-screen">
              {reasonChip(card.reason, gt)}
            </Text>
          </View>
          <Text
            textRole="display"
            className="mt-6 font-t3-bold leading-tight text-foreground"
            numberOfLines={3}
          >
            {card.title}
          </Text>
          <Text
            textRole="largeTitle"
            className="mt-1 font-t3-bold leading-tight text-foreground-muted"
          >
            {reasonLead(card.reason, gt)}
          </Text>
          <View className="mt-6 gap-1">
            {props.project ? (
              <Text textRole="body" className="text-foreground-muted" numberOfLines={1}>
                {props.project}
              </Text>
            ) : null}
            <Text textRole="footnote" className="text-foreground-muted">
              <RelativeTime timestamp={card.since} />
            </Text>
          </View>
        </View>
      </ScrollView>
      {props.offline ? (
        <View className="mb-3 flex-row items-center gap-2" testID="today-offline">
          <SymbolView name="wifi.slash" size={14} tintColorClassName="accent-icon-muted" />
          <Text textRole="footnote" className="text-foreground-muted">
            {gt("Desktop offline. This may be out of date.")}
          </Text>
        </View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        onPress={() => props.onOpen(card)}
        testID="today-primary"
        className="h-14 items-center justify-center rounded-full bg-foreground active:opacity-80"
      >
        <Text textRole="body" className="font-t3-bold text-screen">
          {reasonButton(card.reason, gt)}
        </Text>
      </Pressable>
      {props.remaining > 1 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => props.onLater(card)}
          testID="today-later"
          className="mt-1 h-11 items-center justify-center"
        >
          <Text textRole="body" className="text-foreground-muted">
            {gt("Later", { $context: "Today: set this card aside and show the next" })}
          </Text>
        </Pressable>
      ) : (
        <View className="mt-1 h-11" />
      )}
    </View>
  );
}

function TodayMessage(props: {
  readonly icon: AppSymbolName;
  readonly title: string;
  readonly detail: string;
  readonly action: string;
  readonly onAction: () => void;
  readonly bottom: number;
}) {
  return (
    <View className="flex-1 px-6" style={{ paddingBottom: Math.max(props.bottom, 16) + 8 }}>
      <View className="flex-1 items-start justify-center">
        <SymbolView name={props.icon} size={44} tintColorClassName="accent-icon-muted" />
        <Text textRole="display" className="mt-6 font-t3-bold leading-tight text-foreground">
          {props.title}
        </Text>
        <Text textRole="body" className="mt-3 leading-normal text-foreground-muted">
          {props.detail}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={props.onAction}
        className="h-14 items-center justify-center rounded-full bg-foreground active:opacity-80"
      >
        <Text textRole="body" className="font-t3-bold text-screen">
          {props.action}
        </Text>
      </Pressable>
      <View className="mt-1 h-11" />
    </View>
  );
}
