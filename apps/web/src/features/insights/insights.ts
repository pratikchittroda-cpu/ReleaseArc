import type { DeliveryRow } from "../activity/delivery-repository.js";

export type InsightRow = Pick<
  DeliveryRow,
  | "action"
  | "actor_login"
  | "kind"
  | "metadata"
  | "occurred_at"
  | "ref"
  | "repository_id"
  | "status"
  | "url"
>;

export interface PullRequestTime {
  key: string;
  ms: number;
  title: string;
  url: string | null;
}

export type StageId = "build" | "review" | "waiting";

export interface Stage {
  /** How many pull requests have both times that this stage needs. */
  count: number;
  id: StageId;
  longest: PullRequestTime | null;
  /** The middle value, so one unusual pull request does not change it. */
  typicalMs: number | null;
}

export interface Comparison {
  current: number;
  previous: number;
}

export interface Insights {
  checks: { count: number; typicalMs: number | null };
  /** Merged in the last 30 days. */
  mergedCount: number;
  stages: Stage[];
  week: {
    merged: Comparison;
    openToMergeMs: { current: number | null; previous: number | null };
    releases: Comparison;
    shipped: Array<PullRequestTime & { mergedAt: number }>;
    waitedLongest: Array<PullRequestTime & { isWaiting: boolean }>;
  };
  withoutReview: number;
}

const DAY_MS = 86_400_000;
export const INSIGHT_DAYS = 30;
/** Work on a pull request can start long before it is merged. */
export const HISTORY_DAYS = 90;
const LONGEST_SHOWN = 3;

interface PullRequest {
  author: string | null;
  branch: string;
  closed: boolean;
  draft: boolean;
  firstReviewAt: number | null;
  key: string;
  mergedAt: number | null;
  openedAt: number;
  readyAt: number;
  title: string;
  url: string | null;
}

function textAt(row: InsightRow, key: string) {
  const value = row.metadata?.[key];
  return typeof value === "string" && value ? value : null;
}

function timeAt(row: InsightRow, key: string) {
  const time = Date.parse(textAt(row, key) ?? "");
  return Number.isNaN(time) ? null : time;
}

const occurred = (row: InsightRow) => Date.parse(row.occurred_at);
const branchOf = (row: InsightRow) =>
  `${row.repository_id ?? ""}|${row.ref?.replace(/^refs\/heads\//u, "") ?? ""}`;

function pullRequestKey(row: InsightRow) {
  const number = row.metadata?.number;
  return typeof number === "number" || typeof number === "string"
    ? `${row.repository_id ?? ""}#${number}`
    : null;
}

export function median(values: number[]) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function readPullRequests(rows: InsightRow[]) {
  const events = new Map<string, InsightRow[]>();
  const reviews = new Map<string, InsightRow[]>();
  for (const row of rows) {
    const key = pullRequestKey(row);
    const target =
      row.kind === "pull_request"
        ? events
        : row.kind === "review"
          ? reviews
          : null;
    if (!key || !target) continue;
    target.set(key, [...(target.get(key) ?? []), row]);
  }

  return [...events].map(([key, unsorted]): PullRequest => {
    const history = unsorted.sort(
      (left, right) => occurred(left) - occurred(right),
    );
    const first = history[0]!;
    const newest = history.at(-1)!;
    const known = <Value>(read: (row: InsightRow) => Value | null) =>
      history
        .map(read)
        .filter((value) => value !== null)
        .at(-1) ?? null;
    const mergedEvent = history.find(({ status }) => status === "merged");
    const mergedAt = mergedEvent
      ? (known((row) => timeAt(row, "merged_at")) ?? occurred(mergedEvent))
      : null;
    const openedAt =
      known((row) => timeAt(row, "created_at")) ?? occurred(first);
    const author =
      known((row) => textAt(row, "author")) ??
      history.find(({ action }) => action === "opened")?.actor_login ??
      null;
    const readyEvent = history
      .filter(
        (row) =>
          row.action === "ready_for_review" &&
          (mergedAt === null || occurred(row) <= mergedAt),
      )
      .at(-1);
    const reviewTimes = (reviews.get(key) ?? [])
      .filter(
        ({ actor_login }) =>
          actor_login !== author && !actor_login?.endsWith("[bot]"),
      )
      .map(occurred)
      // A review after the merge did not hold anything up.
      .filter((time) => mergedAt === null || time <= mergedAt);
    return {
      author,
      branch: branchOf(newest),
      closed: newest.status === "closed",
      draft: newest.metadata?.draft === true,
      firstReviewAt: reviewTimes.length > 0 ? Math.min(...reviewTimes) : null,
      key,
      mergedAt,
      openedAt,
      readyAt: readyEvent ? occurred(readyEvent) : openedAt,
      title: [`#${key.split("#")[1]}`, known((row) => textAt(row, "title"))]
        .filter(Boolean)
        .join(" "),
      url: newest.url && /^https?:\/\//iu.test(newest.url) ? newest.url : null,
    };
  });
}

/** The first commit on the branch since its previous pull request merged. */
function startOfWork(
  pullRequest: PullRequest,
  commits: Map<string, number[]>,
  all: PullRequest[],
) {
  const previousMerge = Math.max(
    0,
    ...all
      .filter(
        ({ branch, key, mergedAt }) =>
          key !== pullRequest.key &&
          branch === pullRequest.branch &&
          mergedAt !== null &&
          mergedAt < pullRequest.openedAt,
      )
      .map(({ mergedAt }) => mergedAt!),
  );
  const times = (commits.get(pullRequest.branch) ?? []).filter(
    (time) => time > previousMerge && time <= pullRequest.openedAt,
  );
  return times.length > 0 ? Math.min(...times) : null;
}

/** Measures the work only. It never compares or names people. */
export function buildInsights(rows: InsightRow[], now = Date.now()): Insights {
  const pullRequests = readPullRequests(rows);
  const commits = new Map<string, number[]>();
  for (const row of rows) {
    if (row.kind !== "commit") continue;
    const branch = branchOf(row);
    commits.set(branch, [
      ...(commits.get(branch) ?? []),
      timeAt(row, "committed_at") ?? occurred(row),
    ]);
  }
  const daysAgo = (days: number) => now - days * DAY_MS;
  const within = (time: number, from: number, to: number) =>
    time > daysAgo(from) && time <= daysAgo(to);
  const mergedBetween = (from: number, to: number) =>
    pullRequests.filter(
      ({ mergedAt }) => mergedAt !== null && within(mergedAt, from, to),
    );

  const recent = mergedBetween(INSIGHT_DAYS, 0);
  const stage = (
    id: StageId,
    measure: (pullRequest: PullRequest) => number | null,
  ): Stage => {
    const times = recent.flatMap((pullRequest) => {
      const ms = measure(pullRequest);
      return ms === null
        ? []
        : [
            {
              key: pullRequest.key,
              ms: Math.max(0, ms),
              title: pullRequest.title,
              url: pullRequest.url,
            },
          ];
    });
    return {
      count: times.length,
      id,
      longest: times.reduce<PullRequestTime | null>(
        (longest, time) => (!longest || time.ms > longest.ms ? time : longest),
        null,
      ),
      typicalMs: median(times.map(({ ms }) => ms)),
    };
  };

  const checkTimes = rows.flatMap((row) => {
    if (row.kind !== "check_run") return [];
    const startedAt = timeAt(row, "started_at");
    const completedAt = timeAt(row, "completed_at");
    return startedAt !== null &&
      completedAt !== null &&
      completedAt >= startedAt &&
      within(completedAt, INSIGHT_DAYS, 0)
      ? [completedAt - startedAt]
      : [];
  });

  const releasesBetween = (from: number, to: number) =>
    new Set(
      rows
        .filter(
          (row) => row.kind === "release" && within(occurred(row), from, to),
        )
        .map((row) => `${row.repository_id ?? ""}|${row.ref ?? row.url ?? ""}`),
    ).size;
  const openToMerge = (items: PullRequest[]) =>
    median(items.map(({ mergedAt, openedAt }) => mergedAt! - openedAt));
  const thisWeek = mergedBetween(7, 0);
  const lastWeek = mergedBetween(14, 7);

  const waits = pullRequests.flatMap((pullRequest) => {
    const { closed, draft, firstReviewAt, key, mergedAt, readyAt, title, url } =
      pullRequest;
    const isWaiting =
      firstReviewAt === null && mergedAt === null && !closed && !draft;
    const end = isWaiting ? now : firstReviewAt;
    if (end === null || (!isWaiting && !within(end, 7, 0))) return [];
    return [{ isWaiting, key, ms: Math.max(0, end - readyAt), title, url }];
  });

  return {
    checks: { count: checkTimes.length, typicalMs: median(checkTimes) },
    mergedCount: recent.length,
    stages: [
      stage("build", (pullRequest) => {
        const start = startOfWork(pullRequest, commits, pullRequests);
        return start === null ? null : pullRequest.readyAt - start;
      }),
      stage("waiting", ({ firstReviewAt, readyAt }) =>
        firstReviewAt === null ? null : firstReviewAt - readyAt,
      ),
      stage("review", ({ firstReviewAt, mergedAt, readyAt }) =>
        firstReviewAt === null
          ? null
          : mergedAt! - Math.max(firstReviewAt, readyAt),
      ),
    ],
    week: {
      merged: { current: thisWeek.length, previous: lastWeek.length },
      openToMergeMs: {
        current: openToMerge(thisWeek),
        previous: openToMerge(lastWeek),
      },
      releases: {
        current: releasesBetween(7, 0),
        previous: releasesBetween(14, 7),
      },
      shipped: thisWeek
        .map(({ key, mergedAt, openedAt, title, url }) => ({
          key,
          mergedAt: mergedAt!,
          ms: mergedAt! - openedAt,
          title,
          url,
        }))
        .sort((left, right) => right.mergedAt - left.mergedAt),
      waitedLongest: waits
        .sort((left, right) => right.ms - left.ms)
        .slice(0, LONGEST_SHOWN),
    },
    withoutReview: recent.filter(({ firstReviewAt }) => firstReviewAt === null)
      .length,
  };
}

export function formatDuration(ms: number) {
  const minutes = ms / 60_000;
  if (minutes < 1) return "under 1 min";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = minutes / 60;
  const short = (value: number) =>
    value < 10
      ? String(Math.round(value * 10) / 10)
      : String(Math.round(value));
  if (hours < 48) {
    return `${short(hours)} ${short(hours) === "1" ? "hour" : "hours"}`;
  }
  return `${short(hours / 24)} days`;
}
