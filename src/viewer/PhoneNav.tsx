import type { ReactNode } from "react";

/** The phone's sections. Projects, Recurring and Trash stay on the desktop. */
export type PhoneSection = "today" | "habits" | "backlog" | "all";

const ITEMS: { key: PhoneSection; label: string; icon: ReactNode }[] = [
  { key: "today", label: "Today", icon: <path d="M4 5h16v15H4zM4 10h16M8 3v4M16 3v4" /> },
  { key: "habits", label: "Habits", icon: <path d="M4 4h16v16H4zM8 12l3 3 5-6" /> },
  { key: "backlog", label: "Later", icon: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 3" /> },
  { key: "all", label: "All", icon: <path d="M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1" /> },
];

/** The menu bar at the bottom of the phone. */
export function PhoneNav({
  section,
  onSection,
  habitsLeft,
}: {
  section: PhoneSection;
  onSection: (section: PhoneSection) => void;
  /** Habits still unanswered today, as a count on the tab. */
  habitsLeft: number;
}) {
  return (
    <nav aria-label="Sections" className="border-t border-line pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex max-w-lg">
        {ITEMS.map((item) => {
          const active = item.key === section;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onSection(item.key)}
              aria-current={active ? "page" : undefined}
              className={`flex min-w-0 flex-1 flex-col items-center gap-1 py-2 text-[12px] ${active ? "text-accent" : "text-ink-faint"}`}
            >
              <span className="relative">
                <svg
                  viewBox="0 0 24 24"
                  width="22"
                  height="22"
                  aria-hidden="true"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="square"
                >
                  {item.icon}
                </svg>
                {item.key === "habits" && habitsLeft > 0 && (
                  <span
                    aria-label={`${habitsLeft} left today`}
                    className="mono absolute -top-1 left-[17px] min-w-[16px] bg-accent px-1 text-center text-[10px] leading-4 text-bg"
                  >
                    {habitsLeft}
                  </span>
                )}
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
