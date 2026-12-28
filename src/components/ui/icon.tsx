import type { ReactNode } from "react";

const DRAWINGS = {
  check: <path d="M4 12.5 9.5 18 20 6.5" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5.5l3.5 2" />
    </>
  ),
  alert: <path d="M12 3.5 22 20H2zM12 10v4.5M12 17.2v.1" />,
  close: <path d="M5 5l14 14M19 5 5 19" />,
  // Becomes a minus in the summary of an open <details>.
  plus: (
    <>
      <path d="M4 12h16" />
      <path className="[details[open]>summary_&]:hidden" d="M12 4v16" />
    </>
  ),
  menu: <path d="M3 7h18M3 17h18" />,
  forward: <path d="M4 12h16M14 6l6 6-6 6" />,
  person: (
    <>
      <circle cx="12" cy="8" r="4.5" />
      <path d="M3.5 21.5c.5-4.5 4-7 8.5-7s8 2.5 8.5 7" />
    </>
  ),
  mail: (
    <>
      <rect height="16" rx="2" width="20" x="2" y="4" />
      <path d="m3 6.5 9 7 9-7" />
    </>
  ),
  leave: <path d="M10 3.5H4v17h6M9 12h12M16 7l5 5-5 5" />,
  home: <path d="M3 11 12 3.5 21 11M5.5 9.5V20.5h13V9.5M10 20.5v-6h4v6" />,
  calendar: (
    <>
      <rect height="16" rx="2" width="18" x="3" y="5" />
      <path d="M3 10h18M8 2v5M16 2v5" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="8" r="4" />
      <path d="M2 21c0-4 3-6.5 7-6.5s7 2.5 7 6.5M16 4.5a4 4 0 0 1 0 7M18.5 15c2.2.9 3.5 3 3.5 6" />
    </>
  ),
  court: (
    <>
      <rect height="20" width="16" x="4" y="2" />
      <path d="M1.5 12h21M12 2v20" />
    </>
  ),
  money: (
    <>
      <rect height="14" rx="2" width="20" x="2" y="5" />
      <circle cx="12" cy="12" r="3" />
      <path d="M6 9v.1M18 15v.1" />
    </>
  ),
  trophy: <path d="M7 3h10v7a5 5 0 0 1-10 0zM7 5H3c0 4 1.5 6 4.5 6M17 5h4c0 4-1.5 6-4.5 6M12 15v5M8 21h8" />,
  dots: <path d="M5 12v.1M12 12v.1M19 12v.1" strokeWidth="4" />,
  bell: <path d="M6 17V10a6 6 0 0 1 12 0v7l2 2H4zM10 22h4" />,
  rise: <path d="M3 18 9.5 11l4 4L21 6M15 6h6v6" />,
  card: (
    <>
      <rect height="16" rx="2" width="20" x="2" y="4" />
      <circle cx="8" cy="11" r="2.5" />
      <path d="M4.5 17c.5-2 1.8-3 3.5-3s3 1 3.5 3M15 10h4M15 14h4" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof DRAWINGS;

/** Without `label` the drawing is decoration, and screen readers skip it. */
export function Icon({ name, label, className = "size-5" }: { name: IconName; label?: string; className?: string }) {
  return (
    <svg
      aria-hidden={label ? undefined : true}
      aria-label={label}
      className={`flex-none ${className}`}
      fill="none"
      role={label ? "img" : undefined}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
    >
      {DRAWINGS[name]}
    </svg>
  );
}
