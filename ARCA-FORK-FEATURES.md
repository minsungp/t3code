# Arca feature layer

What Arca adds on top of the rebranded T3 Code fork (`ARCA-FORK.md` covers the rebrand). Intent and spec: `intent/arca-t.intent.md`, `intent/arca-t.spec.md`.

All new code lives in `apps/web/src/arca/`, `apps/desktop/src/arca/` and `scripts/arca/`. Upstream files are touched only at the hook points below; each carries an `Arca T` comment. Keep this table exact so every upstream sync shows the same small diff.

## Upstream files touched

| File | Change |
| --- | --- |
| `apps/web/src/routes/__root.tsx` | Wraps `AppSidebarLayout` in `ArcaShell` (the Home / Meeting / Projects rail). |
| `apps/web/src/components/chat/ThreadDetailsPanel.tsx` | Puts `ArcaQuestLog` first and folds T3's blocks under `ArcaQuestPanelFrame`. |
| `apps/web/src/components/chat/MessagesTimeline.tsx` | Wraps the work-log branch of `TimelineRowContent` in `ArcaPlainWork` (Developer details off: one plain line per step group). Row ids, kinds and keys are unchanged. |
| `apps/web/src/components/chat/MessagesTimeline.logic.ts` | `work-toggle` rows also carry `groupedEntries` (and compare them), so a collapsed group can be summarised in plain words. |
| `apps/web/src/components/chat/ComposerControlsBar.tsx` | Renders the model picker only with Developer details on. |
| `apps/web/src/components/ChatView.tsx` | Renders the composer's branch / worktree strip only with Developer details on. |
| `apps/web/src/i18n/translations/*.json` | Arca's strings appended at the end (Korean in `ko.json`, English elsewhere) by `scripts/arca/i18n-append.py`; existing keys never move. |
| `apps/desktop/src/preload.ts` | Calls `exposeArcaBridge()` (`window.arcaBridge`). |
| `apps/desktop/src/ipc/DesktopIpcHandlers.ts` | Calls `installArcaDesktop()` (account, recorder, global shortcut). |
| `scripts/build-desktop-artifact.ts` | The About panel's build commit falls back to `ARCA_BUILD_COMMIT` when the build runs from a copy without `.git` (it said "unknown"). |
| `scripts/lib/arca-brand.ts` | The fork notice moves from the About panel's `credits` (large, left-aligned) to `copyright` (small, centered, grey). |

## Arca-only files

- `apps/web/src/arca/`: rail and pages (`ArcaShell`, `ArcaHome`, `ArcaMeeting`), the quest panel (`ArcaQuestLog`, `ArcaLoopDialog`), Developer details (`ArcaPlainWork`, `devDetails.ts`), the task store client (`arcaTasks.ts`), the meeting pipeline, stores, tests.
- `apps/desktop/src/arca/`: the Arca device token (safeStorage), the Arca API proxy (`arcaRoutes.ts`: exact method and path allowlist on the final URL, no redirects), the hidden capture window, recordings on disk, tests.
- `apps/web/src/assets/arca-mascot.png`: the orange character, background keyed out from `CORE/assets/arca-character-orange-1024.png`.
- `scripts/arca/`: `i18n-append.py` and the Korean source `ko.json`.

## Adding UI strings

Wrap them as T3 does (`gt()`, `<T>`, `msg()`), add the Korean to `scripts/arca/ko.json` keyed by the English text, then from the repo root: `python3 scripts/arca/i18n-append.py "node <abs path>/gt/bin/main.js"` and `vp fmt apps/web/src/i18n/translations`.

## Signed out

Everything works without an account: tasks live on this Mac (`localTasks`), meetings are transcribed through `/api/arca/transcribe` and the note is written through `/api/arca/chat` (both accept the device token alone), and the note's action items become local tasks linked back to the note. The first sign-in uploads local tasks to the Arca board.

## Data

Arca's server at `https://arca-the-zone-bio.vercel.app` (override with `ARCA_API_BASE` for a local Arca). Routes and auth are in the spec. Audio is uploaded only to `/api/arca/transcribe`, the route the Arca apps use; no paid API is called from the client.
