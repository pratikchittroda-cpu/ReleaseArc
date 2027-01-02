import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link } from "react-router-dom";
import {
  ChevronDown,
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

import { NO_FILTER, useActivityFilter } from "./activity-filter.js";
import {
  canGroup,
  groupDeliveries,
  type DeliveryGroup,
} from "./delivery-groups.js";
import {
  deliveryRepository,
  type Delivery,
  PULL_REQUEST_STATES,
  type DeliveryFilter,
  type DeliveryKind,
  type DeliveryOptions,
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

// Several events usually share one row.
const PAGE_SIZE = 60;
const NO_OPTIONS: DeliveryOptions = { bases: [], branches: [], people: [] };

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

const SEARCH_DELAY_MS = 300;

function SearchFilter({
  onChange,
  value,
}: {
  onChange: (search: string | null) => void;
  value: string | null;
}) {
  const [text, setText] = useState(value ?? "");
  const submit = useRef(onChange);
  useEffect(() => {
    submit.current = onChange;
  });
  useEffect(() => setText(value ?? ""), [value]);
  useEffect(() => {
    const next = text.trim() || null;
    if (next === value) return undefined;
    const timer = setTimeout(() => submit.current(next), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text, value]);
  return (
    <input
      aria-label="Search by title or pull request number"
      className="pp-input delivery-search"
      maxLength={200}
      onChange={(event) => setText(event.target.value)}
      placeholder="Title or #number"
      type="search"
      value={text}
    />
  );
}

function ChoiceFilter({
  all,
  label,
  onChange,
  options,
  value,
}: {
  all: string;
  label: string;
  onChange: (value: string | null) => void;
  options: string[];
  value: string | null;
}) {
  // Keep the chosen value listed even when this kind has no events for it.
  const choices =
    value && !options.includes(value) ? [value, ...options] : options;
  return (
    <label>
      <span>{label}</span>
      <select
        className="pp-input"
        onChange={(event) => onChange(event.target.value || null)}
        value={value ?? ""}
      >
        <option value="">{all}</option>
        {choices.map((choice) => (
          <option key={choice} value={choice}>
            {choice}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ActivityFilters({
  onChange,
  options,
  value,
}: {
  onChange: (filter: DeliveryFilter) => void;
  options: DeliveryOptions;
  value: DeliveryFilter;
}) {
  const { kind, state } = value;
  const isPullRequest = kind === "pull_request";
  return (
    <div className="delivery-filter-bar">
      <KindFilter
        onChange={(nextKind) =>
          onChange({
            ...value,
            base: nextKind === "pull_request" ? value.base : null,
            kind: nextKind,
            state: nextKind === "pull_request" ? state : null,
          })
        }
        value={kind}
      />
      <div className="delivery-selects">
        <SearchFilter
          onChange={(search) => onChange({ ...value, search })}
          value={value.search}
        />
        {isPullRequest ? (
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
        {kind !== "release" || value.branch ? (
          <ChoiceFilter
            all="All branches"
            label={isPullRequest ? "From branch" : "Branch"}
            onChange={(branch) => onChange({ ...value, branch })}
            options={options.branches}
            value={value.branch}
          />
        ) : null}
        {isPullRequest ? (
          <ChoiceFilter
            all="All branches"
            label="Into branch"
            onChange={(base) => onChange({ ...value, base })}
            options={options.bases}
            value={value.base}
          />
        ) : null}
        <ChoiceFilter
          all="Everyone"
          label="Person"
          onChange={(person) => onChange({ ...value, person })}
          options={options.people}
          value={value.person}
        />
        <div className="delivery-dates">
          <label>
            <span>From date</span>
            <input
              className="pp-input"
              max={value.to ?? undefined}
              onChange={(event) =>
                onChange({ ...value, from: event.target.value || null })
              }
              type="date"
              value={value.from ?? ""}
            />
          </label>
          <label>
            <span>To date</span>
            <input
              className="pp-input"
              min={value.from ?? undefined}
              onChange={(event) =>
                onChange({ ...value, to: event.target.value || null })
              }
              type="date"
              value={value.to ?? ""}
            />
          </label>
        </div>
        {hasFilter(value) ? (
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

/** Whether anything besides the kind of event is filtered. */
function hasFilter(filter: DeliveryFilter) {
  return Object.entries(filter).some(
    ([key, value]) => key !== "kind" && value !== null,
  );
}

export function NoMatches() {
  return (
    <p className="muted delivery-empty">No activity matches these filters.</p>
  );
}

function DeliveryContent({
  children,
  delivery,
  occurredAt = delivery.occurredAt,
}: {
  children?: ReactNode;
  delivery: Delivery;
  occurredAt?: string;
}) {
  const Icon = kinds[delivery.kind].icon;
  return (
    <>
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
          {delivery.base ? (
            <span>
              into <code>{delivery.base}</code>
            </span>
          ) : null}
          {delivery.taskKeys.map((taskKey) => (
            <Link
              key={taskKey}
              to={`/app/tasks?q=${encodeURIComponent(taskKey)}`}
            >
              {taskKey}
            </Link>
          ))}
          {children}
        </span>
      </div>
      <Badge tone={delivery.tone}>{delivery.statusLabel}</Badge>
      <time dateTime={occurredAt} title={new Date(occurredAt).toLocaleString()}>
        {relativeTime(occurredAt)}
      </time>
    </>
  );
}

export function DeliveryList({
  deliveries,
  label = "GitHub activity",
}: {
  deliveries: Delivery[];
  label?: string;
}) {
  return (
    <ul aria-label={label} className="delivery-list">
      {deliveries.map((delivery) => (
        <li key={delivery.id}>
          <DeliveryContent delivery={delivery} />
        </li>
      ))}
    </ul>
  );
}

function DeliveryGroupItem({ group }: { group: DeliveryGroup }) {
  const [isOpen, setIsOpen] = useState(false);
  const { head, updates } = group;
  const newest = updates[0] ?? head;
  return (
    <li>
      <DeliveryContent delivery={head} occurredAt={newest.occurredAt}>
        {newest.id === head.id ? null : (
          <span className={`delivery-latest delivery-latest-${newest.tone}`}>
            Latest: {newest.title}, {newest.statusLabel.toLowerCase()}
          </span>
        )}
        {updates.length > 1 ? (
          <button
            aria-expanded={isOpen}
            className="delivery-toggle"
            onClick={() => setIsOpen((current) => !current)}
            type="button"
          >
            {isOpen ? "Hide" : "Show"} {updates.length} updates
            <ChevronDown aria-hidden="true" size={14} />
          </button>
        ) : null}
      </DeliveryContent>
      {isOpen && updates.length > 1 ? (
        <DeliveryList deliveries={updates} label={`Updates of ${head.title}`} />
      ) : null}
    </li>
  );
}

/** One row per pull request when the filter allows it, otherwise per event. */
export function FilteredDeliveries({
  deliveries,
  filter,
}: {
  deliveries: Delivery[];
  filter: DeliveryFilter;
}) {
  if (!canGroup(filter)) return <DeliveryList deliveries={deliveries} />;
  return (
    <ul aria-label="GitHub activity" className="delivery-list">
      {groupDeliveries(deliveries).map((group) => (
        <DeliveryGroupItem group={group} key={group.key} />
      ))}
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
  const [filter, setFilter] = useActivityFilter();
  const { kind } = filter;
  const [options, setOptions] = useState(NO_OPTIONS);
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
      const [page, nextConnection, nextOptions] = await Promise.all([
        repository.list(target, { ...filter, limit }),
        repository.connection(target),
        repository.options(target, kind),
      ]);
      if (requestId !== requestSequence.current) return;
      setDeliveries(page.deliveries);
      setHasMore(page.hasMore);
      setConnection(nextConnection);
      setOptions(nextOptions);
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
  }, [filter, kind, limit, organizationId, projectId, repository]);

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
          options={options}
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
          <FilteredDeliveries deliveries={deliveries} filter={filter} />
        ) : hasFilter(filter) ? (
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
