# Arca T — spec

Audience (Min, 2026-11-30): vibe coders who sit in many meetings, not developers. Default UI speaks plain words (project, version, task, preview) and hides developer machinery without deleting it. The core job is task management: empty a messy head, drop nothing.

## Data sources (all existing, verified against `minsungp/arca@706207d2`)

| Need            | Route                                                                                                    | Auth                                | Used by today                                                        |
| --------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------- |
| Device identity | `POST /api/arca/device` → `{deviceId, token}`                                                            | none                                | Arca iOS/Mac (`ArcaCloudAccount.mint`), Arca for Teams               |
| Link to account | browser `GET /api/arca/auth/google?flow=device&device=<token>` then `GET /api/arca/me`                   | `x-arca-device`                     | Arca Mac onboarding, Arca for Teams                                  |
| Tasks           | `GET /api/arca/team` → `tasks`, `me`; `POST /api/arca/team/tasks`; `PATCH /api/arca/team/tasks/:id`      | `x-arca-device` (linked)            | Arca for Teams board, meeting pipeline (auto-creates action items)   |
| Sorting a note  | `POST /api/arca/chat {system, messages}` → `{text}` (server picks the model, metered per device)          | `x-arca-device`                     | Arca apps' chat                                                      |
| Transcription   | `POST /api/arca/transcribe` multipart `file`, `audioSeconds` (≤4 MB)                                     | `x-arca-device`                     | Arca apps (`OpenAIDiarizedTranscriber` `.arcaCloud`), Arca for Teams |
| Meeting note    | `POST /api/arca/team/meetings {transcript, startedAt, durationSec}`; `GET /api/arca/team/meetings[/:id]` | `x-arca-device` (linked)            | Arca for Teams                                                       |
| Life goal       | `GET /api/arca/now` (title)                                                                              | `x-arca-device` (owner device only) | Arca widget                                                          |

Base URL `https://arca-the-zone-bio.vercel.app`. The MCP `arca_todos` / `arca_sessions` tools read the same server. There is one task store: the Arca board. Arca has no project or "waiting on others" field yet, so those two are kept on this Mac per task id (`arca-t:ui:v1` in localStorage) and nothing else is.

## Requirements

- R1 Rail: 48px column left of T3's sidebar: Home, Meeting, Projects, then view options and record. Projects (T3 as is) is the default. Home and Meeting cover T3 but keep it mounted, so Cmd+1…9 and thread traversal work from every tab and bring Projects forward.
- R2 Token: minted and stored by Electron's main process, `safeStorage`-encrypted at `userData/arca/device.bin` (no plain-text fallback). The renderer gets `window.arcaBridge` calls with an `/api/arca/` path allowlist, never the token.
- R3 Developer details (one switch in the rail's view options, default off, `arcaStore.developerDetails`). Off: each group of agent steps in the timeline is one plain line ("Changed 3 files · Saved a version · Checked the work") with Show details; the composer's branch/worktree strip and model picker are hidden; the right panel's T3 controls fold under "Project files and versions". On: exactly upstream T3. Implemented as wrappers at three render points (`TimelineRowContent` work rows, `ComposerControlsBar` model picker, `ChatView` context strip), never by forking components. Previews and the right panel's preview tabs are untouched.
- R4 Home (task-first): one box for a brain dump, typed or spoken (Scribe: the meeting recorder plus `/api/arca/transcribe`). Arca sorts it through `/api/arca/chat` into separate tasks with a project (only from this app's project names) and a due date only when stated. The user sees the list and confirms with one tap; on failure each line becomes a task and the user is told why. Groups: Today (due ≤ today or in progress), Later, Waiting on others (marked, or assigned to someone else by me), Done (collapsed). Tasks move between groups from a menu. Nothing is ever deleted; "done" is a state.
- R5 Meeting: record (button, rail, `⌥⇧⌘M`) → clips written to disk every 5 s → transcribed → Arca meeting note with decisions and action items. Arca's server turns each action item into a board task (`sourceKind: meeting`, `sourceRef`, `sourceQuote`), so it appears on Home with "From a meeting", which opens the note scrolled to that item. Each action item has "Send to thread" (one click to the last open thread, a menu for others), which puts the item into that thread's composer. "Use in thread" attaches the whole note as Markdown. Optional system audio through ScreenCaptureKit loopback in a hidden capture window.
- R6 Quest panel (right): Life (one whole-life goal, the Now card title or typed), this thread's Goal, Tasks (this project's open tasks from the same board), the agent's checklist, Running (active run, workers, background work, loops with next run and stop, watched PR checks), then T3's controls folded.
- R7 Loops: "Make this a loop" → T3's own `upsertScheduledTask` bound to the thread (`continue`, `root`), with an optional stop condition the agent checks each run and acts on by pausing its own task.
- R8 Plain words in Arca-owned UI, English and Korean (system language, `gt-react` catalogs; new keys appended by `scripts/arca/i18n-append.py` so upstream catalogs never reorder). Mascot: the orange character (`apps/web/src/assets/arca-mascot.png`, from `CORE/assets/arca-character-orange-1024.png`, background keyed out) in greetings and empty states. App name shown: "Arca". Fonts: T3's stack.
- R9 Not slower than upstream: no new work on thread switch (Arca state is read only by the rail, Home and Meeting, which stay unmounted under Projects), timeline rows keep their keys and kinds, Home/Meeting lists are virtualized or short.

## Deferred

- Calendar on Home (no device-token route on Arca).
- A server-side project / waiting field for tasks (would let the phone app see them; needs an Arca server change, out of scope).
- Speaker labels and a live transcript while recording.
- Mobile and hosted web: the rail renders, but Arca data and recording need the desktop bridge, so those pages say "Open Arca on your Mac".
