import { createContext, useContext } from "react";
import type { ISODate, TaskId } from "../types";
import type { ViewKind } from "../selectors";

/**
 * Interaction surface for the outline rows. Titles are edited *inline in the
 * row*; the side panel handles the longer content/notes. State lives in App;
 * rows and the keyboard action map both drive it through these handlers, so
 * mouse and keyboard always agree.
 */
/** Where a dragged row lands relative to the row it's dropped on. */
export type DropPos = "before" | "after" | "child";

export interface Editor {
  /**
   * Touch only: a row swiped past the threshold. Right is the quick yes (done),
   * left asks what to do with it. Absent (the desktop): rows don't swipe.
   */
  swipe?: (id: TaskId, dir: "right" | "left") => void;
  view: ViewKind;
  today: ISODate;
  /** True in the by-date "Later" layout, where the bucket header already says the horizon. */
  bucketed: boolean;
  cursorId: TaskId | null;
  /** The "right now" task, highlighted with a marker. `null` when none is set. */
  currentId: TaskId | null;
  selectedIds: TaskId[];
  editingId: TaskId | null;
  /** Task whose "won't do" reason is being captured inline (empty field). */
  reasonEditId: TaskId | null;
  /** Task whose "waiting on whom?" field is open (mirrors reasonEditId). */
  waitingEditId: TaskId | null;
  /** Task peeked in place (`p`): full unwrapped title + notes under the row. */
  peekId: TaskId | null;
  /** "Wrap all" (⌘K): every row renders as if peeked. */
  wrapAll: boolean;
  collapsed: Set<TaskId>;
  /** Bumped whenever the focused task is moved by a keyboard reorder. Rows watch
   *  it so the focused row scrolls back into view — its id (hence `isFocused`)
   *  doesn't change on a reorder, so the plain focus effect wouldn't re-fire. */
  scrollTick: number;
  /** The view filter's query (⌘f), "" when off. Rows mark what it matched. */
  filterQuery: string;

  select: (id: TaskId) => void;
  /** Cmd/Ctrl-click: toggle this row in/out of a discontiguous multi-selection. */
  toggleSelect: (id: TaskId) => void;
  /** Shift-click: extend the selection as a range from the anchor to this row. */
  rangeSelect: (id: TaskId) => void;

  // ── Drag & drop (mouse move). Guarded against dropping a task into its own
  //    subtree; every drop is a single undoable move. `canDrag` gates the whole
  //    affordance (off in the read-only viewer and the recurring view).
  canDrag: boolean;
  /**
   * Touch layout (the phone): the title gets the row's full width and wraps,
   * the row's badges sit on a line under it, tap targets are larger, and the
   * desktop-only tools (copy-id chip, zoom-in) aren't rendered at all.
   */
  touch: boolean;
  /** The row currently being dragged (for dimming), or null. */
  dragId: TaskId | null;
  beginDrag: (id: TaskId) => void;
  endDrag: () => void;
  /** True only for a target that can legally receive the current drag. */
  dropAllowed: (targetId: TaskId) => boolean;
  dropOn: (targetId: TaskId, pos: DropPos) => void;

  toggle: (id: TaskId) => void;
  /** Clear a "won't do" back to open (clicking the ✕ checkbox). */
  reopen: (id: TaskId) => void;
  toggleCollapse: (id: TaskId) => void;
  startEdit: (id: TaskId) => void;
  /** Toggle the in-place peek (the ¶ glyph / `p`). Selects the row too. */
  togglePeek: (id: TaskId) => void;
  /** Begin editing the "won't do" reason inline (on an already-skipped task). */
  startReason: (id: TaskId) => void;
  /** Mark blocked and begin naming who you're waiting on, inline. */
  startWaiting: (id: TaskId) => void;
  commitWaiting: (id: TaskId, who: string) => void;
  /** Unblock — the ball is back in your court. */
  clearWaiting: (id: TaskId) => void;
  openDetail: (id: TaskId) => void;
  zoomInto: (id: TaskId) => void;

  // Inline-edit input callbacks (raw = current input value, parsed on commit).
  commit: (id: TaskId, raw: string) => void;
  indentEditing: (id: TaskId, raw: string) => void;
  outdentEditing: (id: TaskId, raw: string) => void;
  // ↑/↓ in an input: save, leave edit mode, and move focus one row in normal
  // mode (so panel/collapse keys work immediately on the landing row).
  exitUp: (id: TaskId, raw: string) => void;
  exitDown: (id: TaskId, raw: string) => void;
  toggleFromEdit: (id: TaskId, raw: string) => void;
  exitEdit: (id: TaskId, raw: string) => void;
  removeAndExit: (id: TaskId) => void;

  // Inline "won't do" reason field: save the typed reason (empty saves none). The
  // task stays "won't do" regardless of whether a reason is given.
  commitReason: (id: TaskId, reason: string) => void;
}

const EditorContext = createContext<Editor | null>(null);

export const EditorProvider = EditorContext.Provider;

export function useEditor(): Editor {
  const ctx = useContext(EditorContext);
  if (ctx == null) throw new Error("useEditor must be used within EditorProvider");
  return ctx;
}
