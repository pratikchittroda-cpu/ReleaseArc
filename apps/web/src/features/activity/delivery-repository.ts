import type { SupabaseClient } from "@supabase/supabase-js";

import { supabase } from "../../app/auth-client.js";

export const DELIVERY_KINDS = [
  "pull_request",
  "review",
  "check_run",
  "commit",
  "deployment",
  "release",
  "branch",
] as const;

export type DeliveryKind = (typeof DELIVERY_KINDS)[number];
export type DeliveryTone = "accent" | "danger" | "neutral" | "success";

export interface DeliveryScope {
  organizationId: string;
  projectId: string;
}

export interface DeliveryRow {
  action: string;
  actor_login: string | null;
  id: string;
  kind: string;
  metadata: Record<string, unknown> | null;
  occurred_at: string;
  ref: string | null;
  repository_id?: string;
  status: string | null;
  task_keys: string[] | null;
  url: string | null;
}

export interface Delivery {
  actor: string | null;
  /** Who opened the pull request. Unknown for other kinds. */
  author: string | null;
  /** The branch that a pull request merges into. */
  base: string | null;
  id: string;
  kind: DeliveryKind;
  /** The pull request number, also set for its reviews. */
  number: string | null;
  occurredAt: string;
  /** Same for every event of one pull request; null for other kinds. */
  pullRequestKey: string | null;
  ref: string | null;
  repositoryId: string;
  status: string;
  statusLabel: string;
  taskKeys: string[];
  title: string;
  tone: DeliveryTone;
  url: string | null;
}

export const PULL_REQUEST_STATES = [
  "merged",
  "not_merged",
  "open",
  "closed",
] as const;

export type PullRequestState = (typeof PULL_REQUEST_STATES)[number];

export interface DeliveryFilter {
  /** Applies to pull requests only. */
  base: string | null;
  branch: string | null;
  /** First day to include, as YYYY-MM-DD in the reader's time zone. */
  from: string | null;
  kind: DeliveryKind | null;
  person: string | null;
  /** Part of a title, or a pull request number. */
  search: string | null;
  /** Applies to pull requests only. */
  state: PullRequestState | null;
  /** Last day to include. */
  to: string | null;
}

/** Values seen in recent activity, newest first. */
export interface DeliveryOptions {
  bases: string[];
  branches: string[];
  people: string[];
}

export interface DeliveryPage {
  deliveries: Delivery[];
  hasMore: boolean;
}

export interface GithubConnection {
  connected: boolean;
  needsReconnect: boolean;
}

export interface DeliveryRepository {
  connection: (scope: DeliveryScope) => Promise<GithubConnection>;
  list: (
    scope: DeliveryScope,
    options: DeliveryFilter & { limit: number },
  ) => Promise<DeliveryPage>;
  options: (
    scope: DeliveryScope,
    kind: DeliveryKind | null,
  ) => Promise<DeliveryOptions>;
}

// The API returns at most 1,000 rows for one request.
const MAX_ROWS = 1_000;

const failedStatuses = new Set([
  "action_required",
  "cancelled",
  "changes_requested",
  "error",
  "failed",
  "failure",
  "timed_out",
]);
const successfulStatuses = new Set([
  "approved",
  "merged",
  "published",
  "released",
  "success",
]);
const activeStatuses = new Set([
  "in_progress",
  "open",
  "pending",
  "queued",
  "waiting",
]);

function isDeliveryKind(value: string): value is DeliveryKind {
  return (DELIVERY_KINDS as readonly string[]).includes(value);
}

export function deliveryTone(status: string): DeliveryTone {
  if (failedStatuses.has(status)) return "danger";
  if (successfulStatuses.has(status)) return "success";
  if (activeStatuses.has(status)) return "accent";
  return "neutral";
}

function deliveryTitle(kind: DeliveryKind, row: DeliveryRow, ref: string) {
  const value = (key: string) => {
    const candidate = row.metadata?.[key];
    return typeof candidate === "string" || typeof candidate === "number"
      ? String(candidate)
      : "";
  };
  const title = value("title");
  const number = value("number");
  switch (kind) {
    case "pull_request":
      return [number ? `#${number}` : "Pull request", title]
        .filter(Boolean)
        .join(" ");
    case "review":
      return ["Review on", number ? `#${number}` : "a pull request", title]
        .filter(Boolean)
        .join(" ");
    case "check_run":
      return value("name") || "CI check";
    case "commit":
      return title || "Commit pushed";
    case "deployment":
      return `${value("provider") === "vercel" ? "Vercel deployment" : "Deployment"} to ${value("environment") || "an environment"}`;
    case "release":
      return title || (ref ? `Release ${ref}` : "Release");
    case "branch":
      return ref ? `Branch ${ref}` : "Branch";
  }
}

export function deliveryFromRow(row: DeliveryRow): Delivery | null {
  if (!isDeliveryKind(row.kind)) return null;
  const ref = row.ref?.replace(/^refs\/(heads|tags)\//u, "") ?? null;
  const text = (key: string) => {
    const value = row.metadata?.[key];
    return typeof value === "string" && value ? value : null;
  };
  const number =
    typeof row.metadata?.number === "number" ||
    typeof row.metadata?.number === "string"
      ? String(row.metadata.number)
      : null;
  const repositoryId = row.repository_id ?? "";
  const status = (row.status ?? row.action).toLowerCase();
  const label = status.replaceAll("_", " ");
  return {
    actor: row.actor_login,
    author: text("author"),
    base: text("base"),
    id: row.id,
    kind: row.kind,
    number,
    occurredAt: row.occurred_at,
    pullRequestKey:
      row.kind === "pull_request" && number !== null
        ? `${repositoryId}#${number}`
        : null,
    ref,
    repositoryId,
    status,
    statusLabel: `${label.slice(0, 1).toUpperCase()}${label.slice(1)}`,
    taskKeys: row.task_keys ?? [],
    title: deliveryTitle(row.kind, row, ref ?? ""),
    tone: deliveryTone(status),
    // Deployment URLs are chosen by third parties, so allow web links only.
    url: row.url && /^https?:\/\//iu.test(row.url) ? row.url : null,
  };
}

function matchesState(status: string, state: PullRequestState) {
  switch (state) {
    case "merged":
    case "closed":
      return status === state;
    case "not_merged":
      return status !== "merged";
    case "open":
      return status !== "merged" && status !== "closed";
  }
}

/**
 * Every webhook adds an event, so a merged pull request still has an older
 * "open" one. Compare only the newest event of each pull request.
 * Expects deliveries sorted newest first.
 */
export function pullRequestsInState(
  deliveries: Delivery[],
  state: PullRequestState,
) {
  const seen = new Set<string>();
  return deliveries.filter(({ pullRequestKey, status }) => {
    if (!pullRequestKey || seen.has(pullRequestKey)) return false;
    seen.add(pullRequestKey);
    return matchesState(status, state);
  });
}

/** "18" and "#18" mean a pull request number. Other text is part of a title. */
function searchNumber(search: string) {
  return /^#?(\d+)$/u.exec(search.trim())?.[1] ?? null;
}

/** The start of a day in the reader's time zone, or of the day after it. */
function startOfDay(day: string, daysLater = 0) {
  const date = new Date(`${day}T00:00:00`);
  date.setDate(date.getDate() + daysLater);
  return date;
}

/** Applies every filter to deliveries that are sorted newest first. */
export function filterDeliveries(
  deliveries: Delivery[],
  filter: DeliveryFilter,
) {
  const { base, branch, from, kind, person, search, state, to } = filter;
  const onBranch = branch
    ? deliveries.filter(({ ref }) => ref === branch)
    : deliveries;
  const candidates = state
    ? pullRequestsInState(onBranch, state)
    : onBranch.filter((delivery) => !kind || delivery.kind === kind);
  const number = search ? searchNumber(search) : null;
  return candidates.filter((delivery) => {
    const time = Date.parse(delivery.occurredAt);
    return (
      (!base || delivery.base === base) &&
      (!person ||
        delivery.actor === person ||
        // One row stands for the whole pull request here.
        (state !== null && delivery.author === person)) &&
      (!search ||
        (number
          ? delivery.number === number
          : delivery.title
              .toLowerCase()
              .includes(search.trim().toLowerCase()))) &&
      (!from || time >= startOfDay(from).getTime()) &&
      (!to || time < startOfDay(to, 1).getTime())
    );
  });
}

/** Releases use tags, and some deployments name a commit instead of a branch. */
export function branchNames(rows: Array<Pick<DeliveryRow, "kind" | "ref">>) {
  const names = rows.flatMap(({ kind, ref }) =>
    !ref ||
    kind === "release" ||
    ref.startsWith("refs/tags/") ||
    /^[0-9a-f]{40}$/u.test(ref)
      ? []
      : [ref.replace(/^refs\/heads\//u, "")],
  );
  return [...new Set(names)];
}

function unique(values: Array<string | null>) {
  return [...new Set(values.filter((value) => value !== null))];
}

export function createDeliveryRepository(
  client: SupabaseClient = supabase,
): DeliveryRepository {
  return {
    async options({ organizationId, projectId }, kind) {
      let query = client
        .from("delivery_objects")
        .select("kind, ref, actor_login, base:metadata->>base")
        .eq("organization_id", organizationId)
        .eq("project_id", projectId);
      if (kind) query = query.eq("kind", kind);
      const { data, error } = await query
        .order("occurred_at", { ascending: false })
        .limit(MAX_ROWS);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as unknown as Array<
        Pick<DeliveryRow, "actor_login" | "kind" | "ref"> & {
          base: string | null;
        }
      >;
      return {
        bases: unique(rows.map(({ base }) => base)),
        branches: branchNames(rows),
        people: unique(rows.map(({ actor_login }) => actor_login)),
      };
    },
    async connection({ organizationId, projectId }) {
      const { data, error } = await client
        .from("repositories")
        .select("github_repository_id")
        .eq("organization_id", organizationId)
        .eq("project_id", projectId)
        .eq("provider", "github");
      if (error) throw new Error(error.message);
      const rows = data ?? [];
      return {
        connected: rows.length > 0,
        needsReconnect: rows.some((row) => row.github_repository_id === null),
      };
    },
    async list({ organizationId, projectId }, { limit, ...filter }) {
      const { base, branch, from, kind, person, search, state, to } = filter;
      let query = client
        .from("delivery_objects")
        .select(
          "id, kind, action, actor_login, ref, repository_id, status, url, task_keys, metadata, occurred_at",
        )
        .eq("organization_id", organizationId)
        .eq("project_id", projectId);
      if (state) query = query.eq("kind", "pull_request");
      else if (kind) query = query.eq("kind", kind);
      // Pushes are stored with the full ref, other events with the short name.
      if (branch) query = query.in("ref", [branch, `refs/heads/${branch}`]);
      // A pull request's status comes from all its events, so the other
      // filters are applied to its newest one afterwards.
      if (!state) {
        if (base) query = query.eq("metadata->>base", base);
        if (person) query = query.eq("actor_login", person);
        if (from) {
          query = query.gte("occurred_at", startOfDay(from).toISOString());
        }
        if (to)
          query = query.lt("occurred_at", startOfDay(to, 1).toISOString());
        const number = search ? searchNumber(search) : null;
        if (number) query = query.eq("metadata->>number", number);
        else if (search) {
          const literal = search.trim().replace(/[\\%_]/gu, "\\$&");
          query = query.ilike("metadata->>title", `%${literal}%`);
        }
      }
      const { data, error } = await query
        .order("occurred_at", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(state ? MAX_ROWS : limit + 1);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as DeliveryRow[];
      if (state) {
        const pullRequests = filterDeliveries(
          rows.map(deliveryFromRow).filter((delivery) => delivery !== null),
          filter,
        );
        return {
          deliveries: pullRequests.slice(0, limit),
          hasMore: pullRequests.length > limit,
        };
      }
      return {
        deliveries: rows
          .slice(0, limit)
          .map(deliveryFromRow)
          .filter((delivery) => delivery !== null),
        hasMore: rows.length > limit,
      };
    },
  };
}

export const deliveryRepository = createDeliveryRepository();
