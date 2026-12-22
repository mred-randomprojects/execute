const { contextBridge, ipcRenderer } = require("electron");

// The only bridge between renderer and disk. The renderer never touches the
// filesystem directly; it loads/saves a single JSON document through here.
contextBridge.exposeInMainWorld("execute", {
  isElectron: true,
  // The window has no system frame, so the app draws its own three buttons.
  windowControl: (action) => ipcRenderer.send("window:control", action),
  loadStore: () => ipcRenderer.invoke("store:load"),
  saveStore: (data) => ipcRenderer.invoke("store:save", data),
  // The same write, finished before it returns: only for a window that is
  // closing (or the app quitting), which can't wait for an async reply.
  saveStoreSync: (data) => ipcRenderer.sendSync("store:saveSync", data),
  // Optional cloud-sync sign-in: runs the loopback Google OAuth in the main
  // process and resolves with a Google id_token for Firebase signInWithCredential.
  signInWithGoogle: (clientId, clientSecret) =>
    ipcRenderer.invoke("auth:google", { clientId, clientSecret }),
  // Calendar integration: is a service-account key present, and create an event
  // silently. The key never crosses this bridge — only these calls do.
  calendarStatus: () => ipcRenderer.invoke("calendar:status"),
  createCalendarEvent: (input) => ipcRenderer.invoke("calendar:createEvent", input),
  // Presence: the renderer owns the counting, the main process owns the menu bar,
  // the dock badge and the login item. This pushes a
  // snapshot down whenever what's-left-today (or a setting) changes.
  updatePresence: (snapshot) => ipcRenderer.invoke("presence:update", snapshot),
  // Sync health, written to sync-status.json in the app-data folder: counts and
  // states only (never task text), so a sync problem can be diagnosed from disk.
  reportSyncStatus: (report) => ipcRenderer.invoke("sync:status", report),
  // The global capture shortcut fires in the main process; this is how it reaches
  // the capture bar. Returns an unsubscribe so React effects can clean up.
  onFocusCapture: (fn) => {
    const handler = () => fn();
    ipcRenderer.on("capture:focus", handler);
    return () => ipcRenderer.removeListener("capture:focus", handler);
  },
  // The task-in-progress timer: when the Mac slept, the screen locked or the app
  // wasn't running, after `since` (null = never) — and a ping on wake/unlock.
  workOffSince: (since) => ipcRenderer.invoke("work:offSince", since),
  onAwake: (fn) => {
    const handler = () => fn();
    ipcRenderer.on("power:awake", handler);
    return () => ipcRenderer.removeListener("power:awake", handler);
  },
  // "Restore a backup…": the daily copies in backups/ (names, sizes, dates),
  // one read back, and a copy of the current state kept before restoring.
  listBackups: () => ipcRenderer.invoke("backups:list"),
  readBackup: (name) => ipcRenderer.invoke("backups:read", name),
  keepCopyBeforeRestore: (data) => ipcRenderer.invoke("backups:keepCopy", data),
  // The agent socket (electron/agent.cjs): a request from a local script runs
  // in the renderer, and its result goes back to the main process to answer.
  onAgentRequest: (fn) => {
    const handler = (_event, { reqId, request }) => {
      Promise.resolve(fn(request))
        .catch((error) => ({ ok: false, error: String(error) }))
        .then((result) => ipcRenderer.invoke("agent:result", { reqId, result }));
    };
    ipcRenderer.on("agent:run", handler);
    return () => ipcRenderer.removeListener("agent:run", handler);
  },
});
