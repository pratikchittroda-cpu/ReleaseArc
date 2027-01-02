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
  id: string;
  kind: DeliveryKind;
  occurredAt: string;
  /** Same for every event of one pull request; null for other kinds. */
  pullRequestKey: string | null;
  ref: string | null;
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
  branch: string | null;
  kind: DeliveryKind | null;
  /** Applies to pull requests only. */
  state: PullRequestState | null;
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
  /** Branch names seen in recent activity, newest first. */
  branches: (
    scope: DeliveryScope,
    kind: DeliveryKind | null,
  ) => Promise<string[]>;
  connection: (scope: DeliveryScope) => Promise<GithubConnection>;
  list: (
    scope: DeliveryScope,
    options: DeliveryFilter & { limit: number },
  ) => Promise<DeliveryPage>;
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
  const number = row.metadata?.number;
  const status = (row.status ?? row.action).toLowerCase();
  const label = status.replaceAll("_", " ");
  return {
    actor: row.actor_login,
    id: row.id,
    kind: row.kind,
    occurredAt: row.occurred_at,
    pullRequestKey:
      row.kind === "pull_request" && number !== undefined
        ? `${row.repository_id ?? ""}#${String(number)}`
        : null,
    ref,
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

export function createDeliveryRepository(
  client: SupabaseClient = supabase,
): DeliveryRepository {
  return {
    async branches({ organizationId, projectId }, kind) {
      let query = client
        .from("delivery_objects")
        .select("kind, ref")
        .eq("organization_id", organizationId)
        .eq("project_id", projectId)
        .not("ref", "is", null);
      if (kind) query = query.eq("kind", kind);
      const { data, error } = await query
        .order("occurred_at", { ascending: false })
        .limit(MAX_ROWS);
      if (error) throw new Error(error.message);
      return branchNames(data ?? []);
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
    async list({ organizationId, projectId }, { branch, kind, limit, state }) {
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
      const { data, error } = await query
        .order("occurred_at", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(state ? MAX_ROWS : limit + 1);
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as DeliveryRow[];
      if (state) {
        const pullRequests = pullRequestsInState(
          rows.map(deliveryFromRow).filter((delivery) => delivery !== null),
          state,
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
