import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ReadOnlyApp } from "./ReadOnlyApp";
import { makeTask } from "../store/tasks";
import { todayISO, addDays } from "../store/dates";
import { emptyState, type AppState, type Habit, type HabitId } from "../types";

afterEach(cleanup);

function renderApp(state: AppState, extra: Partial<Parameters<typeof ReadOnlyApp>[0]> = {}) {
  return render(
    <ReadOnlyApp
      state={state}
      cloudUpdatedAt={null}
      notice={null}
      email="me@example.com"
      onSignOut={() => {}}
      onToggle={() => {}}
      onAdd={() => {}}
      onUpdate={() => {}}
      {...extra}
    />,
  );
}

describe("the phone's Today", () => {
  it("keeps tasks left on a past day in Today, marked with how late they are", () => {
    const today = todayISO(null);
    const state: AppState = {
      ...emptyState(),
      tasks: [
        { ...makeTask("planned today"), plannedFor: today },
        { ...makeTask("left over"), plannedFor: addDays(today, -3) },
      ],
    };
    renderApp(state);
    expect(screen.getByText("planned today")).toBeTruthy();
    expect(screen.getByText("left over")).toBeTruthy();
    expect(screen.getByText("3d ago")).toBeTruthy();
  });

  it("says how fresh the cloud copy is", () => {
    renderApp(emptyState(), { cloudUpdatedAt: Date.now() - 9 * 86_400_000 });
    expect(screen.getByText("updated 9d ago")).toBeTruthy();
  });

  it("shows a notice with its action", () => {
    const onAction = vi.fn();
    renderApp(emptyState(), { notice: { text: "Couldn't save: offline", action: "Dismiss", onAction } });
    fireEvent.click(screen.getByText("Dismiss"));
    expect(onAction).toHaveBeenCalledOnce();
  });
});

describe("swiping a task on the phone", () => {
  const swipe = (text: string, dx: number) => {
    const row = screen.getByText(text).closest("[draggable]") as HTMLElement;
    const at = (x: number) => ({ touches: [{ clientX: x, clientY: 10 }] });
    fireEvent.touchStart(row, at(100));
    fireEvent.touchMove(row, at(100 + dx / 2));
    fireEvent.touchMove(row, at(100 + dx));
    fireEvent.touchEnd(row, { touches: [] });
    fireEvent.click(row); // the click that ends every swipe
  };

  it("right completes it, with an undo, and doesn't open the sheet", () => {
    const onToggle = vi.fn();
    const t = { ...makeTask("water the plants"), plannedFor: todayISO(null) };
    renderApp({ ...emptyState(), tasks: [t] }, { onToggle });
    swipe("water the plants", 120);
    expect(onToggle).toHaveBeenCalledWith(t.id);
    expect(screen.queryByRole("dialog", { name: "Task details" })).toBeNull();
    fireEvent.click(screen.getByText("Undo"));
    expect(onToggle).toHaveBeenCalledTimes(2);
  });

  it("left asks what to do: reschedule or drop", () => {
    const onUpdate = vi.fn();
    const onWontDo = vi.fn();
    const today = todayISO(null);
    const t = { ...makeTask("water the plants"), plannedFor: today };
    renderApp({ ...emptyState(), tasks: [t] }, { onUpdate, onWontDo });
    swipe("water the plants", -120);
    fireEvent.click(within(screen.getByRole("dialog", { name: "Decide" })).getByText("Tomorrow"));
    expect(onUpdate).toHaveBeenCalledWith(t.id, { plannedFor: addDays(today, 1) });

    swipe("water the plants", -120);
    fireEvent.click(screen.getByText("Drop (won’t do)"));
    expect(onWontDo).toHaveBeenCalledWith(t.id, true);
  });

  it("a short slide is nothing", () => {
    const onToggle = vi.fn();
    renderApp({ ...emptyState(), tasks: [{ ...makeTask("water the plants"), plannedFor: todayISO(null) }] }, { onToggle });
    swipe("water the plants", 30);
    expect(onToggle).not.toHaveBeenCalled();
  });
});

describe("the phone's details sheet and account menu", () => {
  it("tapping a task opens its details; picking a day saves it", () => {
    const onUpdate = vi.fn();
    const today = todayISO(null);
    const t = { ...makeTask("water the plants"), plannedFor: today };
    renderApp({ ...emptyState(), tasks: [t] }, { onUpdate });
    fireEvent.click(screen.getByText("water the plants"));
    expect(screen.getByRole("dialog", { name: "Task details" })).toBeTruthy();
    fireEvent.click(screen.getByText("Tomorrow"));
    expect(onUpdate).toHaveBeenCalledWith(t.id, { plannedFor: addDays(today, 1) });
  });

  it("edits the title when the field is left, not on every keystroke", () => {
    const onUpdate = vi.fn();
    const t = { ...makeTask("old title"), plannedFor: todayISO(null) };
    renderApp({ ...emptyState(), tasks: [t] }, { onUpdate });
    fireEvent.click(screen.getByText("old title"));
    const field = screen.getByLabelText("Title");
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: "new title" } });
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.blur(field);
    expect(onUpdate).toHaveBeenCalledWith(t.id, { text: "new title" });
  });

  it("sign out lives in the account menu", () => {
    const onSignOut = vi.fn();
    renderApp(emptyState(), { onSignOut });
    expect(screen.queryByText("Sign out")).toBeNull();
    fireEvent.click(screen.getByLabelText("Account"));
    fireEvent.click(screen.getByText("Sign out"));
    expect(onSignOut).toHaveBeenCalledOnce();
  });
});

describe("habits on the phone", () => {
  const habit = (name: string, daysOld: number): Habit => ({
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
    createdAt: Date.now() - daysOld * 86_400_000,
    updatedAt: 0,
  });

  it("checks in today with a tap, and asks about yesterday with a yes and a no", () => {
    const onHabit = vi.fn();
    const today = todayISO(null);
    renderApp({ ...emptyState(), habits: [habit("Stretch", 5)] }, { onHabit });
    fireEvent.click(screen.getByText("Habits"));

    fireEvent.click(screen.getByRole("button", { pressed: false, name: /Stretch/ }));
    expect(onHabit).toHaveBeenLastCalledWith("Stretch", today, "done");

    // Yesterday folds into one line; Review opens the per-habit yes and no.
    expect(screen.getByText("1 habit not logged")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    fireEvent.click(screen.getByLabelText("Stretch: not yesterday"));
    expect(onHabit).toHaveBeenLastCalledWith("Stretch", addDays(today, -1), "missed");
  });

  it("clears all of yesterday's unlogged habits with one tap, in one write", () => {
    const onHabits = vi.fn();
    const today = todayISO(null);
    renderApp({ ...emptyState(), habits: [habit("Stretch", 5), habit("Read", 5)] }, { onHabits });
    fireEvent.click(screen.getByText("Habits"));
    fireEvent.click(screen.getByRole("button", { name: "Didn’t track" }));
    const yesterday = addDays(today, -1);
    expect(onHabits).toHaveBeenCalledTimes(1);
    expect(onHabits).toHaveBeenLastCalledWith([
      { id: "Stretch", date: yesterday, mark: "missed" },
      { id: "Read", date: yesterday, mark: "missed" },
    ]);
  });

  it("✎ writes today's note on a habit, and today's notes read back under the habit", () => {
    const onHabitNote = vi.fn();
    const today = todayISO(null);
    renderApp({ ...emptyState(), habits: [habit("Veggies", 5)] }, { onHabitNote });
    fireEvent.click(screen.getByText("Habits"));

    fireEvent.click(screen.getByLabelText("Veggies: add a note for today"));
    const field = screen.getByPlaceholderText(/A line about today/);
    fireEvent.change(field, { target: { value: "Steamed broccoli!" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onHabitNote).toHaveBeenLastCalledWith("Veggies", today, "Steamed broccoli!");

    // Esc backs out without saving.
    fireEvent.click(screen.getByLabelText("Veggies: add a note for today"));
    const again = screen.getByPlaceholderText(/A line about today/);
    fireEvent.change(again, { target: { value: "never mind" } });
    fireEvent.keyDown(again, { key: "Escape" });
    expect(onHabitNote).toHaveBeenCalledTimes(1);

    cleanup();
    renderApp({ ...emptyState(), habits: [{ ...habit("Veggies", 5), notes: { [today]: "Carrots" } }] });
    fireEvent.click(screen.getByText("Habits"));
    expect(screen.getByLabelText("Veggies: edit today’s note")).toBeTruthy();
    expect(screen.getByText("Carrots")).toBeTruthy();
  });

  it("an answered habit stays in the list, and a second tap takes it back", () => {
    const onHabit = vi.fn();
    const today = todayISO(null);
    const done = { ...habit("Stretch", 5), checks: { [today]: "done" as const } };
    renderApp({ ...emptyState(), habits: [done, habit("Read", 5)] }, { onHabit });
    expect(screen.getByLabelText("1 left today")).toBeTruthy();
    fireEvent.click(screen.getByText("Habits"));
    fireEvent.click(screen.getByRole("button", { pressed: true, name: /Stretch/ }));
    expect(onHabit).toHaveBeenLastCalledWith("Stretch", today, null);
  });

  it("a weekly habit that met its target can still be marked", () => {
    const onHabit = vi.fn();
    const today = todayISO(null);
    // Target 0 days: met whatever weekday the test runs on.
    renderApp({ ...emptyState(), habits: [{ ...habit("Run", 30), perWeek: 0 }] }, { onHabit });
    fireEvent.click(screen.getByText("Habits"));
    expect(screen.getByText("Week’s target met")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { pressed: false, name: /Run/ }));
    expect(onHabit).toHaveBeenLastCalledWith("Run", today, "done");
  });

  it("habits and tasks are separate sections of the bottom bar", () => {
    const task = { ...makeTask("water the plants"), plannedFor: todayISO(null) };
    renderApp({ ...emptyState(), tasks: [task], habits: [habit("Stretch", 5)] });
    expect(screen.queryByText("Stretch")).toBeNull();
    fireEvent.click(screen.getByText("Habits"));
    expect(screen.getByText("Stretch")).toBeTruthy();
    expect(screen.queryByText("water the plants")).toBeNull();
    expect(screen.queryByPlaceholderText(/Capture|Add a task/)).toBeNull();
    fireEvent.click(screen.getByText("Later"));
    expect(screen.getByPlaceholderText("Capture a task…")).toBeTruthy();
  });

  it("a habit born today isn't asked about yesterday", () => {
    renderApp({ ...emptyState(), habits: [habit("Floss", 0)] });
    expect(screen.queryByText(/not logged/)).toBeNull();
    fireEvent.click(screen.getByText("Habits"));
    expect(screen.getByText("Floss")).toBeTruthy();
  });
});

describe("the phone's browser chrome", () => {
  it("colours the status and URL bar with the theme's background, not Slate's", () => {
    // theme.css isn't loaded under vitest: just the two rules this reads.
    const style = document.createElement("style");
    style.textContent = ':root { --bg: #f1f1ef; } [data-theme="carbon"] { --bg: #0c0d10; }';
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.content = "#f1f1ef";
    document.head.append(style, meta);
    try {
      const { rerender } = renderApp({ ...emptyState(), theme: "carbon" });
      expect(meta.content).toBe("#0c0d10");
      rerender(
        <ReadOnlyApp
          state={{ ...emptyState(), theme: "slate" }}
          cloudUpdatedAt={null}
          notice={null}
          email="me@example.com"
          onSignOut={() => {}}
          onToggle={() => {}}
          onAdd={() => {}}
          onUpdate={() => {}}
        />,
      );
      expect(meta.content).toBe("#f1f1ef");
    } finally {
      style.remove();
      meta.remove();
      document.documentElement.removeAttribute("data-theme");
    }
  });
});
