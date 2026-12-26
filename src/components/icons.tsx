// Icon set matching Varun's mockup (garage-log-147.html, D-044) — real stroke SVGs instead of
// emoji. Path data is copied directly from the mockup, not redrawn, per D-027's "compose only
// from existing prototype pieces."
import type { SVGProps } from 'react';

interface IconProps extends Omit<
  SVGProps<SVGSVGElement>,
  'viewBox' | 'fill' | 'stroke' | 'strokeWidth' | 'strokeLinecap' | 'strokeLinejoin'
> {
  size?: number;
}

function Base({ size = 24, children, ...rest }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    >
      {children}
    </svg>
  );
}

export function GarageIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M3 11L12 4l9 7" />
      <path d="M5 10v9.5a.5.5 0 0 0 .5.5h13a.5.5 0 0 0 .5-.5V10" />
      <rect x="8.5" y="13" width="7" height="7" rx="0.6" />
      <path d="M8.5 15.5h7M8.5 18h7" />
    </Base>
  );
}

export function MarketIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M3 9l1.4-4.2A1.5 1.5 0 0 1 5.8 4h12.4a1.5 1.5 0 0 1 1.4 1L21 9" />
      <path d="M4 9h16v9.5A1.5 1.5 0 0 1 18.5 20h-13A1.5 1.5 0 0 1 4 18.5V9z" />
      <path d="M9 13a2.5 2.5 0 0 0 5 0" />
    </Base>
  );
}

export function AddIcon(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="12" cy="12" r="9.2" />
      <path d="M12 8v8M8 12h8" />
    </Base>
  );
}

export function OffersIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M17 3l4 4-4 4" />
      <path d="M21 7H9a4 4 0 0 0-4 4v1" />
      <path d="M7 21l-4-4 4-4" />
      <path d="M3 17h12a4 4 0 0 0 4-4v-1" />
    </Base>
  );
}

export function ProfileIcon(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="12" cy="8" r="3.4" />
      <path d="M4.8 20a7.2 7.2 0 0 1 14.4 0" />
    </Base>
  );
}

export function FilterIcon(props: IconProps) {
  return (
    <Base {...props}>
      <polygon points="3 4 21 4 14 12 14 19 10 21 10 12 3 4" />
    </Base>
  );
}

export function SortIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M3 7h10M3 12h6M3 17h3" />
      <path d="M17 4v16M17 4l4 4M17 4l-4 4" />
    </Base>
  );
}

export function BellIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M18 8a6 6 0 0 0-12 0c0 5-2 6-2 6h16s-2-1-2-6" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </Base>
  );
}

export function ImageIcon(props: IconProps) {
  return (
    <Base {...props}>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="9" cy="9" r="1.8" />
      <path d="M21 15l-5-5L5 21" />
    </Base>
  );
}

export function CameraIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
      <circle cx="12" cy="14" r="3.5" />
    </Base>
  );
}

// Add-car chooser "manual" entry (garage-log-147.html add-choice-card, fill-based bolt glyph
// rather than stroke, matching the mockup exactly).
export function BoltIcon({ size = 24, ...rest }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="currentColor"
      stroke="currentColor"
      strokeWidth={0.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    >
      <path d="M13 2L3 14h7l-1 8 10-12h-7l1-8z" />
    </svg>
  );
}

export function FileIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
    </Base>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <Base {...props}>
      <polyline points="9 18 15 12 9 6" />
    </Base>
  );
}

// Favourite heart (fav-heart, garage-log-147.html) — needs a fill toggle Base doesn't expose,
// so it builds its own <svg> rather than wrapping Base.
export function HeartIcon({
  size = 24,
  filled = false,
  ...rest
}: Omit<
  SVGProps<SVGSVGElement>,
  'viewBox' | 'fill' | 'stroke' | 'strokeWidth' | 'strokeLinecap' | 'strokeLinejoin'
> & {
  size?: number;
  filled?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...rest}
    >
      <path d="M12,21.35l-1.45-1.32C5.4,15.36,2,12.28,2,8.5C2,5.42,4.42,3,7.5,3c1.74,0,3.41,0.81,4.5,2.09C13.09,3.81,14.76,3,16.5,3C19.58,3,22,5.42,22,8.5c0,3.78-3.4,6.86-8.55,11.54L12,21.35z" />
    </svg>
  );
}

export function ShareIcon(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="18" cy="5" r="2.5" />
      <circle cx="6" cy="12" r="2.5" />
      <circle cx="18" cy="19" r="2.5" />
      <path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4" />
    </Base>
  );
}

export function TrophyIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M7 4h10v4a5 5 0 0 1-10 0V4z" />
      <path d="M7 6H4.5a.5.5 0 0 0-.5.5V8a3 3 0 0 0 3 3M17 6h2.5a.5.5 0 0 1 .5.5V8a3 3 0 0 1-3 3" />
      <path d="M12 13v3M9 20h6M10 16h4v4h-4z" />
    </Base>
  );
}

export function GearIcon(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.5 1.5M17.2 17.2l1.5 1.5M5.3 18.7l1.5-1.5M17.2 6.8l1.5-1.5" />
    </Base>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Base>
  );
}

/** Collectors World tab (MV-W02-01). Not in garage-log-147.html — a globe in the same stroke
 *  language, pending Varun's sign-off (D-084). */
export function WorldIcon(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3c2.8 2.6 4.2 5.6 4.2 9s-1.4 6.4-4.2 9c-2.8-2.6-4.2-5.6-4.2-9S9.2 5.6 12 3z" />
    </Base>
  );
}

export function ChevronLeftIcon(props: IconProps) {
  return (
    <Base {...props}>
      <polyline points="15 18 9 12 15 6" />
    </Base>
  );
}

// Four-point sparkle on the "AI enhanced" pill (F-03b gallery mockup, D-124).
export function SparkleIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
      <path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" />
    </Base>
  );
}

// Turn-by-turn arrows for the drive HUD (W16). Not in the mockup (it has no navigation): drawn in
// Base's stroke style so they sit with the rest of the set. `turn` rotates the straight arrow;
// the U-turn and the arrival pin are their own paths.
export function TurnIcon({
  turn,
  ...rest
}: IconProps & {
  turn: 'straight' | 'left' | 'right' | 'slight-left' | 'slight-right' | 'uturn' | 'arrive';
}) {
  if (turn === 'uturn')
    return (
      <Base {...rest}>
        <path d="M16 20V9a4 4 0 0 0-8 0v5" />
        <polyline points="4 11 8 15 12 11" />
      </Base>
    );
  if (turn === 'arrive')
    return (
      <Base {...rest}>
        <path d="M12 21s-6-5.3-6-11a6 6 0 1 1 12 0c0 5.7-6 11-6 11z" />
        <circle cx="12" cy="10" r="2" />
      </Base>
    );
  const deg =
    turn === 'left'
      ? -90
      : turn === 'right'
        ? 90
        : turn === 'slight-left'
          ? -45
          : turn === 'slight-right'
            ? 45
            : 0;
  return (
    <Base {...rest}>
      <g transform={`rotate(${deg} 12 12)`}>
        <line x1="12" y1="20" x2="12" y2="5" />
        <polyline points="6 11 12 5 18 11" />
      </g>
    </Base>
  );
}

// Market location filter (garage-log-147.html's #locationFilterBtn).
export function PinIcon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M12 21s-6.5-5.7-6.5-10.8A6.5 6.5 0 0 1 12 3.7a6.5 6.5 0 0 1 6.5 6.5C18.5 15.3 12 21 12 21z" />
      <circle cx="12" cy="10.3" r="2.2" />
    </Base>
  );
}

// View toggle (garage-log-147.html's VIEW_TOGGLE_ICONS).
export function GridIcon(props: IconProps) {
  return (
    <Base {...props}>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </Base>
  );
}

export function ListIcon(props: IconProps) {
  return (
    <Base {...props}>
      <line x1="4" y1="6" x2="20" y2="6" />
      <line x1="4" y1="12" x2="20" y2="12" />
      <line x1="4" y1="18" x2="20" y2="18" />
    </Base>
  );
}
