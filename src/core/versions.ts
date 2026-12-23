import type { AppState, Task } from "../types";

/**
 * When each thing a command can name last changed, by id (tasks of any depth,
 * the trash's, repeating tasks, habits, projects). A script plans on what it
 * read from disk; the app compares these before running anything, so a change
 * made on screen or on the phone in between is never written over.
 */
export function versionsOf(s: AppState): Map<string, number> {
  const versions = new Map<string, number>();
  const add = (list: Task[]) => {
    for (const t of list) {
      versions.set(t.id, Math.max(t.updatedAt, t.movedAt));
      add(t.children);
    }
  };
  add(s.trash.map((entry) => entry.task));
  add(s.tasks);
  for (const r of s.recurrences) {
    add([r.template]);
    versions.set(r.id, r.updatedAt);
  }
  for (const h of s.habits) versions.set(h.id, Math.max(h.updatedAt, ...Object.values(h.checkedAt)));
  for (const p of s.projects) versions.set(p.id, p.updatedAt);
  return versions;
}
