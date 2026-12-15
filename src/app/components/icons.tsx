// Shared Planner icons (redesign, Dec 2026). Inline line icons: 24 × 24 viewBox,
// stroke 1.75, round caps and joins, currentColor. Decorative by default:
// buttons carry their own text or aria-label. Pass size for 16 / 18 / 22 px.
// Drop-in for src/app/components/icons.tsx: every existing export name is kept
// (BoardIcon … FeedbackIcon, UpIcon) and new ones are added.

import type { ReactNode, SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Icon({ children, size = 20, ...props }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export const BoardIcon = (p: IconProps = {}) => <Icon {...p}><rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/><path d="M11 7h3a3 3 0 0 1 3 3v3"/></Icon>;
export const ListIcon = (p: IconProps = {}) => <Icon {...p}><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/></Icon>;
export const InboxIcon = (p: IconProps = {}) => <Icon {...p}><path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5.5 5h13L21 13v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5z"/></Icon>;
export const ActivityIcon = (p: IconProps = {}) => <Icon {...p}><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></Icon>;
export const SettingsIcon = (p: IconProps = {}) => <Icon {...p}><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></Icon>;
export const ProjectsIcon = (p: IconProps = {}) => <Icon {...p}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></Icon>;
export const MicIcon = (p: IconProps = {}) => <Icon {...p}><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></Icon>;
export const PlusIcon = (p: IconProps = {}) => <Icon {...p}><path d="M12 5v14M5 12h14"/></Icon>;
export const MinusIcon = (p: IconProps = {}) => <Icon {...p}><path d="M5 12h14"/></Icon>;
export const SearchIcon = (p: IconProps = {}) => <Icon {...p}><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></Icon>;
export const BellIcon = (p: IconProps = {}) => <Icon {...p}><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></Icon>;
export const CloseIcon = (p: IconProps = {}) => <Icon {...p}><path d="M6 6l12 12M18 6 6 18"/></Icon>;
export const CheckIcon = (p: IconProps = {}) => <Icon {...p}><path d="m5 12.5 4.5 4.5L19 7.5"/></Icon>;
export const DownIcon = (p: IconProps = {}) => <Icon {...p}><path d="m6 9 6 6 6-6"/></Icon>;
export const ChevronRightIcon = (p: IconProps = {}) => <Icon {...p}><path d="m9 6 6 6-6 6"/></Icon>;
export const BackIcon = (p: IconProps = {}) => <Icon {...p}><path d="m15 6-6 6 6 6"/></Icon>;
export const CalendarIcon = (p: IconProps = {}) => <Icon {...p}><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></Icon>;
export const ArrowRightIcon = (p: IconProps = {}) => <Icon {...p}><path d="M4 12h15M13 6l6 6-6 6"/></Icon>;
export const LinkIcon = (p: IconProps = {}) => <Icon {...p}><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></Icon>;
export const PlayIcon = (p: IconProps = {}) => <Icon {...p}><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/></Icon>;
export const PauseIcon = (p: IconProps = {}) => <Icon {...p}><rect x="6.5" y="5" width="3.75" height="14" rx="1.25" fill="currentColor" stroke="none"/><rect x="13.75" y="5" width="3.75" height="14" rx="1.25" fill="currentColor" stroke="none"/></Icon>;
export const StopIcon =(p: IconProps = {}) => <Icon {...p}><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none"/></Icon>;
export const TypeIcon = (p: IconProps = {}) => <Icon {...p}><path d="M5 7V5h14v2M12 5v14M9 19h6"/></Icon>;
export const UploadIcon = (p: IconProps = {}) => <Icon {...p}><path d="M12 15V4M7 9l5-5 5 5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></Icon>;
export const PhotoIcon = (p: IconProps = {}) => <Icon {...p}><rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="m4 18 5.5-5 4 3.5 2.5-2 4 3.5"/></Icon>;
export const MailIcon = (p: IconProps = {}) => <Icon {...p}><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/></Icon>;
export const FeedbackIcon = (p: IconProps = {}) => <Icon {...p}><path d="M4 5h16v11H9l-5 4z"/><path d="M8.5 9.5h7M8.5 12.5h4"/></Icon>;
export const AlertIcon = (p: IconProps = {}) => <Icon {...p}><path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4M12 17v.01"/></Icon>;
export const InfoIcon = (p: IconProps = {}) => <Icon {...p}><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/></Icon>;
export const AttentionIcon = (p: IconProps = {}) => <Icon {...p}><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/></Icon>;
export const UndoIcon = (p: IconProps = {}) => <Icon {...p}><path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></Icon>;
export const FilterIcon = (p: IconProps = {}) => <Icon {...p}><path d="M4 6h16M7 12h10M10 18h4"/></Icon>;
export const FitIcon = (p: IconProps = {}) => <Icon {...p}><path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/></Icon>;
export const MoreIcon = (p: IconProps = {}) => <Icon {...p}><circle cx="5.5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor"/></Icon>;
export const TrayIcon = (p: IconProps = {}) => <Icon {...p}><path d="M4 14h4l1 2h6l1-2h4"/><rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M8 9h8"/></Icon>;
export const KeyboardIcon = (p: IconProps = {}) => <Icon {...p}><rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"/></Icon>;
export const TrashIcon = (p: IconProps = {}) => <Icon {...p}><path d="M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13"/></Icon>;
export const UserPlusIcon = (p: IconProps = {}) => <Icon {...p}><circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 13 0M19 8v6M16 11h6"/></Icon>;
export const SunIcon = (p: IconProps = {}) => <Icon {...p}><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/></Icon>;
export const MoonIcon = (p: IconProps = {}) => <Icon {...p}><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></Icon>;
export const MonitorIcon = (p: IconProps = {}) => <Icon {...p}><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></Icon>;
export const WaitIcon = (p: IconProps = {}) => <Icon {...p}><path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9"/></Icon>;
export const MoveIcon = (p: IconProps = {}) => <Icon {...p}><path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/></Icon>;
export const EditIcon = (p: IconProps = {}) => <Icon {...p}><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></Icon>;
export const WifiOffIcon = (p: IconProps = {}) => <Icon {...p}><path d="M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5-2.7M14 10.3A10 10 0 0 1 19 13M2 9.5a15 15 0 0 1 4.5-2.8M10.5 6.1A15 15 0 0 1 22 9.5"/><path d="M12 20h.01"/></Icon>;
export const LockIcon = (p: IconProps = {}) => <Icon {...p}><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></Icon>;
export const EyeIcon = (p: IconProps = {}) => <Icon {...p}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></Icon>;
export const NoteIcon = (p: IconProps = {}) => <Icon {...p}><path d="M5 4h14v10l-6 6H5z"/><path d="M13 20v-6h6"/></Icon>;
export const TaskIcon = (p: IconProps = {}) => <Icon {...p}><circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16.5 9"/></Icon>;
export const PinIcon = (p: IconProps = {}) => <Icon {...p}><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21z"/><circle cx="12" cy="10" r="2.3"/></Icon>;
export const UpIcon = (p: IconProps = {}) => <Icon {...p}><path d="M6 15l6-6 6 6" /></Icon>;
export const MapIcon = (p: IconProps = {}) => <Icon {...p}><path d="m9 4-6 2v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/></Icon>;
export const TopIcon = (p: IconProps = {}) => <Icon {...p}><path d="M5 4h14M12 20V9M7 13.5l5-5 5 5"/></Icon>;

/** Claude's mark in the planner: a filled four-point star, always purple
 *  (color: var(--claude)). Claude is never shown as a letter. */
export const ClaudeIcon = ({ size = 20, ...props }: IconProps = {}) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false" {...props}>
    <path d="M12 2.8c.7 5 3.6 7.9 8.6 8.6v.2c-5 .7-7.9 3.6-8.6 8.6h-.2c-.7-5-3.6-7.9-8.6-8.6v-.2c5-.7 7.9-3.6 8.6-8.6z" fill="currentColor" />
  </svg>
);

/** The app mark: a pink sticky with a folded corner. */
export const LogoMark = ({ size = 28, ...props }: IconProps = {}) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false" {...props}>
    <rect x="2" y="2" width="20" height="20" rx="6" fill="var(--accent-fill)" />
    <path d="M15 22v-4a3 3 0 0 1 3-3h4" fill="none" stroke="var(--on-accent)" strokeWidth="1.75" />
    <path d="M7 8h8M7 12h5" stroke="var(--on-accent)" strokeWidth="1.75" strokeLinecap="round" />
  </svg>
);
