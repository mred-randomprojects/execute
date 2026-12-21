import type { AppState } from "../../types";
import { SCHEMA_VERSION, emptyState } from "../../types";
import { META_DOC_ID, diffDocs, fromDocs, toDocs, type RawDocs } from "../docs";
import { placeTasks } from "../../store/placement";
import { FORMAT_DOC_ID, FORMAT_VERSION, HEARTBEAT_DOC_ID } from "./engine";
import { StaleViewError, docKey, type DocStore, type Expected, type ListenTarget } from "./port";

// ─── Sync v2: the web companion's view of the cloud ──────────────────
//
// The phone doesn't keep a local copy or run the merge: it shows the cloud and
// writes its own edits straight to it. It loads only what it shows — open
// tasks and tasks completed in the last RECENT_DAYS — plus projects, habits
// and meta, so a cold open costs a few hundred reads, not thousands.
//
// Each edit is an intent applied to the current view and written as field
// patches in a guarded transaction: if another device changed one of those
// documents in the meantime, nothing is written, the view refreshes, and the
// intent is applied again. Intents are idempotent ("set completed to true",
// "add this task"), so a retry can't flip anything twice.

export const RECENT_DAYS = 14;
const DAY_MS = 86_400_000;
const MAX_ATTEMPTS = 3;
const REFRESH_WAIT_MS = 5_000;
/** How long an edit stays layered over the view after it's written, until the cloud's echo has surely arrived. */
const ECHO_MS = 5_000;
const NAMES = ["open", "recent", "projects", "habits", "meta"] as const;

/** An edit shown before the cloud confirms it. Intents are idempotent, so layering one over a view that already has it changes nothing. */
interface Pending {
  edit: (s: AppState) => AppState;
  /** Set once written: drop it after this time. Null while the write is in flight. */
  until: number | null;
}

export type ViewerSnapshot =
  | { phase: "loading" }
  /** The desktop hasn't moved the data to the per-item format yet. */
  | { phase: "notMigrated" }
  | {
      phase: "ready";
      state: AppState;
      /** When the cloud last had news: the newest edit loaded, or the desktop's heartbeat. */
      updatedAt: number | null;
      /** The data was written by a newer schema: read-only until this page reloads. */
      outdated: boolean;
      /** Shown from this device's offline copy; the cloud hasn't answered yet. */
      cached: boolean;
    };

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

export class ViewerSync {
  private open = new Map<string, unknown>();
  private recent = new Map<string, unknown>();
  private projects = new Map<string, unknown>();
  private habits = new Map<string, unknown>();
  private meta = new Map<string, unknown>();
  /** Collections the server has answered for. */
  private got = new Set<string>();
  /** Collections shown from the offline cache until the server answers. */
  private gotCache = new Set<string>();
  private unsubs: (() => void)[] = [];
  private deliveries = 0;
  private waiters = new Set<() => void>();
  private pending: Pending[] = [];
  /** view() is rebuilt only when a delivery changed the documents. */
  private viewCache: { at: number; state: AppState } | null = null;

  constructor(
    private readonly store: DocStore,
    private readonly onChange: (s: ViewerSnapshot) => void,
    private readonly onError: (e: unknown) => void,
    private readonly now: () => number = Date.now,
  ) {}

  start(): void {
    const cutoff = this.now() - RECENT_DAYS * DAY_MS;
    const on = (name: string, into: Map<string, unknown>) => (docs: ReadonlyMap<string, unknown>) => {
      into.clear();
      for (const [k, v] of docs) into.set(k, v);
      this.got.add(name);
      this.deliveries++;
      this.viewCache = null;
      for (const w of [...this.waiters]) w();
      this.emit();
    };
    // The offline copy paints the page at once; the server's answer replaces it.
    const cached = (name: string, into: Map<string, unknown>) => (docs: ReadonlyMap<string, unknown>) => {
      if (this.got.has(name)) return;
      into.clear();
      for (const [k, v] of docs) into.set(k, v);
      this.gotCache.add(name);
      this.deliveries++;
      this.viewCache = null;
      this.emit();
    };
    const listen = (name: string, target: ListenTarget, into: Map<string, unknown>, filter?: Parameters<DocStore["listen"]>[3]) =>
      this.unsubs.push(this.store.listen(target, on(name, into), (e) => this.onError(e), filter, cached(name, into)));
    listen("open", "tasks", this.open, { field: "completed", op: "==", value: false });
    listen("recent", "tasks", this.recent, { field: "completedAt", op: ">=", value: cutoff });
    listen("projects", "projects", this.projects);
    listen("habits", "habits", this.habits);
    listen("meta", "meta", this.meta);
  }

  stop(): void {
    for (const u of this.unsubs) u();
    this.unsubs = [];
    for (const w of [...this.waiters]) w();
  }

  private emit(): void {
    this.onChange(this.snapshot());
  }

  private rawTasks(): Map<string, unknown> {
    return new Map([...this.recent, ...this.open]);
  }

  private view(): AppState {
    if (this.viewCache?.at === this.deliveries) return this.viewCache.state;
    const raw: RawDocs = {
      tasks: this.rawTasks(),
      projects: this.projects,
      recurrences: new Map(),
      habits: this.habits,
      tombstones: new Map(),
      log: new Map(),
      days: new Map(),
      meta: this.meta.get(META_DOC_ID) ?? null,
    };
    const state = fromDocs(raw, emptyState());
    this.viewCache = { at: this.deliveries, state };
    return state;
  }

  /** The view with every edit not yet confirmed laid over it. */
  private shown(): AppState {
    const now = Date.now();
    this.pending = this.pending.filter((p) => p.until == null || p.until > now);
    return this.pending.reduce((s, p) => p.edit(s), this.view());
  }

  snapshot(): ViewerSnapshot {
    const confirmed = NAMES.every((n) => this.got.has(n));
    if (!NAMES.every((n) => this.got.has(n) || this.gotCache.has(n))) return { phase: "loading" };
    const format = this.meta.get(FORMAT_DOC_ID);
    if (!isObject(format) || typeof format.version !== "number" || format.version < FORMAT_VERSION) {
      // An empty offline copy (first sign-in, or after signing out) proves nothing: wait for the server.
      return confirmed ? { phase: "notMigrated" } : { phase: "loading" };
    }
    const metaState = this.meta.get(META_DOC_ID);
    const remoteVersion = isObject(metaState) && typeof metaState.schemaVersion === "number" ? metaState.schemaVersion : 0;
    const heartbeat = this.meta.get(HEARTBEAT_DOC_ID);
    let updatedAt = isObject(heartbeat) && typeof heartbeat.at === "number" ? heartbeat.at : null;
    for (const d of this.rawTasks().values()) {
      if (!isObject(d)) continue;
      for (const k of ["updatedAt", "movedAt"] as const) {
        const v = d[k];
        if (typeof v === "number" && (updatedAt == null || v > updatedAt)) updatedAt = v;
      }
    }
    return {
      phase: "ready",
      state: this.shown(),
      updatedAt,
      outdated: remoteVersion > SCHEMA_VERSION,
      cached: !confirmed,
    };
  }

  private expected(collection: "tasks" | "habits", id: string): Expected {
    const d = collection === "habits" ? this.habits.get(id) : this.rawTasks().get(id);
    return d === undefined ? { exists: false } : { exists: true, data: d };
  }

  private waitForDelivery(since: number): Promise<void> {
    if (this.deliveries > since) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.waiters.delete(waiter);
        resolve();
      };
      const waiter = () => {
        if (this.deliveries > since) done();
      };
      const timer = setTimeout(done, REFRESH_WAIT_MS);
      this.waiters.add(waiter);
    });
  }

  /**
   * Apply an edit (an idempotent intent over the current view) and write it.
   * Shows it at once, together with any other edit still on its way (each tap
   * stays visible while the next one is written); retries against a refreshed
   * view if another device got there first. Only task and habit documents are
   * ever written from here.
   */
  async apply(edit: (s: AppState) => AppState): Promise<void> {
    const pending: Pending = { edit, until: null };
    const drop = () => {
      this.pending = this.pending.filter((p) => p !== pending);
      this.emit();
    };
    for (let attempt = 1; ; attempt++) {
      const snap = this.snapshot();
      if (snap.phase !== "ready") throw new Error("Still loading — try again in a moment.");
      if (snap.outdated) throw new Error("A newer version of Execute saved this data. Reload the page to update.");
      const view = this.view();
      const edited = edit(view);
      const placed: AppState = { ...edited, tasks: placeTasks(view.tasks, edited.tasks, this.now()) };
      const writes = diffDocs(toDocs(view), toDocs(placed)).flatMap((w) =>
        w.collection === "tasks" || w.collection === "habits" ? [{ ...w, collection: w.collection }] : [],
      );
      if (writes.length === 0) {
        if (attempt > 1) drop();
        return;
      }

      if (!this.pending.includes(pending)) {
        this.pending.push(pending);
        this.emit();
      }
      const since = this.deliveries;
      try {
        await this.store.commit(
          writes,
          new Map(writes.map((w) => [docKey(w.collection, w.id), this.expected(w.collection, w.id)])),
        );
        pending.until = Date.now() + ECHO_MS;
        return;
      } catch (e: unknown) {
        if (!(e instanceof StaleViewError) || attempt >= MAX_ATTEMPTS) {
          drop();
          throw e;
        }
        await this.waitForDelivery(since);
      }
    }
  }
}
