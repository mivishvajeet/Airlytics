interface BrandMarkProps {
  size?: number;
}

/**
 * Restrained geometric aviation brand mark:
 * Precision crosshair reticle with a minimal delta flight vector forming an 'A'.
 */
export function BrandMark({ size = 28 }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="0.75"
        y="0.75"
        width="30.5"
        height="30.5"
        rx="4"
        fill="var(--accent-blue)"
      />
      <circle
        cx="16"
        cy="16"
        r="10"
        stroke="var(--ink-inverse)"
        strokeOpacity="0.24"
        strokeWidth="1"
      />
      <path
        d="M16 7.5L23 23.5H19.4L16 15L12.6 23.5H9L16 7.5Z"
        fill="var(--ink-inverse)"
      />
      <path
        d="M9.5 19.5C13.5 17.6 18.2 15.2 22.8 11.4"
        stroke="var(--ink-inverse)"
        strokeOpacity="0.78"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeDasharray="1.5 2.4"
      />
      <circle cx="22.8" cy="11.4" r="1.7" fill="var(--ink-inverse)" />
    </svg>
  );
}
