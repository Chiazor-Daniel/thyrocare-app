const PATHS: Record<string, React.ReactNode> = {
  bell: <><path d="M6 9a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9Z" /><path d="M10 19a2 2 0 0 0 4 0" /></>,
  bellOff: <><path d="M8.5 4.6A6 6 0 0 1 18 9c0 2 .4 3.5.9 4.5M6 9c0 5-2 6.5-2 6.5h11" /><path d="M10 19a2 2 0 0 0 4 0M4 4l16 16" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  pencil: <><path d="M4 20h4L19 9l-4-4L4 16v4Z" /><path d="M13.5 6.5l4 4" /></>,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  checkAll: <><path d="M2.5 12.5 7 17l9-10" /><path d="M12 15.5 13.5 17 22 7.5" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>,
  chevronLeft: <path d="M15 5l-7 7 7 7" />,
  chevronRight: <path d="M9 5l7 7-7 7" />,
  undo: <><path d="M9 7 4 12l5 5" /><path d="M4 12h9a6 6 0 0 1 0 12" transform="translate(0 -6)" /></>,
};

export type IconName = keyof typeof PATHS;

export default function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}
