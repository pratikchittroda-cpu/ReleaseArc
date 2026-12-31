interface ReleaseArcMarkProps {
  size?: number;
}

/** Work leaves the ground, travels the arc, and lands as a release. */
export function ReleaseArcMark({ size = 38 }: ReleaseArcMarkProps) {
  return (
    <svg
      aria-hidden="true"
      className="releasearc-mark"
      height={size}
      viewBox="0 0 48 48"
      width={size}
    >
      <rect fill="#c6f24e" height="48" rx="13" width="48" />
      <path
        d="M11 36A24 24 0 0 1 33 14.2"
        fill="none"
        stroke="#03201a"
        strokeLinecap="round"
        strokeWidth="5.5"
      />
      <path
        d="M22.5 36A13 13 0 0 1 34 25.4"
        fill="none"
        opacity="0.42"
        stroke="#03201a"
        strokeLinecap="round"
        strokeWidth="4.5"
      />
      <circle cx="35.5" cy="13.8" fill="#03201a" r="5.2" />
    </svg>
  );
}
