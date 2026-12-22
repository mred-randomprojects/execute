# Execute — index for agents

A task and habit tracker: an Electron desktop app (local-first, the full editor)
plus a web companion for the phone at `mred-randomprojects.github.io/execute/`
(view, check off, capture, habits). One React core, two shells. Pushing `main`
deploys the web viewer (`.github/workflows/deploy.yml`); `./install.sh --open`
rebuilds and reinstalls the desktop app.

What's easy to get wrong (shared origin, the everyday-views rule): `CLAUDE.md`.
User manual: `README.md`. Recent work: `tail -n 20 bitacora.md`.

| Subsystem | Where | Doc |
|---|---|---|
| Commands, the one write path | `src/core/commands.ts`, `src/core/commit.ts` | `docs/architecture.md` |
| Desktop store and views | `src/store/store.ts`, `src/App.tsx`, `src/views/` | `docs/architecture.md` |
| Sync v2 (desktop engine, per-item docs) | `src/sync/v2/engine.ts`, `src/sync/docs.ts`, `src/sync/merge.ts` | `docs/architecture.md` |
| Phone viewer: load, pending taps, offline paint | `src/sync/v2/viewer.ts`, `src/viewer/ViewerRoot.tsx` | `docs/architecture.md` (Sync) |
| Phone UI | `src/viewer/ReadOnlyApp.tsx` (sections, capture), `PhoneNav.tsx` (bottom bar: Today, Habits, Later, All), `PhoneHabits.tsx`, `TaskSheet.tsx`; rows are the shared `src/components/TaskRow.tsx` with `ed.touch` | — |
| Habits and KPIs | `src/store/habits.ts`, `src/views/HabitsView.tsx` | `docs/habits.md` |
| Scheduling, dates, recurrence | `src/store/dates.ts`, `when.ts`, `recurrence.ts` | `docs/scheduling.md` |
| Agent socket / task queue scripts | `electron/agent.cjs`, `scripts/agent*.mjs` | — |
| Themes | `src/theme.css` (default Carbon, dark; theme is per device, not synced). Sharp edges: `tailwind.config.ts` sets every radius to 0, `full` included | — |
| Desktop window: frameless with square corners (macOS allows them only without a frame, so no native full screen); the app draws close/minimize/zoom | `electron/main.cjs` (`createWindow`, `window:control`), `src/components/WindowButtons.tsx` | — |
| Project colours: the stored hex is a key; draw with `projectPaint`, never `project.color` | `src/types.ts` | — |
| Phone swipes | `TaskRow.tsx` (gesture, `ed.swipe`), `ReadOnlyApp.tsx` (Decide panel, undo); drop = `setWontDo` in `intents.ts` | — |

Phone UI without Firebase: `pnpm dev`, open `/phone-demo.html` (`src/viewer/PhoneDemo.tsx`, made-up data, real intents). Swipes use native touch listeners (`passive: false`): iOS Safari ignored the pointer-event version. The header pads `env(safe-area-inset-top)` because `viewport-fit=cover` draws the home-screen app under the status bar.

Commands: `npx tsc --noEmit -p .` · `npx vitest run --reporter=dot` · `pnpm dev`.
Phone edits are idempotent intents (`src/viewer/intents.ts`): the viewer re-applies
pending ones over every fresh view, so a non-idempotent edit would duplicate.
