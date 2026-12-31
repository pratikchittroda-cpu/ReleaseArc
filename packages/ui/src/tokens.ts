export type StatusTone =
  | "accent"
  | "danger"
  | "neutral"
  | "success"
  | "warning";

export const designTokens = {
  colors: {
    accent: "#167058",
    danger: "#c93b1d",
    neutral: "#52665f",
    success: "#4c7411",
    warning: "#7a4d00",
  },
  radii: {
    card: "1.25rem",
    control: "0.65rem",
    pill: "999px",
  },
} as const;

export const statusTokens = {
  backlog: { label: "Backlog", tone: "neutral" },
  blocked: { label: "Blocked", tone: "danger" },
  canceled: { label: "Canceled", tone: "neutral" },
  changes_requested: { label: "Changes requested", tone: "warning" },
  completed: { label: "Completed", tone: "success" },
  in_progress: { label: "In progress", tone: "accent" },
  in_review: { label: "In review", tone: "warning" },
  planned: { label: "Planned", tone: "neutral" },
  ready_to_merge: { label: "Ready to merge", tone: "success" },
} as const satisfies Record<string, { label: string; tone: StatusTone }>;

export type TaskStatus = keyof typeof statusTokens;

export const priorityTokens = {
  high: { label: "High", tone: "danger" },
  low: { label: "Low", tone: "neutral" },
  medium: { label: "Medium", tone: "warning" },
  urgent: { label: "Urgent", tone: "danger" },
} as const satisfies Record<string, { label: string; tone: StatusTone }>;

export type TaskPriority = keyof typeof priorityTokens;
