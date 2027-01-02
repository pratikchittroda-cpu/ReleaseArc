import {
  isRecord,
  normalizeEvent,
  numberAt,
  recordAt,
  type JsonRecord,
  type NormalizedEvent,
} from "../github-webhook/normalize.ts";

// Enough to fill the activity feed without slowing the connection down.
const PULL_REQUESTS = 50;
const DETAILED_PULL_REQUESTS = 20;
const COMMITS = 50;
const RELEASES = 20;
const PARALLEL_REQUESTS = 10;
const URLS_PER_QUERY = 40;

/** Reads a GitHub list. Returns an empty list when GitHub refuses it. */
export type ReadGithubList = (path: string) => Promise<JsonRecord[]>;

export interface ExistingDelivery {
  id: string;
  kind: string;
  metadata: JsonRecord | null;
  status: string | null;
  url: string | null;
}

function text(value: unknown) {
  return typeof value === "string" && value ? value : undefined;
}

function loginOf(value: JsonRecord, key: string) {
  return text(recordAt(value, key)?.login);
}

/**
 * Builds history from the same rules as live webhooks. The "imported" action
 * keeps old events from sending alerts or moving tasks.
 */
function imported(
  eventName: string,
  payload: JsonRecord,
  suffix = "",
): NormalizedEvent[] {
  return normalizeEvent(eventName, payload, "import").map((event) => ({
    ...event,
    action: "imported",
    external_id: `${event.external_id}${suffix}`,
  }));
}

export function pullRequestEvents(pullRequest: JsonRecord): NormalizedEvent[] {
  const sender = { login: loginOf(pullRequest, "user") };
  const at = (state: "closed" | "merged" | "open", updatedAt: unknown) =>
    imported(
      "pull_request",
      {
        pull_request: {
          ...pullRequest,
          merged: state === "merged",
          state: state === "open" ? "open" : "closed",
          updated_at: updatedAt,
        },
        sender,
      },
      `:${state}`,
    );
  const opened = at("open", pullRequest.created_at);
  if (text(pullRequest.merged_at)) {
    return [...opened, ...at("merged", pullRequest.merged_at)];
  }
  return pullRequest.state === "closed"
    ? [...opened, ...at("closed", pullRequest.closed_at)]
    : opened;
}

export function reviewEvents(pullRequest: JsonRecord, reviews: JsonRecord[]) {
  return reviews
    .filter((review) => text(review.submitted_at))
    .flatMap((review) =>
      imported("pull_request_review", {
        pull_request: pullRequest,
        review,
        sender: { login: loginOf(review, "user") },
      }),
    );
}

export function commitEvents(commits: JsonRecord[], branch: string) {
  return commits.flatMap((entry) => {
    const commit = recordAt(entry, "commit");
    const author = recordAt(commit, "author");
    const committedAt = text(author?.date);
    if (!committedAt) return [];
    return imported("push", {
      commits: [
        { id: entry.sha, message: commit?.message, timestamp: committedAt },
      ],
      ref: `refs/heads/${branch}`,
      sender: { login: loginOf(entry, "author") ?? text(author?.name) },
    }).map((event) => ({
      ...event,
      occurred_at: new Date(committedAt).toISOString(),
      url: text(entry.html_url),
    }));
  });
}

export function releaseEvents(releases: JsonRecord[]) {
  return releases
    .filter((release) => text(release.published_at))
    .flatMap((release) =>
      imported("release", {
        action: "published",
        release,
        sender: { login: loginOf(release, "author") },
      }),
    );
}

async function inBatches<Item, Result>(
  items: Item[],
  size: number,
  run: (item: Item) => Promise<Result>,
) {
  const results: Result[] = [];
  for (let start = 0; start < items.length; start += size) {
    results.push(
      ...(await Promise.all(items.slice(start, start + size).map(run))),
    );
  }
  return results;
}

export async function readHistory(
  read: ReadGithubList,
  repositoryPath: string,
  defaultBranch: string,
): Promise<NormalizedEvent[]> {
  const [pullRequests, commits, releases] = await Promise.all([
    read(
      `${repositoryPath}/pulls?state=all&sort=updated&direction=desc&per_page=${PULL_REQUESTS}`,
    ),
    read(
      `${repositoryPath}/commits?sha=${encodeURIComponent(defaultBranch)}&per_page=${COMMITS}`,
    ),
    read(`${repositoryPath}/releases?per_page=${RELEASES}`),
  ]);
  // An open pull request without its reviews would look like it still waits.
  const isOpen = (pullRequest: JsonRecord) => pullRequest.state === "open";
  const openFirst = [
    ...pullRequests.filter(isOpen),
    ...pullRequests.filter((pullRequest) => !isOpen(pullRequest)),
  ];
  const details = await inBatches(
    openFirst.slice(0, DETAILED_PULL_REQUESTS),
    PARALLEL_REQUESTS / 2,
    async (pullRequest) => {
      const number = numberAt(pullRequest, "number");
      const branch = text(recordAt(pullRequest, "head")?.ref);
      if (number === undefined || !branch) return [];
      const [reviews, branchCommits] = await Promise.all([
        read(`${repositoryPath}/pulls/${number}/reviews?per_page=100`),
        read(`${repositoryPath}/pulls/${number}/commits?per_page=100`),
      ]);
      return [
        ...reviewEvents(pullRequest, reviews),
        ...commitEvents(branchCommits, branch),
      ];
    },
  );
  return [
    ...pullRequests.flatMap(pullRequestEvents),
    // A merged commit is also on the default branch. Keep the branch it was
    // written on, which comes first here.
    ...details.flat(),
    ...commitEvents(commits, defaultBranch),
    ...releaseEvents(releases),
  ];
}

/** One event can arrive both live and by import, with different IDs. */
function eventKey(kind: string, url: string, status: string | null) {
  const state =
    kind !== "pull_request" || status === "merged" || status === "closed"
      ? status
      : "open";
  return kind === "pull_request" ? `${kind} ${url} ${state}` : `${kind} ${url}`;
}

/** Leaves out what is already stored, and repeats within the import itself. */
export function newEvents(
  events: NormalizedEvent[],
  existing: ExistingDelivery[],
) {
  const known = new Set(
    existing.map(({ kind, status, url }) => eventKey(kind, url ?? "", status)),
  );
  return events.filter(({ kind, status, url }) => {
    if (!url) return false;
    const key = eventKey(kind, url, status ?? null);
    if (known.has(key)) return false;
    known.add(key);
    return true;
  });
}

/** Older pull request events lack details that are stored today. */
export function missingDetails(
  events: NormalizedEvent[],
  existing: ExistingDelivery[],
) {
  const details = new Map(
    events
      .filter(({ kind, url }) => kind === "pull_request" && url)
      .map(({ metadata, url }) => [url, metadata ?? {}]),
  );
  return existing.flatMap(({ id, kind, metadata, url }) => {
    const found = details.get(url ?? undefined);
    if (kind !== "pull_request" || !found || (metadata?.base && metadata.title))
      return [];
    const stored = Object.fromEntries(
      Object.entries(metadata ?? {}).filter(([, value]) => value !== null),
    );
    return [{ id, metadata: { ...found, ...stored } }];
  });
}

interface QueryResult {
  data: unknown;
  error: { message: string } | null;
}

/** The parts of the Supabase admin client that an import uses. */
export interface ImportStore {
  existing: (urls: string[]) => PromiseLike<QueryResult>;
  ingest: (events: NormalizedEvent[]) => PromiseLike<QueryResult>;
  updateMetadata: (id: string, metadata: JsonRecord) => PromiseLike<unknown>;
}

export async function importHistory(
  read: ReadGithubList,
  store: ImportStore,
  repositoryPath: string,
  defaultBranch: string,
) {
  const events = await readHistory(read, repositoryPath, defaultBranch);
  const urls = [...new Set(events.flatMap(({ url }) => (url ? [url] : [])))];
  const queries: string[][] = [];
  for (let start = 0; start < urls.length; start += URLS_PER_QUERY) {
    queries.push(urls.slice(start, start + URLS_PER_QUERY));
  }
  const existing = (
    await inBatches(queries, PARALLEL_REQUESTS, async (batch) => {
      const { data, error } = await store.existing(batch);
      if (error) throw new Error(error.message);
      return (Array.isArray(data) ? data : []).filter(
        isRecord,
      ) as unknown as ExistingDelivery[];
    })
  ).flat();

  await inBatches(
    missingDetails(events, existing),
    PARALLEL_REQUESTS,
    async ({ id, metadata }) => store.updateMetadata(id, metadata),
  );
  const added = newEvents(events, existing);
  if (added.length > 0) {
    const { error } = await store.ingest(added);
    if (error) throw new Error(error.message);
  }
  return added.length;
}
