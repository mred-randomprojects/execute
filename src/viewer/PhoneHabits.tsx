import { useRef, useState } from "react";
import type { Habit, HabitId, HabitMark, ISODate } from "../types";
import { habitsToLog, markOn, noteOn, pendingOn } from "../store/habits";
import { NO_SPELLCHECK } from "../ui/noSpellcheck";
import { addDays } from "../store/dates";

// Habits on the phone: the moment you do one is rarely the moment you're at
// the desk, so this is where logging costs the least. Today's habits as a
// checklist, and yesterday's unlogged ones folded into one line with a single
// "didn't track" for all of them. ✎ beside a habit writes today's note ("Steamed broccoli!"), the same per-day
// note the desktop's Habits view takes with `c`.

export function PhoneHabits({
  habits,
  today,
  onMark,
  onMarkMany = (marks) => marks.forEach((m) => onMark(m.id, m.date, m.mark)),
  onNote = () => {},
}: {
  habits: Habit[];
  today: ISODate;
  onMark: (id: HabitId, date: ISODate, mark: HabitMark | null) => void;
  /** Several marks in one write (yesterday's "didn't track them"). */
  onMarkMany?: (marks: { id: HabitId; date: ISODate; mark: HabitMark }[]) => void;
  /** Today's note on a habit (empty clears it). */
  onNote?: (id: HabitId, date: ISODate, note: string) => void;
}) {
  const [noting, setNoting] = useState<HabitId | null>(null);
  // Yesterday's leftovers fold into one line: after days away the list was
  // every habit, each needing its own tap before the tasks.
  const [reviewYesterday, setReviewYesterday] = useState(false);
  // Folded by default: one line with the count, so Today opens on the tasks.
  const [open, setOpen] = useState(false);
  // Answered habits step out of the list (twelve rows filled a phone's first
  // screen); "N done" brings them back.
  const [showAnswered, setShowAnswered] = useState(false);
  // KPIs want a number, and the phone can't log one yet — yes/no habits only.
  const yesNo = habits.filter((h) => h.measure == null);
  const todayList = habitsToLog(yesNo, today);
  const yesterday = addDays(today, -1);
  const unloggedYesterday = yesNo.filter((h) => pendingOn(h, yesterday));
  if (todayList.length === 0 && unloggedYesterday.length === 0) return null;
  const doneToday = todayList.filter((h) => markOn(h, today) === "done").length;
  const answered = todayList.filter((h) => markOn(h, today) != null);
  const listed = showAnswered ? todayList : todayList.filter((h) => markOn(h, today) == null || h.id === noting);

  return (
    <section aria-label="Habits" className="mb-5">
      {unloggedYesterday.length > 0 && (
        <div className="mb-3 rounded-md border border-line bg-surface px-3 py-2.5">
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 text-[13px] text-ink">
              <span className="font-medium">Yesterday:</span>{" "}
              <span className="text-ink-soft">
                {unloggedYesterday.length} {unloggedYesterday.length === 1 ? "habit" : "habits"} not logged
              </span>
            </p>
            <button
              type="button"
              onClick={() => setReviewYesterday((r) => !r)}
              aria-expanded={reviewYesterday}
              className="shrink-0 rounded px-2.5 py-1.5 text-[13px] text-ink-soft"
            >
              {reviewYesterday ? "Hide" : "Review"}
            </button>
            <button
              type="button"
              // "Not today" scores exactly like an unlogged day: this only
              // clears the question, it doesn't claim anything new.
              onClick={() => {
                onMarkMany(unloggedYesterday.map((h) => ({ id: h.id, date: yesterday, mark: "missed" as const })));
                setReviewYesterday(false);
              }}
              className="shrink-0 rounded border border-line-strong px-2.5 py-1.5 text-[13px] text-ink-soft"
            >
              Didn’t track
            </button>
          </div>
          {reviewYesterday && (
            <ul className="mt-2 flex flex-col divide-y divide-line">
              {unloggedYesterday.map((h) => (
                <li key={h.id} className="flex items-center gap-2 py-1.5">
                  <span className="min-w-0 flex-1 text-[14px] [overflow-wrap:anywhere]">{h.name || "Untitled habit"}</span>
                  <button
                    type="button"
                    onClick={() => onMark(h.id, yesterday, "done")}
                    aria-label={`${h.name}: did it yesterday`}
                    className="shrink-0 rounded border border-accent/40 px-3 py-1.5 text-[13px] font-medium text-accent"
                  >
                    ✓ Did it
                  </button>
                  <button
                    type="button"
                    onClick={() => onMark(h.id, yesterday, "missed")}
                    aria-label={`${h.name}: not yesterday`}
                    className="shrink-0 rounded border border-line-strong px-3 py-1.5 text-[13px] text-ink-soft"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {todayList.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="mb-1 flex w-full items-center gap-2 px-1 py-1 text-left"
          >
            <span className="eyebrow">Habits</span>
            <span className="h-px flex-1 bg-line" />
            <span className="mono text-[11px] text-ink-faint">
              {doneToday}/{todayList.length} {open ? "▾" : "▸"}
            </span>
          </button>
          {open && (
            <ul className="flex flex-col divide-y divide-line">
              {listed.map((h) => {
                const mark = markOn(h, today);
                const done = mark === "done";
                const name = h.name || "Untitled habit";
                const note = noteOn(h, today);
                return (
                  <li key={h.id} className="flex items-stretch">
                    <button
                      type="button"
                      aria-pressed={done}
                      onClick={() => onMark(h.id, today, done ? null : "done")}
                      className="flex min-w-0 flex-1 items-center gap-3 px-1 py-2.5 text-left"
                    >
                      <span
                        aria-hidden="true"
                        className={[
                          "grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border text-[12px]",
                          done
                            ? "border-accent bg-accent text-bg"
                            : mark != null
                              ? "border-line text-ink-faint"
                              : "border-line-strong text-transparent",
                        ].join(" ")}
                      >
                        {done ? "✓" : mark === "skip" ? "–" : mark === "missed" ? "×" : "✓"}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={[
                            "block text-[15px] leading-[21px] [overflow-wrap:anywhere]",
                            done || mark != null ? "text-ink-faint" : "text-ink",
                          ].join(" ")}
                        >
                          {name}
                        </span>
                        {note !== "" && noting !== h.id && (
                          <span className="block text-[13px] text-ink-soft [overflow-wrap:anywhere]">{note}</span>
                        )}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`${name}: ${note === "" ? "add a note for today" : "edit today’s note"}`}
                      onClick={() => setNoting(noting === h.id ? null : h.id)}
                      className={`w-11 shrink-0 text-[15px] ${note !== "" ? "text-accent" : "text-ink-faint"}`}
                    >
                      ✎
                    </button>
                  </li>
                );
              })}
              {answered.length > 0 && (
                <li>
                  <button
                    type="button"
                    onClick={() => setShowAnswered((v) => !v)}
                    className="w-full px-1 py-2 text-left text-[13px] text-ink-faint"
                  >
                    {showAnswered ? "Hide answered" : `✓ ${answered.length} answered today — show`}
                  </button>
                </li>
              )}
            </ul>
          )}
        </>
      )}

      {noting != null &&
        (() => {
          const h = todayList.find((x) => x.id === noting);
          if (h == null) return null;
          return (
            <NoteField
              key={h.id}
              name={h.name || "Untitled habit"}
              initial={noteOn(h, today)}
              onDone={(text) => {
                if (text != null && text.trim() !== noteOn(h, today)) onNote(h.id, today, text);
                setNoting(null);
              }}
            />
          );
        })()}
    </section>
  );
}

/** Today's note for one habit: ↵ or leaving the field saves, esc backs out. */
function NoteField({
  name,
  initial,
  onDone,
}: {
  name: string;
  initial: string;
  /** The text to save, or null to leave the note as it was. */
  onDone: (text: string | null) => void;
}) {
  const [text, setText] = useState(initial);
  // Once only: esc unmounts the field, and a browser may fire blur on the way out.
  const settled = useRef(false);
  const finish = (value: string | null) => {
    if (settled.current) return;
    settled.current = true;
    onDone(value);
  };
  return (
    <label className="mt-2 flex items-center gap-2 text-[13px]">
      <span className="max-w-[40%] shrink-0 truncate text-ink-faint">{name}</span>
      <input
        autoFocus
        {...NO_SPELLCHECK}
        value={text}
        placeholder="A line about today — “Steamed broccoli!”"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => finish(text)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === "Escape") {
            e.preventDefault();
            finish(null);
          }
        }}
        className="min-w-0 flex-1 rounded-sm border border-line-strong bg-surface px-2.5 py-1.5 text-[15px] text-ink outline-none placeholder:text-ink-faint focus:border-accent"
      />
    </label>
  );
}
