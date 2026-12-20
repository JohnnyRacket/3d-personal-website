interface TreasureChestIconProps {
  size?: number;
  strokeWidth?: number;
  className?: string;
}

/**
 * Crisp 24x24 Lucide-style treasure chest icon for Island Secrets.
 */
export function TreasureChestIcon({
  size = 16,
  strokeWidth = 2.2,
  className,
}: TreasureChestIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {/* Domed lid */}
      <path d="M3 11V8a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v3" />
      {/* Chest body */}
      <rect x="3" y="11" width="18" height="9" rx="2" />
      {/* Twin vertical iron strap bands */}
      <path d="M8 4v16" />
      <path d="M16 4v16" />
      {/* Center clasp lock */}
      <rect x="10.5" y="9.5" width="3" height="4" rx="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}
