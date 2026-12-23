# Habits

A habit is not a task. You finish a task once. A habit never finishes: you
keep it, one day at a time, and only the pattern counts. That is why habits
have their own array (`AppState.habits`), their own view (key `2`) and their
own keys. None of it reaches `tasks`, so a habit can't trip the Reckoning,
change the day's counts or turn up as a leftover. A missed habit tells you
something. It is not a debt the app makes you settle.

This doc covers what the first version does, the lessons from other habit
trackers behind each choice, and the ideas still to build, roughly in order.

## What shipped (v1, schema v19)

- **Habit** = name · optional **cue** ("after my morning coffee") ·
  **target in days a week** (1–7; 7 = daily) · a map of marked days
  (`done` / `skip`) · `archivedAt`.
- **Habits view** (`2`). One row per habit: a check box for today, a
  two-week strip (one week on a narrow window), this week's `done/target`,
  **strength** and **streak**. Under the name: the cue, the cadence and a
  single line of coaching about today.
- **Keys:** `↑/↓` move · `←/→` move the day cursor back through the last two
  weeks · `space` (or `⌘↵`) cycles that day the way a click does (done →
  not today → rest day → unlogged), so space twice is "didn't do it" · `x`
  marks not today and `r` a rest day (again clears it) · `↵` renames, then `tab`
  moves on to the cue · `n` adds a habit · `⌫` archives (on an archived habit
  it deletes, after a confirm). `⌘k` has the rest: not today, rest day, target
  (every day … once a week), cue, archive or restore, delete. Clicking a day
  cycles it: unlogged → done → not today (×) → rest day (–) → unlogged. The ×
  is drawn plainly so that, looking back, a day you answered "no" doesn't read
  like one you forgot to log (an empty box).
- **Typing the cadence:** "Run 3x", "Lift 2x/wk", "Stretch daily" set the
  target when you name the habit.
- The sidebar badge counts habits still worth doing today: daily habits not
  yet marked, and weekly ones whose target isn't met yet.
- Every change is undoable and goes into the history (`⌘y`). Habits sync as
  `users/{uid}/habits/{id}` with two clocks (v20): the habit's own fields go
  newest `updatedAt` wins, and each day's check-in goes newest
  `checkedAt[day]` wins, clears included. Deletes leave tombstones like
  everything else, and a check-in made after a delete brings the habit back.
- Engine: `src/store/habits.ts`, pure and tested. It is the place to change
  how anything is scored.

## Not forgetting to log (v1.1)

> **Update, 2026-10-23:** Shutdown, the morning band and the shutdown
> notification described below were removed with the rest of the rituals. What
> remains: the sidebar badge and the menu bar's habit line, the chips over
> Today, ⌘k → "Check in" and "Log habits: today / yesterday", and the phone.

Forgetting to log is a different failure from not doing the habit, so an
unmarked day is now kept apart from an answered one. A third mark,
**`missed`** ("not today"), scores exactly like an unmarked day but records
that the question was asked. Everything below asks about the same thing,
`pendingOn(habit, date)`: active, unmarked, and either daily or with that
week's target not yet met.

- **Shutdown ends with the habits.** Once the tasks are settled, the ritual
  says "One more thing" and walks today's habits: `y` did it, `r` rest day,
  `x` not today, with the cursor moving on by itself. The keys only apply
  after the tasks are settled, so one keystroke can't land on both.
- **The morning band.** If yesterday has unlogged habits (no shutdown that
  night), Today shows "Yesterday's habits? 2 not logged: …". Clicking it
  opens a small panel with the same keys. `×` dismisses it until the next
  day (stored per device in `localStorage`, key
  `execute.habitPromptDismissed`). It never blocks anything.
- **The shutdown notification counts habits too.** At your shutdown time
  it adds "· 2 habits to log" and opens Shutdown. It's still one
  notification. The tray menu shows the line as well, but the menu-bar number
  stays tasks only. The in-app "Shutdown time" banner also appears for
  habits.
- **Habits on Today.** A strip of chips under the period tabs. Click one to
  check in.
- **`⌘k` from anywhere:** "Check in: Meditate (today)" (it learns your
  daily habits through frecency), plus "Log habits: today…" and "Log habits:
  yesterday…".

## Lessons from other habit trackers, and what each one changed here

**1. All-or-nothing streaks backfire.** A counter that drops to zero after one
miss invites the "what-the-hell effect": the streak is gone, so why bother
today. Lally et al. (2010), the study behind "66 days to form a habit", found
that missing a single day did not measurably slow habit formation. Atomic
Habits sums it up as *never miss twice*.
→ **Strength** is an exponential moving average, after Loop Habit Tracker: a
miss costs a few points, a month of misses costs most of them. The **streak**
for a daily habit survives one missed day and only breaks on the second in a
row. (The row used to say "Missed yesterday — don't miss twice"; removed 2026-12-22:
nobody is looking at the row at the moment that could help.)

**2. Daily targets break on normal life.** "Every day" fails on the first
trip. Loop, Streaks and Strides all support "N times per period".
→ The target is **days per week**, judged per ISO week. A weekly habit's
streak counts **weeks that met the target**. The week's target shrinks for
the days before a habit existed: a 5×/week habit created on a Saturday asks
for 2.

**3. Rest needs to be legitimate.** Duolingo's streak freeze and the "skip"
state in Way of Life point the same way: an approved way to miss keeps people
tracking, and with no such way they tend to quit.
→ A **rest day** (`skip`) leaves strength where it is, never breaks a streak,
and shrinks that week's target in proportion.

**4. Logging friction kills trackers before missed habits do.** A common way a
tracker dies: logging becomes a chore, or a few days go unlogged, while the
habit itself is still going.
→ One key checks in. The day cursor makes **backfill** cheap: forgetting to
log isn't the same as not doing it, and a tracker that can't tell the two
apart ends up recording fiction. *Next:* check-ins from the phone, and from the
shutdown ritual (see the roadmap).

**5. Starting with too many habits kills them all.** Streaks caps the list on
purpose. Fabulous starts everyone on one habit (drink water) and adds more
over weeks.
→ When there are no habits, the view says "Start with one" and "small enough
to do on your worst day — two minutes is plenty" (the two-minute rule). With
more than five active habits, the header warns, but nothing blocks you.

**6. A cue beats motivation.** Implementation intentions ("when X, I will Y")
have one of the larger effects in behaviour-change research (Gollwitzer &
Sheeran, 2006). Habit stacking ("after I pour my coffee…") is the same idea.
→ Every habit has a **cue** field, shown under the name and reached with
`tab` right after naming it.

**7. Punishment and points wear off.** Habitica's lost HP and Fabulous's
nagging help some people, but for many the novelty fades and only the guilt
is left. Guilt piles up the same way in Todoist when a recurring task sits
overdue for weeks.
→ No points, no HP, no shaming notifications. The coaching line only talks
about what you can still do ("2 more this week", "every one still counts")
and never scolds about the past. Habits never reckon.

**8. Pausing must not erase history.** Users delete habits to get rid of
guilt, and the record goes with them.
→ **Archive** keeps the whole history and hides the habit from the active
list and the badge. Delete takes two steps and can still be undone with ⌘z.

## On the phone (v1.2, schema v20)

The web companion loads the `habits` collection. Habits is its
own section in the bottom bar (since 2026-12-22; before, a folded line on
Today), with a count of what's still unanswered on its tab. It shows the day's
habits as a vertical checklist (a row each, ✎ at the right); answered ones stay
in place so a wrong tap can be taken back, and weekly habits that already met
their target sit below, still markable. Yesterday's
unlogged habits fold into one line, "Yesterday: N habits not logged", with
**Didn't track** (marks them all "not today" in one write; that scores exactly
like unlogged, so it only clears the question) and **Review** (the per-habit
✓ Did it / ×). Before December 2026 that card listed every habit, which after
days away meant a tap per habit before the first task. Each tap is an
idempotent intent (`viewer/intents.ts` `setHabitMark`), stamped on that day
alone and written as a guarded patch. So the phone and the desktop can mark
the same habit at once: different days both survive, and on the same day the
newer answer wins.

## KPIs: a number instead of a yes/no (v21)

Some things are worth tracking but can't be kept: how many dizzy spells today
(0 / 1 / 2 / 3+), how bad the worst one was (0–10), a monthly questionnaire
score (DHI, 0–100). A **KPI** is a habit with a `measure` (`min`, `max`,
`openTop` for "3+", and `every`: day, week or month) and a per-day `values` map.

- **Same array, same clocks.** A KPI's values share `checkedAt` with the
  marks, so the per-day merge, tombstones, undo and history all work unchanged.
  `measure` is an own field under `updatedAt`. Schema v21, so an older client
  stops at "outdated" instead of dropping values it can't read.
- **Measured, not kept.** No strength, streak or target. An unlogged day is
  missing data, not a zero, so averages count only logged days.
- **Asked like a habit.** `pendingOn` asks a daily KPI until that day has a
  value, and a weekly or monthly one until any day in that ISO week or calendar
  month does. So it shows up in Shutdown, the morning band, the log panel, the
  sidebar badge and the evening nudge. In those lists the KPI's field takes the
  keyboard as soon as the cursor lands on it: type, `↵`, and the cursor moves on.
- **Typing the range:** the name carries it, in either order: "Dizzy spells
  0-3+", "DHI 0-100 monthly", "Weight weekly 50 to 120". A value above an open
  top is stored as the top ("5" on 0–3+ is 3+).
- **Reading it from outside:** each KPI is `users/{uid}/habits/{id}` in
  Firestore, with `measure` and `values: { "YYYY-MM-DD": n }`.

Not yet: logging KPIs on the phone, a chart per KPI, and a KPI tied to another
one (log 0 spells, and "worst" fills itself with 0).

## A note on a day (v25)

The mark says whether; a note says what. Any habit or KPI can carry one line
per day ("Steamed broccoli!", "only 10 minutes, but did it") in a `notes` map,
and reading them back over time is the point.

- **Part of the day's entry.** The note shares `checkedAt[day]` with the mark
  and the value, and the merge carries all three together from whichever side
  stamped the day last. Undo rebases it by the day, like a mark. Schema v25,
  so an older client stops at "outdated" instead of dropping notes.
- **Never asked for.** The check-in costs one key, and a note shouldn't change
  that. In the Habits view `c` writes the note on the picked day (`↵` saves,
  emptying it clears it); a noted day gets a dot in the strip with the note in
  its tooltip, and the focused row lists every note, newest first.
- **A note alone is not a mark.** It can sit on an unlogged day, and the day
  still scores as unlogged.
- **Reading it from outside:** `notes: { "YYYY-MM-DD": "…" }` on
  `users/{uid}/habits/{id}`.

On the phone, ✎ beside a habit writes today's note, and the note shows under
the habit's name (yes/no habits only, like the rest of the phone's habits).

## Categories (v26)

A habit or a KPI can sit in a **category** ("Sprint", "Morning", "Football"),
a plain string on the habit (`""` = none). Asked for in November 2026 to keep a
14-day nutrition sprint's habits together and apart from the everyday ones.

- **The list groups by it:** uncategorized rows first, then each category
  under its own heading, alphabetically. Habits and KPIs keep their own lists;
  the archive isn't headed.
- **⌥↑/↓ moves within the category,** never across a heading. To change
  category, `⌘k` → "Move to “Sprint”" (one command per category in use),
  "Take it out of “Sprint”", or "Put it in a category…" / "New category…",
  which types one in the row.
- **No separate entity.** A category exists while a habit carries it; renaming
  one means moving its habits. It's one of the habit's own fields, so it syncs
  and merges newest-`updatedAt`-wins like the name or the cue, and undo
  restores it. v26 makes older clients stop at outdated instead of dropping it.
- **Claude** (the agent socket, `cli/`) can log the day's entry (mark, value,
  note) and set habits up (create, rename, cue, category, target), but can't
  archive or delete them.
- An archived habit that comes back counts the archived days as misses.
  The fix is real pause ranges (roadmap).
- Backfill reaches two weeks back. Older days can't be marked from the app
  yet.
- The phone can check in today and answer yes/no about yesterday. It can't
  mark rest days, and it has no Habits view (strip, strength, editing). Those
  stay on the desktop for now.

## Roadmap: ideas, roughly in order

**Next, cheap and high-leverage**
1. ~~Check in from the shutdown ritual.~~ Shipped in v1.1.
2. ~~Habits on Today.~~ Shipped in v1.1, as clickable chips. A keyboard path
   into the strip is still open.
3. ~~⌘k check-in from anywhere.~~ Shipped in v1.1.
4. ~~Phone check-ins.~~ Shipped in v1.2, with the per-day merge.
5. **The weekly review** (`ReviewPanel`) gets a habits section: strength
   trend per habit, the week's misses, and one honest question about the
   habit that is slipping.

**Then: shaping habits**
6. **The two-minute version.** Each habit gets a minimum version ("put on
   running shoes") that also counts on a bad day. Keep the floor low and let
   the ceiling rise.
7. **Graduate or level up.** After N weeks with strength above 90%, suggest
   either archiving it as automatic or raising the bar (two minutes → full
   version, 3× → 4×).
8. **Routines (habit stacks).** Order habits into a morning/evening chain and
   check off the chain in sequence, so each habit is the cue for the next.
9. **Per-habit reminder at the cue's time,** through the existing Presence
   nudges. Opt in per habit and keep it to one nudge a day at most. The
   two-nudges-a-day rule in `Presence` still applies.
10. **Specific weekdays** (Mon/Wed/Fri) as an alternative to N×/week, for
    habits tied to a schedule (gym classes).

**Later: other kinds of habit**
11. **Measurable habits:** a number with a daily target (pages, minutes,
    glasses), with partial credit counting toward strength.
12. **Quit / avoid habits:** "days since", logging slips instead of
    successes, the same forgiving strength, and no reset-to-zero shaming.
13. **Pause ranges** (vacation, illness) that strength skips entirely, a
    step up from marking single rest days.
14. **Year heatmap per habit** and a detail panel (`→`) with history, notes
    and stats: best run, completion rate per weekday ("you always miss
    Thursdays").
15. **A note on a check-in or a miss,** the same optional reason the
    Reckoning collects, to feed the AI analysis in `LogEntry` later.
16. **Identity line per habit** ("I'm someone who moves every day"), shown
    on the view. This is identity-based habits from Atomic Habits.
17. ~~Reorder~~ (`⌥↑/↓`, v22: a synced `rank` per habit, moving within its
    own list). Grouping by time of day is still open.

**Anti-goals:** points, levels, HP, leaderboards, social pressure,
streak-shaming notifications, and anything that makes a habit reckon.
