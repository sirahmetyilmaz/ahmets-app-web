type IconProps = { className?: string };

const base = {
  width: 20,
  height: 20,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false,
};

export const PlayIcon = ({ className }: IconProps) => (
  <svg {...base} className={className}><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none" /></svg>
);
export const PauseIcon = ({ className }: IconProps) => (
  <svg {...base} className={className}><rect x="6.5" y="5" width="3.8" height="14" rx="1" fill="currentColor" stroke="none" /><rect x="13.7" y="5" width="3.8" height="14" rx="1" fill="currentColor" stroke="none" /></svg>
);
export const StopIcon = ({ className }: IconProps) => (
  <svg {...base} className={className}><rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none" /></svg>
);
export const PrevIcon = ({ className }: IconProps) => (
  <svg {...base} className={className}><path d="M6 5v14" /><path d="M19 6l-9 6 9 6z" fill="currentColor" stroke="none" /></svg>
);
export const NextIcon = ({ className }: IconProps) => (
  <svg {...base} className={className}><path d="M18 5v14" /><path d="M5 6l9 6-9 6z" fill="currentColor" stroke="none" /></svg>
);
export const RestartIcon = ({ className }: IconProps) => (
  <svg {...base} className={className}><path d="M4 12a8 8 0 1 0 2.4-5.7" /><path d="M4 4v4.5h4.5" /></svg>
);
export const BookmarkIcon = ({ className }: IconProps) => (
  <svg {...base} className={className}><path d="M7 4h10v16l-5-3.5L7 20z" /></svg>
);
export const VoiceIcon = ({ className }: IconProps) => (
  <svg {...base} className={className}><path d="M4 10v4" /><path d="M8 7v10" /><path d="M12 4v16" /><path d="M16 7v10" /><path d="M20 10v4" /></svg>
);
export const LocateIcon = ({ className }: IconProps) => (
  <svg {...base} className={className}><circle cx="12" cy="12" r="3.5" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></svg>
);
