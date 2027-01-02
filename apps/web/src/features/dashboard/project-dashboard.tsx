import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  GitPullRequest,
  MessageCircle,
  RefreshCw,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { DeliveryRisk } from "@releasearc/integrations";
import { Badge } from "@releasearc/ui";

import { ArcTicks } from "../../app/arc-ticks.js";
import { StatusPunches } from "../../app/ticket.js";
import {
  WaitingForReview,
  type WaitingPullRequest,
} from "./waiting-for-review.js";
import "./dashboard.css";

interface DashboardTask {
  id: string;
  status: string;
  taskNumber: number;
  title: string;
}

interface DashboardEvent {
  eventType: string;
  occurredAt: string;
  taskId: string;
}

export interface DashboardSnapshot {
  activeTaskCount: number;
  completedTaskCount: number;
  events: DashboardEvent[];
  inReviewTaskCount: number;
  risks: DeliveryRisk[];
  tasks: DashboardTask[];
  totalTaskCount: number;
  /** Missing when the list could not be loaded. */
  waitingForReview?: WaitingPullRequest[];
}

function formatEventType(eventType: string) {
  const words = eventType.split(/[._-]/u).filter(Boolean).join(" ");
  return `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`;
}

function eventIcon(eventType: string): LucideIcon {
  const normalized = eventType.toLowerCase();
  if (normalized.includes("review") || normalized.includes("pull")) {
    return GitPullRequest;
  }
  if (normalized.includes("comment") || normalized.includes("mention")) {
    return MessageCircle;
  }
  if (normalized.includes("status") || normalized.includes("move")) {
    return Activity;
  }
  return Zap;
}

function formatRelativeTime(timestamp: string) {
  const timestampMs = Date.parse(timestamp);
  if (Number.isNaN(timestampMs)) {
    return "recently";
  }

  const elapsedSeconds = Math.max(
    0,
    Math.floor((Date.now() - timestampMs) / 1000),
  );
  if (elapsedSeconds < 60) return "just now";
  const minutes = Math.floor(elapsedSeconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/** One mark per task, or a few each when there are not many tasks. */
function tickCount(total: number) {
  if (!total) return 60;
  return total > 72 ? 72 : total * Math.floor(72 / total);
}

/** Splits the arc between task states, leaving a small gap between them. */
function arcSegments(snapshot: DashboardSnapshot) {
  const inReview = Math.min(
    snapshot.inReviewTaskCount,
    snapshot.activeTaskCount,
  );
  const states = [
    { count: snapshot.completedTaskCount, id: "completed", label: "Completed" },
    { count: inReview, id: "review", label: "In review" },
    { count: snapshot.activeTaskCount - inReview, id: "open", label: "Open" },
  ];
  const total = snapshot.totalTaskCount;
  let start = 0;
  return states.map((state) => {
    const share = total ? state.count / total : 0;
    const segment = { ...state, share, start };
    start += share;
    return segment;
  });
}

function ReleaseArcGauge({ snapshot }: { snapshot: DashboardSnapshot }) {
  const [isDrawn, setIsDrawn] = useState(false);
  const segments = arcSegments(snapshot);
  const completion = snapshot.totalTaskCount
    ? Math.round((snapshot.completedTaskCount / snapshot.totalTaskCount) * 100)
    : null;

  useEffect(() => setIsDrawn(true), []);

  return (
    <div className="release-gauge">
      <svg
        aria-label={
          completion === null
            ? "Task completion: no data"
            : `Task completion: ${completion} percent. ${segments
                .map(({ count, label }) => `${label}: ${count}`)
                .join(", ")}.`
        }
        className={isDrawn ? "release-gauge-drawn" : undefined}
        fill="none"
        role="img"
        viewBox="0 0 380 204"
      >
        <ArcTicks
          classFor={(position) => {
            const segment = segments.find(
              ({ share, start }) =>
                position >= start && position < start + share,
            );
            return `release-gauge-tick release-gauge-${segment?.id ?? "none"}`;
          }}
          count={tickCount(snapshot.totalTaskCount)}
          cx={190}
          cy={194}
          length={34}
          rx={146}
        />
      </svg>
      <p aria-hidden="true" className="release-gauge-value">
        <strong>{completion === null ? "—" : `${completion}%`}</strong>
        <span>complete</span>
      </p>
    </div>
  );
}

function nextMove(snapshot: DashboardSnapshot, projectKey: string) {
  const risk = snapshot.risks[0];
  if (risk) {
    return {
      detail: `${projectKey}-${risk.taskNumber}: ${risk.reason} ${risk.nextMove}`,
      riskTaskId: risk.taskId,
      title: risk.title,
    };
  }
  if (!snapshot.totalTaskCount) {
    return {
      detail: "Add one clear task and this arc starts to fill in.",
      riskTaskId: null,
      title: "Create the first task.",
    };
  }
  return snapshot.inReviewTaskCount
    ? {
        detail: `${snapshot.inReviewTaskCount} in review. Finishing those moves the arc furthest.`,
        riskTaskId: null,
        title: "Nothing is stuck. Keep reviews moving.",
      }
    : {
        detail: "No blocked, unassigned or stale work in this project.",
        riskTaskId: null,
        title: "Nothing is stuck.",
      };
}

export function ProjectDashboard({
  isRefreshing = false,
  onRefresh,
  project,
  snapshot,
  taskPath,
}: {
  isRefreshing?: boolean;
  onRefresh?: () => void;
  project: { key: string; name: string };
  snapshot: DashboardSnapshot;
  taskPath: (taskId: string) => string;
}) {
  const taskById = new Map(snapshot.tasks.map((task) => [task.id, task]));
  const segments = arcSegments(snapshot);
  const move = nextMove(snapshot, project.key);
  const nextStatus = move.riskTaskId
    ? taskById.get(move.riskTaskId)?.status
    : undefined;
  const hasRisks = snapshot.risks.length > 0;

  return (
    <div className="dashboard">
      <header className="dashboard-heading">
        <div>
          <p className="eyebrow">{project.key}</p>
          <h1>{project.name}</h1>
        </div>
        <div className="project-actions">
          {onRefresh ? (
            <button
              className="button button-secondary dashboard-refresh"
              disabled={isRefreshing}
              onClick={onRefresh}
              type="button"
            >
              <RefreshCw
                aria-hidden="true"
                className={isRefreshing ? "dashboard-spin" : undefined}
                size={16}
              />
              {isRefreshing ? "Refreshing" : "Refresh"}
            </button>
          ) : null}
          <Link className="button button-secondary" to="/app/tasks">
            Open tasks <ArrowRight aria-hidden="true" size={17} />
          </Link>
        </div>
      </header>

      <section aria-label="Project progress" className="dashboard-hero">
        <ReleaseArcGauge snapshot={snapshot} />
        <div className="dashboard-hero-side">
          <div className="dashboard-next">
            <div className="dashboard-next-stub">
              <p>Do this next</p>
              {nextStatus ? (
                <StatusPunches size={15} status={nextStatus} />
              ) : null}
            </div>
            <div aria-hidden="true" className="ticket-tear" />
            <h2>{move.title}</h2>
            <p>{move.detail}</p>
            <Link
              className="button button-primary"
              to={move.riskTaskId ? taskPath(move.riskTaskId) : "/app/tasks"}
            >
              {move.riskTaskId ? "Open the task" : "Go to tasks"}
              <ArrowRight aria-hidden="true" size={17} />
            </Link>
          </div>
          <dl className="dashboard-counts">
            {segments.map(({ count, id, label }) => (
              <div key={id}>
                <dt>
                  <span
                    aria-hidden="true"
                    className={`dashboard-key dashboard-key-${id}`}
                  />
                  {label}
                </dt>
                <dd>{count}</dd>
              </div>
            ))}
            <div>
              <dt>All tasks</dt>
              <dd>{snapshot.totalTaskCount}</dd>
            </div>
          </dl>
        </div>
      </section>

      {snapshot.waitingForReview ? (
        <WaitingForReview pullRequests={snapshot.waitingForReview} />
      ) : null}

      <div className="dashboard-columns">
        <section aria-labelledby="risk-title" className="activity-panel">
          <div className="dashboard-panel-heading">
            <h2 id="risk-title">At risk</h2>
            {hasRisks ? (
              <Badge tone="danger">
                {snapshot.risks.length} need attention
              </Badge>
            ) : null}
          </div>
          {hasRisks ? (
            <ul className="dashboard-risks">
              {snapshot.risks.slice(0, 5).map((risk) => (
                <li key={risk.id}>
                  <Link to={taskPath(risk.taskId)}>
                    <span
                      aria-hidden="true"
                      className={`dashboard-icon dashboard-icon-${risk.severity}`}
                    >
                      <AlertTriangle size={17} />
                    </span>
                    <span className="dashboard-row-copy">
                      <strong>{risk.title}</strong>
                      <span>{risk.reason}</span>
                      <small>Next: {risk.nextMove}</small>
                    </span>
                    <span className="dashboard-row-meta">
                      <code>
                        {project.key}-{risk.taskNumber}
                      </code>
                      <span>{risk.severity} risk</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="dashboard-empty">
              <span aria-hidden="true" className="dashboard-icon">
                <CheckCircle2 size={18} />
              </span>
              <p>
                <strong>Nothing at risk</strong>
                <span>
                  Blocked work, unassigned priorities and stale reviews show up
                  here.
                </span>
              </p>
            </div>
          )}
        </section>

        <section
          aria-labelledby="recent-activity-title"
          className="activity-panel"
        >
          <div className="dashboard-panel-heading">
            <h2 id="recent-activity-title">Recent task changes</h2>
            <Link className="dashboard-text-link" to="/app/activity">
              GitHub activity <ArrowRight aria-hidden="true" size={15} />
            </Link>
          </div>
          {snapshot.events.length > 0 ? (
            <ul className="dashboard-events">
              {snapshot.events.map((event, index) => {
                const task = taskById.get(event.taskId);
                const Icon = eventIcon(event.eventType);
                return (
                  <li key={`${event.taskId}:${event.occurredAt}:${index}`}>
                    <span aria-hidden="true" className="dashboard-icon">
                      <Icon size={16} />
                    </span>
                    <span className="dashboard-row-copy">
                      <strong>{task?.title ?? "A task"}</strong>
                      <span>
                        {formatEventType(event.eventType) || "Changed"}
                        {task ? ` · ${project.key}-${task.taskNumber}` : ""}
                      </span>
                    </span>
                    <time dateTime={event.occurredAt}>
                      {formatRelativeTime(event.occurredAt)}
                    </time>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="dashboard-empty">
              <span aria-hidden="true" className="dashboard-icon">
                <Activity size={18} />
              </span>
              <p>
                <strong>No task changes yet</strong>
                <span>They appear here as your team updates tasks.</span>
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
