// Dev only: the phone viewer over made-up data and the real intents, with no
// Firebase. Opened by phone-demo.html (pnpm dev → /phone-demo.html) to try
// gestures and layout on a simulator, where signing in isn't possible.
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import "../theme.css";
import "../index.css";
import { ReadOnlyApp } from "./ReadOnlyApp";
import { emptyState, type AppState, type Habit, type HabitId, type Task } from "../types";
import { findById, makeTask } from "../store/tasks";
import { addDays, todayISO } from "../store/dates";
import { setCompleted, setHabitMark, setHabitNote, setWontDo, updateTask } from "./intents";

const today = todayISO(null);
const task = (text: string, over: Partial<Task> = {}): Task => ({ ...makeTask(text), plannedFor: today, ...over });
const habit = (name: string): Habit => ({
  id: name as HabitId,
  name,
  cue: "",
  category: "",
  perWeek: 7,
  checks: {},
  checkedAt: {},
  measure: null,
  values: {},
  notes: {},
  archivedAt: null,
  rank: 0,
  createdAt: Date.now() - 30 * 86_400_000,
  updatedAt: 0,
});

function initial(): AppState {
  const s = emptyState();
  const pid = s.projects[0]?.id;
  const inProject = (t: Task): Task => (pid != null ? { ...t, projectId: pid } : t);
  return {
    ...s,
    tasks: [
      task("Review Catalina's PR", { plannedFor: addDays(today, -10) }),
      task("Organize tickets according to the new rules, a long title that would wrap on a phone"),
      task("Clean up the house", {
        children: [task("Clean up the work room"), task("Wash the dishes"), task("Organize the kitchen")],
      }),
      ...Array.from({ length: 14 }, (_, i) => task(`Errand number ${i + 1}`, { plannedFor: addDays(today, -i) })),
    ].map(inProject),
    habits: ["Skin care", "Creatine", "Vegetables at lunch and dinner", "Inbox Zero", "Protein ≥ 170 g", "Retainers at night"].map(habit),
  };
}

function Demo() {
  const [state, setState] = useState(initial);
  return (
    <ReadOnlyApp
      state={state}
      cloudUpdatedAt={Date.now()}
      notice={null}
      email="demo@example.com"
      onSignOut={() => {}}
      onToggle={(id) => setState((s) => ({ ...s, tasks: setCompleted(s.tasks, id, !(findById(s.tasks, id)?.completed ?? false)) }))}
      onAdd={(text) => setState((s) => ({ ...s, tasks: [...s.tasks, task(text)] }))}
      onUpdate={(id, patch) => setState((s) => ({ ...s, tasks: updateTask(s.tasks, id, patch, today) }))}
      onWontDo={(id, w) => setState((s) => ({ ...s, tasks: setWontDo(s.tasks, id, w) }))}
      onHabit={(id, date, mark) => setState((s) => ({ ...s, habits: setHabitMark(s.habits, id, date, mark) }))}
      onHabitNote={(id, date, note) => setState((s) => ({ ...s, habits: setHabitNote(s.habits, id, date, note) }))}
    />
  );
}

const root = document.getElementById("root");
if (root != null) createRoot(root).render(<StrictMode><Demo /></StrictMode>);
