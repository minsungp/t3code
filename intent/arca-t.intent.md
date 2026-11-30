# Arca T — intent

Arca (built on T3 Code) is for vibe coders who sit in many meetings. There are far more of them than developers, so the app should feel easy to approach: no pointless coding-ish surface by default, results (previews) up front, and one place that keeps a messy head from dropping things.

## Who and why

Minsung Park builds through agents between meetings. Today the meeting lives in the Arca app, the tasks live in his head and three lists, the code lives in T3, and the bridge is copy-paste. Arca removes the bridge: dump what's on your mind and get tasks, record a meeting and get a note whose action items are already tasks, and send any of them into a thread in one click.

## What we add, in priority order

1. Task management first. Home has one input for a brain dump, typed or spoken; Arca splits it into tasks with a project and a due date when stated; one tap confirms. Today / Later / Waiting on others. Nothing auto-deleted.
2. Meeting: record → transcript → note with decisions and action items; each action item is a task on Home that links back to its spot in the note, and can be sent to a thread as a prompt in one click.
3. Quest panel (right): the one whole-life goal on top, then this thread's goal, this project's open tasks, what's running, loops, workers. Same task store as Home.
4. Developer details, default off: tool logs, diffs, terminal output, git words and model ids fold into plain one-liners with "Show details". On, it is exactly upstream T3.
5. A left rail (Home, Meeting, Projects) and loops ("Make this a loop" on any thread, using T3's scheduler).

## Constraints

- One task store: Arca's own board (the same API the Arca apps and MCP tools use). No new store, no Arca server or database change.
- Hide, don't delete: upstream components stay untouched except for thin hook points listed in `ARCA-FORK-FEATURES.md`, so every upstream sync merges.
- Not slower than upstream T3 on thread switch, long scrolls, and startup.
- Plain words, English and Korean following the system language. App name "Arca", the orange mascot, T3's fonts.
