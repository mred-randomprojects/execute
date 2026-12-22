/**
 * Close, minimize and zoom, drawn by the app: the desktop window has no system
 * frame (that is what makes its corners square), so it has no system buttons
 * either. Renders nothing in a browser.
 */
const BUTTONS = [
  { action: "close", label: "Close window", color: "#ff5f57" },
  { action: "minimize", label: "Minimize window", color: "#febc2e" },
  { action: "zoom", label: "Zoom window", color: "#28c840" },
] as const;

export function WindowButtons() {
  const control = window.execute?.windowControl;
  if (control == null) return null;
  return (
    <div className="no-drag absolute left-3 top-2.5 z-30 flex gap-2">
      {BUTTONS.map((b) => (
        <button
          key={b.action}
          tabIndex={-1}
          title={b.label}
          aria-label={b.label}
          onClick={(e) => {
            e.currentTarget.blur();
            control(b.action);
          }}
          className="h-[12px] w-[12px] hover:brightness-75"
          style={{ backgroundColor: b.color }}
        />
      ))}
    </div>
  );
}
