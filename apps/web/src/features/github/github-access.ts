const PENDING_KEY = "releasearc.pending-github-repository";
const PENDING_FOR_MS = 15 * 60_000;
const CHECK_TIMEOUT_MS = 8_000;

interface PendingConnection {
  projectId: string;
  repositoryUrl: string;
}

/** Remembers what was being connected while GitHub authorization is open. */
export function storePendingConnection(pending: PendingConnection) {
  try {
    window.sessionStorage.setItem(
      PENDING_KEY,
      JSON.stringify({ ...pending, expiresAt: Date.now() + PENDING_FOR_MS }),
    );
  } catch {
    // The button can be selected again if storage is unavailable.
  }
}

export function clearPendingConnection() {
  try {
    window.sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // Nothing was stored.
  }
}

export function readPendingConnection(): PendingConnection | null {
  try {
    const value = JSON.parse(
      window.sessionStorage.getItem(PENDING_KEY) ?? "null",
    ) as (Partial<PendingConnection> & { expiresAt?: number }) | null;
    if (
      typeof value?.projectId === "string" &&
      typeof value.repositoryUrl === "string" &&
      Number(value.expiresAt) > Date.now()
    ) {
      return { projectId: value.projectId, repositoryUrl: value.repositoryUrl };
    }
  } catch {
    // An unreadable entry is the same as none.
  }
  return null;
}

/**
 * Signing in with GitHub only allows reading the email address, so having a
 * token does not mean it can manage webhooks. GitHub lists what it can do.
 */
export async function hasRepositoryAccess(token: string) {
  try {
    const response = await fetch("https://api.github.com/rate_limit", {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    if (response.status === 401) return false;
    const scopes = response.headers.get("x-oauth-scopes");
    // Without an answer, let the connection itself report any problem.
    if (scopes === null) return true;
    return scopes.split(",").some((scope) => scope.trim() === "repo");
  } catch {
    return true;
  }
}
