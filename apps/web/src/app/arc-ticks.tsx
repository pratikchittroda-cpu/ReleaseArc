interface ArcTicksProps {
  /** Class for one tick, given how far round the arc it sits (0 to 1). */
  classFor: (position: number, index: number) => string;
  count: number;
  cx: number;
  cy: number;
  length: number;
  rx: number;
  ry?: number;
}

const round = (value: number) => Math.round(value * 100) / 100;

/** The marks round a half dial, drawn from left to right. */
export function ArcTicks({
  classFor,
  count,
  cx,
  cy,
  length,
  rx,
  ry = rx,
}: ArcTicksProps) {
  return (
    <g>
      {Array.from({ length: count }, (_, index) => {
        const position = (index + 0.5) / count;
        const angle = Math.PI * (1 - position);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        return (
          <line
            className={classFor(position, index)}
            key={index}
            style={{ transitionDelay: `${Math.round(position * 180)}ms` }}
            x1={round(cx + rx * cos)}
            x2={round(cx + (rx + length) * cos)}
            y1={round(cy - ry * sin)}
            y2={round(cy - (ry + length) * sin)}
          />
        );
      })}
    </g>
  );
}
