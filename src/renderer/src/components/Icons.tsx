import type { ReactNode, SVGProps } from 'react';

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'children'> {
  size?: number;
}

interface StrokeIconProps extends IconProps {
  children: ReactNode;
  filled?: boolean;
}

function StrokeIcon({ size = 20, children, filled = false, ...rest }: StrokeIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export function HomeIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M3.5 10.8 12 3.5l8.5 7.3" />
      <path d="M5.8 9.5V20a.8.8 0 0 0 .8.8h10.8a.8.8 0 0 0 .8-.8V9.5" />
      <path d="M9.7 20.8v-6.3h4.6v6.3" />
    </StrokeIcon>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="10.8" cy="10.8" r="6.8" />
      <path d="m16 16 4.8 4.8" />
    </StrokeIcon>
  );
}

export function LibraryIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4 7.5 12 3l8 4.5-8 4.5-8-4.5Z" />
      <path d="m4 12 8 4.5 8-4.5" />
      <path d="m4 16.5 8 4.5 8-4.5" />
    </StrokeIcon>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M12 5v14M5 12h14" />
    </StrokeIcon>
  );
}

export function MinusIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M5 12h14" />
    </StrokeIcon>
  );
}

export function FolderIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M3.5 7.2A1.7 1.7 0 0 1 5.2 5.5h4.2l2 2.3h7.4a1.7 1.7 0 0 1 1.7 1.7v7.8a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7V7.2Z" />
    </StrokeIcon>
  );
}

export function FolderPlusIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M3.5 7.2A1.7 1.7 0 0 1 5.2 5.5h4.2l2 2.3h7.4a1.7 1.7 0 0 1 1.7 1.7v7.8a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7V7.2Z" />
      <path d="M12 11.2v4.6M9.7 13.5h4.6" />
    </StrokeIcon>
  );
}

export function PlayIcon(props: IconProps) {
  return (
    <StrokeIcon {...props} filled>
      <path d="M8 5.1v13.8a.7.7 0 0 0 1.08.6l10.8-6.9a.7.7 0 0 0 0-1.2L9.08 4.5A.7.7 0 0 0 8 5.1Z" stroke="none" />
    </StrokeIcon>
  );
}

export function PauseIcon(props: IconProps) {
  return (
    <StrokeIcon {...props} filled>
      <rect x="6" y="4.6" width="4.2" height="14.8" rx="1.3" stroke="none" />
      <rect x="13.8" y="4.6" width="4.2" height="14.8" rx="1.3" stroke="none" />
    </StrokeIcon>
  );
}

export function NextIcon(props: IconProps) {
  return (
    <StrokeIcon {...props} filled>
      <path d="M5 5.6v12.8a.65.65 0 0 0 1 .56l9.2-6.4a.66.66 0 0 0 0-1.1L6 5.04a.65.65 0 0 0-1 .56Z" stroke="none" />
      <rect x="16.2" y="5.2" width="2.6" height="13.6" rx="1.1" stroke="none" />
    </StrokeIcon>
  );
}

export function PrevIcon(props: IconProps) {
  return (
    <StrokeIcon {...props} filled>
      <path d="M19 5.6v12.8a.65.65 0 0 1-1 .56l-9.2-6.4a.66.66 0 0 1 0-1.1L18 5.04a.65.65 0 0 1 1 .56Z" stroke="none" />
      <rect x="5.2" y="5.2" width="2.6" height="13.6" rx="1.1" stroke="none" />
    </StrokeIcon>
  );
}

export function ShuffleIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M3 7h3.2c4.7 0 7 10 11.8 10H21" />
      <path d="m18 14 3 3-3 3" />
      <path d="M3 17h3.2c1.6 0 2.9-1.1 4.2-2.7" />
      <path d="M13.4 9.6C14.6 8.2 16 7 18 7h3" />
      <path d="m18 4 3 3-3 3" />
    </StrokeIcon>
  );
}

export function RepeatIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="m17 2.8 3.6 3.6L17 10" />
      <path d="M3.4 11.4V10a3.6 3.6 0 0 1 3.6-3.6h13.6" />
      <path d="m7 21.2-3.6-3.6L7 14" />
      <path d="M20.6 12.6V14a3.6 3.6 0 0 1-3.6 3.6H3.4" />
    </StrokeIcon>
  );
}

export function RepeatOneIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="m17 2.8 3.6 3.6L17 10" />
      <path d="M3.4 11.4V10a3.6 3.6 0 0 1 3.6-3.6h13.6" />
      <path d="m7 21.2-3.6-3.6L7 14" />
      <path d="M20.6 12.6V14a3.6 3.6 0 0 1-3.6 3.6H3.4" />
      <path d="m10.8 10.7 1.7-1v4.9" />
    </StrokeIcon>
  );
}

const HEART_PATH =
  'M20.6 4.9a5.3 5.3 0 0 0-7.5 0L12 6l-1.1-1.1a5.3 5.3 0 0 0-7.5 7.5l1.1 1.1L12 21l7.5-7.5 1.1-1.1a5.3 5.3 0 0 0 0-7.5Z';

export function HeartIcon({ filled = false, ...props }: IconProps & { filled?: boolean }) {
  return (
    <StrokeIcon {...props} filled={filled}>
      <path d={HEART_PATH} />
    </StrokeIcon>
  );
}

export function QueueIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4 6h16" />
      <path d="M4 12h9.5" />
      <path d="M4 18h9.5" />
      <path d="m16.5 11.5 4.5 3-4.5 3v-6Z" fill="currentColor" stroke="none" />
    </StrokeIcon>
  );
}

export function PanelRightIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="3" y="4" width="18" height="16" rx="2.2" />
      <path d="M14.8 4v16" />
    </StrokeIcon>
  );
}

export function SpeakerIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="5.2" y="2.8" width="13.6" height="18.4" rx="2.4" />
      <circle cx="12" cy="14.3" r="3.4" />
      <circle cx="12" cy="7.1" r="0.9" fill="currentColor" stroke="none" />
    </StrokeIcon>
  );
}

export function VolumeHighIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M11.5 4.8 6.8 8.6H3.5v6.8h3.3l4.7 3.8V4.8Z" />
      <path d="M15.6 8.6a4.8 4.8 0 0 1 0 6.8" />
      <path d="M18.4 5.7a9 9 0 0 1 0 12.6" />
    </StrokeIcon>
  );
}

export function VolumeLowIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M11.5 4.8 6.8 8.6H3.5v6.8h3.3l4.7 3.8V4.8Z" />
      <path d="M15.6 8.6a4.8 4.8 0 0 1 0 6.8" />
    </StrokeIcon>
  );
}

export function VolumeMuteIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M11.5 4.8 6.8 8.6H3.5v6.8h3.3l4.7 3.8V4.8Z" />
      <path d="m16 9.5 5 5M21 9.5l-5 5" />
    </StrokeIcon>
  );
}

export function MoreIcon({ size = 20, ...rest }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false" {...rest}>
      <circle cx="5" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="19" cy="12" r="1.8" />
    </svg>
  );
}

export function ChevronLeftIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="m14.5 5.5-6.5 6.5 6.5 6.5" />
    </StrokeIcon>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />
    </StrokeIcon>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="m5.5 9.5 6.5 6.5 6.5-6.5" />
    </StrokeIcon>
  );
}

export function ArrowUpIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M12 19V5M6 11l6-6 6 6" />
    </StrokeIcon>
  );
}

export function ArrowDownIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M12 5v14M6 13l6 6 6-6" />
    </StrokeIcon>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M6 6l12 12M18 6 6 18" />
    </StrokeIcon>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <StrokeIcon {...props} strokeWidth={2.2}>
      <path d="m5 12.6 4.5 4.5L19 7.2" />
    </StrokeIcon>
  );
}

export function CheckCircleIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.4 2.7 2.7 5.4-5.6" />
    </StrokeIcon>
  );
}

export function ClockIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="8.8" />
      <path d="M12 7.2V12l3.2 2" />
    </StrokeIcon>
  );
}

export function SettingsIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4 6.5h8.5" />
      <circle cx="16.5" cy="6.5" r="2.6" />
      <path d="M20 12h-8.5" />
      <circle cx="7.5" cy="12" r="2.6" />
      <path d="M4 17.5h8.5" />
      <circle cx="16.5" cy="17.5" r="2.6" />
    </StrokeIcon>
  );
}

export function DownloadIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M12 3.5v11.8" />
      <path d="m7.2 10.8 4.8 4.8 4.8-4.8" />
      <path d="M4.5 20.2h15" />
    </StrokeIcon>
  );
}

export function RefreshIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M20 11.2A8.1 8.1 0 0 0 5.2 8" />
      <path d="M4.2 3.8V8h4.2" />
      <path d="M4 12.8A8.1 8.1 0 0 0 18.8 16" />
      <path d="M19.8 20.2V16h-4.2" />
    </StrokeIcon>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4 7h16" />
      <path d="M9.2 7V4.4h5.6V7" />
      <path d="m6.4 7 .8 12.6h9.6L17.6 7" />
      <path d="M10 11v5M14 11v5" />
    </StrokeIcon>
  );
}

export function EditIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4 20h4.2L19 9.2a2.1 2.1 0 0 0-3-3L5.2 17 4 20Z" />
      <path d="m13.6 7.6 2.8 2.8" />
    </StrokeIcon>
  );
}

export function MusicNoteIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M9.2 18V5.6l10.2-1.8v11.8" />
      <ellipse cx="6.4" cy="18" rx="2.9" ry="2.3" />
      <ellipse cx="16.6" cy="15.6" rx="2.9" ry="2.3" />
    </StrokeIcon>
  );
}

export function AlbumIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="2.6" />
      <path d="M12 7.4h.01M7.4 12h.01M16.6 12h.01M12 16.6h.01" strokeWidth={2.4} />
    </StrokeIcon>
  );
}

export function MicIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="9" y="3" width="6" height="11.2" rx="3" />
      <path d="M5.4 11.2a6.6 6.6 0 0 0 13.2 0" />
      <path d="M12 17.8v3.2" />
      <path d="M8.4 21h7.2" />
    </StrokeIcon>
  );
}

export function ExternalLinkIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M14 4h6v6" />
      <path d="M20 4 11 13" />
      <path d="M18 14.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4.5" />
    </StrokeIcon>
  );
}

export function InfoIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.2" />
      <path d="M12 7.6h.01" strokeWidth={2.4} />
    </StrokeIcon>
  );
}

export function AlertIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M10.3 4.2 2.9 17.1A2 2 0 0 0 4.6 20h14.8a2 2 0 0 0 1.7-2.9L13.7 4.2a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9.2v4.6" />
      <path d="M12 17h.01" strokeWidth={2.4} />
    </StrokeIcon>
  );
}

export function SparklesIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="m11 3.5 1.9 5.2 5.2 1.9-5.2 1.9L11 17.7l-1.9-5.2-5.2-1.9 5.2-1.9L11 3.5Z" />
      <path d="m18.4 15.2.9 2.4 2.4.9-2.4.9-.9 2.4-.9-2.4-2.4-.9 2.4-.9.9-2.4Z" />
    </StrokeIcon>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2" />
      <path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />
    </StrokeIcon>
  );
}

export function ShieldIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M12 3 5 6v5.3c0 4.4 2.9 8.2 7 9.6 4.1-1.4 7-5.2 7-9.6V6l-7-3Z" />
      <path d="m9 12 2.2 2.2 4-4.2" />
    </StrokeIcon>
  );
}

export function HeadphonesIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4 14.5V12a8 8 0 0 1 16 0v2.5" />
      <rect x="3" y="13.2" width="4.4" height="7.2" rx="2.2" />
      <rect x="16.6" y="13.2" width="4.4" height="7.2" rx="2.2" />
    </StrokeIcon>
  );
}

export function ListPlusIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4 6h12" />
      <path d="M4 12h8" />
      <path d="M4 18h8" />
      <path d="M18 11v7M14.5 14.5h7" />
    </StrokeIcon>
  );
}

export function GripIcon({ size = 16, ...rest }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false" {...rest}>
      <circle cx="9" cy="6" r="1.5" />
      <circle cx="15" cy="6" r="1.5" />
      <circle cx="9" cy="12" r="1.5" />
      <circle cx="15" cy="12" r="1.5" />
      <circle cx="9" cy="18" r="1.5" />
      <circle cx="15" cy="18" r="1.5" />
    </svg>
  );
}

export function InboxIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4 13.5 6.3 5.3A1.6 1.6 0 0 1 7.9 4h8.2a1.6 1.6 0 0 1 1.6 1.3L20 13.5V18a1.8 1.8 0 0 1-1.8 1.8H5.8A1.8 1.8 0 0 1 4 18v-4.5Z" />
      <path d="M4 13.5h4.6l1.2 2.4h4.4l1.2-2.4H20" />
    </StrokeIcon>
  );
}

export function PinIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M9 4h6l-.8 5.2 2.8 2.8v1.5H7v-1.5l2.8-2.8L9 4Z" />
      <path d="M12 13.5V20" />
    </StrokeIcon>
  );
}

export function StopIcon(props: IconProps) {
  return (
    <StrokeIcon {...props} filled>
      <rect x="6" y="6" width="12" height="12" rx="2" stroke="none" />
    </StrokeIcon>
  );
}

export function LinkIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M10.2 13.8a4 4 0 0 0 5.7 0l2.6-2.6a4 4 0 0 0-5.7-5.7l-1.5 1.5" />
      <path d="M13.8 10.2a4 4 0 0 0-5.7 0l-2.6 2.6a4 4 0 0 0 5.7 5.7l1.5-1.5" />
    </StrokeIcon>
  );
}

export function CloudIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M7 18.5a4.2 4.2 0 0 1-.6-8.4A6 6 0 0 1 18 9.4a4.6 4.6 0 0 1-.5 9.1H7Z" />
    </StrokeIcon>
  );
}

export function FilterIcon(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4 6h16" />
      <path d="M7 12h10" />
      <path d="M10 18h4" />
    </StrokeIcon>
  );
}
