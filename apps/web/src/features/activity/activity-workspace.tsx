import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  CircleCheck,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  MessageSquareText,
  RefreshCw,
  Rocket,
  Tag,
  type LucideIcon,
} from "lucide-react";
import { Badge, Button } from "@releasearc/ui";

import {
  deliveryRepository,
  type Delivery,
  PULL_REQUEST_STATES,
  type DeliveryFilter,
  type DeliveryKind,
  type DeliveryRepository,
  type DeliveryScope,
  type GithubConnection,
  type PullRequestState,
} from "./delivery-repository.js";
import {
  subscribeToProject,
  type ProjectRealtimeState,
  type SubscribeToProject,
} from "./project-realtime.js";

const PAGE_SIZE = 30;

const kinds: Record<DeliveryKind, { icon: LucideIcon; label: string }> = {
  pull_request: { icon: GitPullRequest, label: "Pull requests" },
  review: { icon: MessageSquareText, label: "Reviews" },
  check_run: { icon: CircleCheck, label: "CI checks" },
  commit: { icon: GitCommitHorizontal, label: "Commits" },
  deployment: { icon: Rocket, label: "Deployments" },
  release: { icon: Tag, label: "Releases" },
  branch: { icon: GitBranch, label: "Branches" },
};

const filters: Array<DeliveryKind | null> = [
  null,
  "pull_request",
  "review",
  "check_run",
  "commit",
  "deployment",
  "release",
];

const stateLabels: Record<PullRequestState, string> = {
  merged: "Merged",
  not_merged: "Not merged",
  open: "Open",
  closed: "Closed without merging",
};

export const NO_FILTER: DeliveryFilter = {
  branch: null,
  kind: null,
  state: null,
};

const liveLabels: Record<ProjectRealtimeState, string> = {
  connecting: "Connecting…",
  live: "Live",
  offline: "Reconnecting, checking every 30 seconds",
};

export function relativeTime(timestamp: string, now = Date.now()) {
  const elapsed = Math.max(0, now - Date.parse(timestamp));
  if (Number.isNaN(elapsed)) return "recently";
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function KindFilter({
  onChange,
  value,
}: {
  onChange: (kind: DeliveryKind | null) => void;
  value: DeliveryKind | null;
}) {
  return (
    <div aria-label="Filter activity" className="delivery-filters" role="group">
      {filters.map((kind) => (
        <button
          aria-pressed={value === kind}
          key={kind ?? "all"}
          onClick={() => onChange(kind)}
          type="button"
        >
          {kind ? kinds[kind].label : "All"}
        </button>
      ))}
    </div>
  );
}

export function ActivityFilters({
  branches,
  onChange,
  value,
}: {
  branches: string[];
  onChange: (filter: DeliveryFilter) => void;
  value: DeliveryFilter;
}) {
  const { branch, kind, state } = value;
  // Keep the chosen branch listed even when this kind has no events on it.
  const options =
    branch && !branches.includes(branch) ? [branch, ...branches] : branches;
  return (
    <div className="delivery-filter-bar">
      <KindFilter
        onChange={(nextKind) =>
          onChange({
            branch,
            kind: nextKind,
            state: nextKind === "pull_request" ? state : null,
          })
        }
        value={kind}
      />
      <div className="delivery-selects">
        {kind === "pull_request" ? (
          <label>
            <span>Status</span>
            <select
              className="pp-input"
              onChange={(event) =>
                onChange({
                  ...value,
                  state: (event.target.value ||
                    null) as PullRequestState | null,
                })
              }
              value={state ?? ""}
            >
              <option value="">All updates</option>
              {PULL_REQUEST_STATES.map((option) => (
                <option key={option} value={option}>
                  {stateLabels[option]}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {kind !== "release" || branch ? (
          <label>
            <span>{kind === "pull_request" ? "From branch" : "Branch"}</span>
            <select
              className="pp-input"
              onChange={(event) =>
                onChange({ ...value, branch: event.target.value || null })
              }
              value={branch ?? ""}
            >
              <option value="">All branches</option>
              {options.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {branch || state ? (
          <Button
            onClick={() => onChange({ ...NO_FILTER, kind })}
            size="sm"
            variant="ghost"
          >
            Clear filters
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function NoMatches() {
  return (
    <p className="muted delivery-empty">No activity matches these filters.</p>
  );
}

export function DeliveryList({ deliveries }: { deliveries: Delivery[] }) {
  return (
    <ul aria-label="GitHub activity" className="delivery-list">
      {deliveries.map((delivery) => {
        const Icon = kinds[delivery.kind].icon;
        return (
          <li key={delivery.id}>
            <span
              aria-hidden="true"
              className={`delivery-icon delivery-icon-${delivery.tone}`}
            >
              <Icon size={17} strokeWidth={2} />
            </span>
            <div className="delivery-copy">
              {delivery.url ? (
                <a href={delivery.url} rel="noreferrer" target="_blank">
                  {delivery.title}
                </a>
              ) : (
                <strong>{delivery.title}</strong>
              )}
              <span className="delivery-meta">
                {delivery.actor ? <span>{delivery.actor}</span> : null}
                {delivery.ref ? <code>{delivery.ref}</code> : null}
                {delivery.taskKeys.map((taskKey) => (
                  <Link
                    key={taskKey}
                    to={`/app/tasks?q=${encodeURIComponent(taskKey)}`}
                  >
                    {taskKey}
                  </Link>
                ))}
              </span>
            </div>
            <Badge tone={delivery.tone}>{delivery.statusLabel}</Badge>
            <time
              dateTime={delivery.occurredAt}
              title={new Date(delivery.occurredAt).toLocaleString()}
            >
              {relativeTime(delivery.occurredAt)}
            </time>
          </li>
        );
      })}
    </ul>
  );
}

function EmptyActivity({
  connection,
  kind,
}: {
  connection: GithubConnection | null;
  kind: DeliveryKind | null;
}) {
  if (kind) {
    return (
      <p className="muted delivery-empty">
        No {kinds[kind].label.toLowerCase()} received yet.
      </p>
    );
  }
  if (connection?.connected) {
    return (
      <div className="delivery-empty">
        <h3>Waiting for the first GitHub event</h3>
        <p className="muted">
          Push a commit or open a pull request and it will appear here.
        </p>
      </div>
    );
  }
  return (
    <div className="delivery-empty">
      <h3>Connect a GitHub repository</h3>
      <p className="muted">
        Pull requests, reviews, CI checks, deployments and releases will appear
        here as they happen.
      </p>
      <Link className="button button-primary" to="/app/projects">
        Go to Projects
      </Link>
    </div>
  );
}

export function ActivityWorkspace({
  repository = deliveryRepository,
  scope,
  subscribe = subscribeToProject,
}: {
  repository?: DeliveryRepository;
  scope: DeliveryScope;
  subscribe?: SubscribeToProject;
}) {
  const { organizationId, projectId } = scope;
  const [filter, setFilter] = useState(NO_FILTER);
  const { branch, kind, state } = filter;
  const [branches, setBranches] = useState<string[]>([]);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [deliveries, setDeliveries] = useState<Delivery[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [connection, setConnection] = useState<GithubConnection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [live, setLive] = useState<ProjectRealtimeState>("connecting");
  const [, setTick] = useState(0);
  const requestSequence = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestSequence.current;
    const target = { organizationId, projectId };
    setIsLoading(true);
    try {
      const [page, nextConnection, nextBranches] = await Promise.all([
        repository.list(target, { branch, kind, limit, state }),
        repository.connection(target),
        repository.branches(target, kind),
      ]);
      if (requestId !== requestSequence.current) return;
      setDeliveries(page.deliveries);
      setHasMore(page.hasMore);
      setConnection(nextConnection);
      setBranches(nextBranches);
      setError(null);
    } catch (loadError) {
      if (requestId !== requestSequence.current) return;
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Could not load GitHub activity.",
      );
    } finally {
      if (requestId === requestSequence.current) setIsLoading(false);
    }
  }, [branch, kind, limit, organizationId, projectId, repository, state]);

  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
    void load();
    return () => {
      requestSequence.current += 1;
    };
  }, [load]);

  useEffect(
    () =>
      subscribe(projectId, ["delivery_objects"], {
        onChange: () => void loadRef.current(),
        onState: setLive,
      }),
    [projectId, subscribe],
  );

  useEffect(() => {
    const timer = setInterval(() => setTick((tick) => tick + 1), 60_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="delivery-workspace">
      <div className="delivery-toolbar">
        <ActivityFilters
          branches={branches}
          onChange={(nextFilter) => {
            setFilter(nextFilter);
            setLimit(PAGE_SIZE);
            setDeliveries(null);
          }}
          value={filter}
        />
        <div className="delivery-live">
          <span
            className={`delivery-live-state delivery-live-${live}`}
            role="status"
          >
            {liveLabels[live]}
          </span>
          <Button
            disabled={isLoading}
            onClick={() => void load()}
            size="sm"
            variant="secondary"
          >
            <RefreshCw aria-hidden="true" size={14} /> Refresh
          </Button>
        </div>
      </div>
      {connection?.needsReconnect ? (
        <p className="delivery-warning" role="status">
          A GitHub repository needs to be reconnected before new events can
          arrive. <Link to="/app/projects">Reconnect it in Projects</Link>
        </p>
      ) : null}
      {error ? (
        <p className="auth-error" role="alert">
          {error}
        </p>
      ) : null}
      <section className="activity-panel" aria-busy={isLoading}>
        {deliveries === null ? (
          error ? null : (
            <p className="muted delivery-empty">Loading activity…</p>
          )
        ) : deliveries.length > 0 ? (
          <DeliveryList deliveries={deliveries} />
        ) : branch || state ? (
          <NoMatches />
        ) : (
          <EmptyActivity connection={connection} kind={kind} />
        )}
        {hasMore ? (
          <div className="delivery-more">
            <Button
              disabled={isLoading}
              onClick={() => setLimit((current) => current + PAGE_SIZE)}
              size="sm"
              variant="secondary"
            >
              Show older activity
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
