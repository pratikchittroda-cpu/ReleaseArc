export type JsonRecord = Record<string, unknown>;

export interface NormalizedEvent {
  action: string;
  actor_login?: string;
  external_id: string;
  kind:
    | "branch"
    | "check_run"
    | "commit"
    | "deployment"
    | "pull_request"
    | "release"
    | "review";
  metadata?: JsonRecord;
  occurred_at: string;
  ref?: string;
  status?: string;
  task_keys: string[];
  url?: string;
}

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null;
}

export function recordAt(value: unknown, key: string) {
  if (!isRecord(value)) return undefined;
  const nested = value[key];
  return isRecord(nested) ? nested : undefined;
}

function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function textAt(value: unknown, key: string) {
  if (!isRecord(value)) return undefined;
  return text(value[key]);
}

export function numberAt(value: unknown, key: string) {
  if (!isRecord(value)) return undefined;
  const candidate = value[key];
  return typeof candidate === "number" && Number.isFinite(candidate)
    ? candidate
    : undefined;
}

// GitHub sends object IDs as JSON numbers; accept strings for safety.
function idAt(value: unknown, key: string) {
  const id = numberAt(value, key);
  return id === undefined ? textAt(value, key) : String(id);
}

// Timestamps live on the nested object, not on the webhook envelope.
function safeDate(...candidates: Array<string | undefined>) {
  const candidate = candidates.find(
    (value) => value && !Number.isNaN(Date.parse(value)),
  );
  return candidate
    ? new Date(candidate).toISOString()
    : new Date().toISOString();
}

function firstLine(value: string | undefined) {
  return value?.split(/\r?\n/u)[0]?.trim().slice(0, 200) || undefined;
}

function taskKeys(...values: Array<string | undefined>) {
  const keys = new Set<string>();
  const pattern = /\b([A-Z][A-Z0-9]{1,9}-\d+)\b/gi;
  for (const value of values) {
    if (!value) continue;
    for (const match of value.matchAll(pattern)) {
      if (match[1]) keys.add(match[1].toUpperCase());
    }
  }
  return [...keys].sort();
}

function repositoryName(payload: JsonRecord) {
  return textAt(recordAt(payload, "repository"), "full_name");
}

function actorLogin(payload: JsonRecord) {
  return textAt(recordAt(payload, "sender"), "login");
}

const VERCEL_LOGIN = "vercel[bot]";

// Vercel can report one deployment as both a commit status and a GitHub
// deployment. A shared ID keeps them, and each state change, in a single row.
function vercelDeploymentId(sha: string, project: string | undefined) {
  return ["vercel", sha, project].filter(Boolean).join(":");
}

// "Vercel" or "Vercel – project"; "Production" or "Production – project".
function vercelProject(label: string | undefined) {
  return label?.match(/\s[–-]\s(.+)$/u)?.[1]?.trim();
}

function vercelStatusEvent(
  payload: JsonRecord,
  deliveryId: string,
): NormalizedEvent[] {
  const sha = textAt(payload, "sha");
  const context = textAt(payload, "context");
  const state = textAt(payload, "state");
  if (
    actorLogin(payload) !== VERCEL_LOGIN ||
    !sha ||
    !state ||
    !context ||
    !/^Vercel(\s[–-]\s.+)?$/u.test(context)
  ) {
    return [];
  }
  const project = vercelProject(context);
  const defaultBranch = textAt(
    recordAt(payload, "repository"),
    "default_branch",
  );
  // GitHub lists every branch containing the commit. Only the branch it is the
  // head of was deployed; a merged preview commit is also part of main.
  const heads = (Array.isArray(payload.branches) ? payload.branches : [])
    .filter((branch) => textAt(recordAt(branch, "commit"), "sha") === sha)
    .map((branch) => textAt(branch, "name"));
  const isProduction =
    defaultBranch !== undefined && heads.includes(defaultBranch);
  const ref = (isProduction ? defaultBranch : heads[0]) ?? sha;
  const commit = recordAt(payload, "commit");
  return [
    {
      ...eventBase(payload, deliveryId, "deployment", "created", sha),
      actor_login:
        textAt(recordAt(commit, "author"), "login") ?? actorLogin(payload),
      external_id: vercelDeploymentId(sha, project),
      metadata: {
        environment: [isProduction ? "Production" : "Preview", project]
          .filter(Boolean)
          .join(" – "),
        provider: "vercel",
      },
      occurred_at: safeDate(
        textAt(payload, "updated_at"),
        textAt(payload, "created_at"),
      ),
      ref,
      status: state.toLowerCase(),
      task_keys: taskKeys(ref, textAt(recordAt(commit, "commit"), "message")),
      url: textAt(payload, "target_url"),
    },
  ];
}

function eventBase(
  payload: JsonRecord,
  deliveryId: string,
  kind: NormalizedEvent["kind"],
  action: string,
  externalPart: string,
): NormalizedEvent {
  return {
    action,
    actor_login: actorLogin(payload),
    external_id: `${deliveryId}:${kind}:${externalPart}`,
    kind,
    occurred_at: safeDate(),
    task_keys: [],
  };
}

export function normalizeEvent(
  eventName: string,
  payload: JsonRecord,
  deliveryId: string,
): NormalizedEvent[] {
  const action = textAt(payload, "action") ?? "received";

  if (eventName === "pull_request") {
    const pullRequest = recordAt(payload, "pull_request");
    const number = numberAt(pullRequest, "number");
    if (!pullRequest || number === undefined) return [];
    const head = recordAt(pullRequest, "head");
    const headRef = textAt(head, "ref");
    const merged = pullRequest.merged === true;
    // Use the PR's state, not the action: "labeled" or "edited" is not a status.
    const status = merged
      ? "merged"
      : textAt(pullRequest, "state") === "closed" || action === "closed"
        ? "closed"
        : "open";
    return [
      {
        ...eventBase(
          payload,
          deliveryId,
          "pull_request",
          action,
          String(number),
        ),
        metadata: {
          author: textAt(recordAt(pullRequest, "user"), "login"),
          base: textAt(recordAt(pullRequest, "base"), "ref"),
          created_at: textAt(pullRequest, "created_at"),
          draft: pullRequest.draft === true,
          merged_at: textAt(pullRequest, "merged_at"),
          number,
          title: firstLine(textAt(pullRequest, "title")),
        },
        occurred_at: safeDate(
          textAt(pullRequest, "updated_at"),
          textAt(pullRequest, "created_at"),
        ),
        ref: headRef,
        status,
        task_keys: taskKeys(
          textAt(pullRequest, "title"),
          textAt(pullRequest, "body"),
          headRef,
        ),
        url: textAt(pullRequest, "html_url"),
      },
    ];
  }

  if (eventName === "pull_request_review") {
    const review = recordAt(payload, "review");
    const pullRequest = recordAt(payload, "pull_request");
    const number = numberAt(pullRequest, "number");
    const reviewId = idAt(review, "id");
    if (!review || !pullRequest || number === undefined || !reviewId) return [];
    return [
      {
        ...eventBase(
          payload,
          deliveryId,
          "review",
          action,
          `${number}:${reviewId}`,
        ),
        metadata: {
          number,
          review_id: reviewId,
          title: firstLine(textAt(pullRequest, "title")),
        },
        occurred_at: safeDate(textAt(review, "submitted_at")),
        ref: textAt(recordAt(pullRequest, "head"), "ref"),
        status: (textAt(review, "state") ?? action).toLowerCase(),
        task_keys: taskKeys(
          textAt(pullRequest, "title"),
          textAt(pullRequest, "body"),
          textAt(review, "body"),
        ),
        url: textAt(review, "html_url") ?? textAt(pullRequest, "html_url"),
      },
    ];
  }

  if (eventName === "push") {
    const commits = Array.isArray(payload.commits) ? payload.commits : [];
    const ref = textAt(payload, "ref");
    const events = commits.flatMap((candidate) => {
      if (!isRecord(candidate)) return [];
      const sha = textAt(candidate, "id");
      if (!sha) return [];
      return [
        {
          ...eventBase(payload, deliveryId, "commit", "pushed", sha),
          metadata: {
            commit_count: commits.length,
            committed_at: textAt(candidate, "timestamp"),
            title: firstLine(textAt(candidate, "message")),
          },
          ref,
          status: "pushed",
          task_keys: taskKeys(textAt(candidate, "message"), ref),
          url: repositoryName(payload)
            ? `https://github.com/${repositoryName(payload)}/commit/${sha}`
            : undefined,
        },
      ];
    });
    if (events.length > 0) return events;
    const headCommit = recordAt(payload, "head_commit");
    const sha = textAt(headCommit, "id");
    return sha
      ? [
          {
            ...eventBase(payload, deliveryId, "commit", "pushed", sha),
            metadata: { title: firstLine(textAt(headCommit, "message")) },
            ref,
            status: "pushed",
            task_keys: taskKeys(textAt(headCommit, "message"), ref),
          },
        ]
      : [];
  }

  if (eventName === "check_run") {
    const checkRun = recordAt(payload, "check_run");
    const id = idAt(checkRun, "id");
    if (!checkRun || !id) return [];
    const branch = textAt(recordAt(checkRun, "check_suite"), "head_branch");
    return [
      {
        ...eventBase(payload, deliveryId, "check_run", action, id),
        metadata: {
          completed_at: textAt(checkRun, "completed_at"),
          name: textAt(checkRun, "name"),
          started_at: textAt(checkRun, "started_at"),
        },
        occurred_at: safeDate(
          textAt(checkRun, "completed_at"),
          textAt(checkRun, "started_at"),
        ),
        ref: branch,
        status: (
          textAt(checkRun, "conclusion") ??
          textAt(checkRun, "status") ??
          action
        ).toLowerCase(),
        task_keys: taskKeys(textAt(checkRun, "name"), branch),
        url: textAt(checkRun, "html_url"),
      },
    ];
  }

  if (eventName === "status") return vercelStatusEvent(payload, deliveryId);

  if (eventName === "deployment_status") {
    const deploymentStatus = recordAt(payload, "deployment_status");
    const deployment = recordAt(payload, "deployment");
    const id = idAt(deploymentStatus, "id");
    if (!deploymentStatus || !id) return [];
    const sha = textAt(deployment, "sha");
    const ref = textAt(deployment, "ref") ?? sha;
    const environment =
      textAt(deploymentStatus, "environment") ??
      textAt(deployment, "environment");
    const isVercel =
      textAt(recordAt(deployment, "creator"), "login") === VERCEL_LOGIN;
    return [
      {
        ...eventBase(payload, deliveryId, "deployment", action, id),
        ...(isVercel && sha
          ? { external_id: vercelDeploymentId(sha, vercelProject(environment)) }
          : {}),
        metadata: {
          environment,
          ...(isVercel ? { provider: "vercel" } : {}),
        },
        occurred_at: safeDate(
          textAt(deploymentStatus, "updated_at"),
          textAt(deploymentStatus, "created_at"),
        ),
        ref,
        status: (textAt(deploymentStatus, "state") ?? action).toLowerCase(),
        task_keys: taskKeys(ref, textAt(deployment, "description")),
        url: textAt(deploymentStatus, "target_url"),
      },
    ];
  }

  if (eventName === "release") {
    const release = recordAt(payload, "release");
    const id = idAt(release, "id");
    const tag = textAt(release, "tag_name");
    if (!release || !id) return [];
    return [
      {
        ...eventBase(payload, deliveryId, "release", action, id),
        metadata: { title: firstLine(textAt(release, "name")) },
        occurred_at: safeDate(
          textAt(release, "published_at"),
          textAt(release, "created_at"),
        ),
        ref: tag,
        status: action,
        task_keys: taskKeys(
          tag,
          textAt(release, "name"),
          textAt(release, "body"),
        ),
        url: textAt(release, "html_url"),
      },
    ];
  }

  if (eventName === "create" || eventName === "delete") {
    const refType = textAt(payload, "ref_type");
    const ref = textAt(payload, "ref");
    if (refType !== "branch" || !ref) return [];
    return [
      {
        ...eventBase(payload, deliveryId, "branch", action, ref),
        ref,
        status: action,
        task_keys: taskKeys(ref),
      },
    ];
  }

  return [];
}
