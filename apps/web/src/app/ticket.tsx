import { statusLabel } from "../features/tasks/task-filters.js";

/**
 * Every task is a ticket. Each stage it clears punches its own shape, so the
 * holes show how far the work has got. Shapes are drawn in a 24 by 24 box.
 */
export const punches = [
  { d: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z", label: "Plan" },
  { d: "M4.5 4.5h15v15h-15Z", label: "Build" },
  { d: "M12 1.8 22.2 12 12 22.2 1.8 12Z", label: "Review" },
  { d: "M8.5 3h7v5.5H21v7h-5.5V21h-7v-5.5H3v-7h5.5Z", label: "Checks" },
  { d: "M12 2.8 22 20.2H2Z", label: "Release" },
] as const;

interface Progress {
  /** How many stages have been cleared. */
  cleared: number;
  isStuck?: boolean;
  /** The stage being worked on now, if any. */
  now?: number;
}

const progressByStatus: Record<string, Progress> = {
  backlog: { cleared: 0 },
  blocked: { cleared: 1, isStuck: true, now: 1 },
  canceled: { cleared: 0 },
  changes_requested: { cleared: 2, isStuck: true, now: 2 },
  completed: { cleared: 5 },
  in_progress: { cleared: 1, now: 1 },
  in_review: { cleared: 2, now: 2 },
  planned: { cleared: 1 },
  ready_to_merge: { cleared: 4, now: 4 },
};

function progressFor(status: string): Progress {
  return progressByStatus[status] ?? { cleared: 1, now: 1 };
}

function punchState(index: number, { cleared, isStuck, now }: Progress) {
  if (index === now) return isStuck ? "stuck" : "now";
  return index < cleared ? "cleared" : "open";
}

function PunchPath({ index, state }: { index: number; state: string }) {
  return (
    <path
      className={`punch punch-${state}`}
      d={punches[index]?.d}
      strokeLinejoin="round"
    />
  );
}

/** One shape on its own, by stage number. */
export function PunchShape({
  index,
  size = 24,
  state = "cleared",
}: {
  index: number;
  size?: number;
  state?: "cleared" | "now" | "open" | "stuck";
}) {
  return (
    <svg aria-hidden="true" height={size} viewBox="0 0 24 24" width={size}>
      <PunchPath index={index} state={state} />
    </svg>
  );
}

/** The five punches in a row. */
export function PunchStrip({
  progress,
  size = 12,
}: {
  progress: Progress;
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      className="punch-strip"
      height={size}
      viewBox="0 0 140 24"
      width={(size * 140) / 24}
    >
      {punches.map(({ label }, index) => (
        <g key={label} transform={`translate(${index * 29})`}>
          <PunchPath index={index} state={punchState(index, progress)} />
        </g>
      ))}
    </svg>
  );
}

export function StatusPunches({
  size,
  status,
}: {
  size?: number;
  status: string;
}) {
  return (
    <PunchStrip progress={progressFor(status)} {...(size ? { size } : {})} />
  );
}

/** The single punch a status is waiting on or has just had. */
export function StatusPunch({ status }: { status: string }) {
  const progress = progressFor(status);
  const index = progress.now ?? Math.max(0, progress.cleared - 1);
  const state = punchState(index, progress);
  return (
    <PunchShape
      index={index}
      size={15}
      state={state as "cleared" | "now" | "open" | "stuck"}
    />
  );
}

export function StageLabel({
  label,
  status,
}: {
  label?: string | undefined;
  status: string;
}) {
  return (
    <span className="stage-label">
      <StatusPunches status={status} />
      {label ?? statusLabel(status)}
    </span>
  );
}

/** Fine crossing lines, like the engraving on a bank note or certificate. */
const engraving = Array.from({ length: 9 }, (_, line) => {
  const points = Array.from({ length: 60 }, (_, index) => {
    const x = -114 + index * 2.6;
    const swing = Math.sin(index / 7 + line * 0.7) * (30 - line * 1.6);
    return `${x.toFixed(1)} ${swing.toFixed(1)}`;
  });
  return `M${points.join("L")}`;
}).join("");

/** A ticket for use inside another drawing, centred on 0, 0. */
export function TicketDrawing({
  code,
  progress,
  title,
}: {
  code: string;
  progress: Progress;
  title: string;
}) {
  const stub = progress.now ?? Math.max(0, progress.cleared - 1);
  return (
    <g className="ticket-drawing">
      <path
        className="ticket-drawing-paper"
        d="M-114-50H46a6 6 0 0 0 12 0H114a4 4 0 0 1 4 4V46a4 4 0 0 1-4 4H58a6 6 0 0 0-12 0H-114a4 4 0 0 1-4-4V-46a4 4 0 0 1 4-4Z"
      />
      <path className="ticket-drawing-engraving" d={engraving} />
      <path className="ticket-drawing-tear" d="M52-38V38" />
      <text className="ticket-drawing-code" x="-104" y="-27">
        {code}
      </text>
      <text className="ticket-drawing-title" x="-104" y="-4">
        {title}
      </text>
      <path className="ticket-drawing-rule" d="M-98 27H8" />
      {punches.map(({ label }, index) => (
        <g
          key={label}
          transform={`translate(${-104 + index * 26} 20) scale(0.58)`}
        >
          <PunchPath index={index} state={punchState(index, progress)} />
        </g>
      ))}
      <g transform="translate(72 -30) scale(1.1)">
        <PunchPath index={stub} state={punchState(stub, progress)} />
      </g>
      <text className="ticket-drawing-stage" textAnchor="middle" x="85" y="24">
        {punches[stub]?.label}
      </text>
    </g>
  );
}
