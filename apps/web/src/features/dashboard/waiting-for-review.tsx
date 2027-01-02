import { CheckCircle2, GitPullRequest } from "lucide-react";
import { Badge } from "@releasearc/ui";

export interface WaitingPullRequest {
  author: string | null;
  branch: string | null;
  number: number;
  repositoryId: string;
  title: string | null;
  url: string | null;
  waitingSince: string;
}

export interface WaitingPullRequestRow {
  author: string | null;
  branch: string | null;
  pull_request_number: number;
  repository_id: string;
  title: string | null;
  url: string | null;
  waiting_since: string;
}

const HOUR_MS = 3_600_000;
const SHOWN = 5;

export function waitingFromRow(row: WaitingPullRequestRow): WaitingPullRequest {
  return {
    author: row.author,
    branch: row.branch,
    number: row.pull_request_number,
    repositoryId: row.repository_id,
    title: row.title,
    url: row.url && /^https?:\/\//iu.test(row.url) ? row.url : null,
    waitingSince: row.waiting_since,
  };
}

export function waitingTime(since: string, now = Date.now()) {
  const hours = Math.floor(Math.max(0, now - Date.parse(since)) / HOUR_MS);
  if (Number.isNaN(hours)) return "Unknown";
  if (hours < 1) return "Under an hour";
  if (hours < 48) return hours === 1 ? "1 hour" : `${hours} hours`;
  return `${Math.floor(hours / 24)} days`;
}

function urgency(since: string) {
  const hours = (Date.now() - Date.parse(since)) / HOUR_MS;
  return hours >= 72 ? "high" : hours >= 24 ? "medium" : "low";
}

export function WaitingForReview({
  pullRequests,
}: {
  pullRequests: WaitingPullRequest[];
}) {
  const hidden = pullRequests.slice(SHOWN);
  const list = (items: WaitingPullRequest[]) => (
    <ul className="dashboard-waiting">
      {items.map((pullRequest) => {
        const title = [`#${pullRequest.number}`, pullRequest.title]
          .filter(Boolean)
          .join(" ");
        return (
          <li key={`${pullRequest.repositoryId}#${pullRequest.number}`}>
            <span
              aria-hidden="true"
              className={`dashboard-icon dashboard-icon-${urgency(pullRequest.waitingSince)}`}
            >
              <GitPullRequest size={17} />
            </span>
            <span className="dashboard-row-copy">
              {pullRequest.url ? (
                <a href={pullRequest.url} rel="noreferrer" target="_blank">
                  <strong>{title}</strong>
                </a>
              ) : (
                <strong>{title}</strong>
              )}
              <span>
                {[pullRequest.author, pullRequest.branch]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            <time
              className="dashboard-waiting-time"
              dateTime={pullRequest.waitingSince}
              title={`Since ${new Date(pullRequest.waitingSince).toLocaleString()}`}
            >
              {waitingTime(pullRequest.waitingSince)}
            </time>
          </li>
        );
      })}
    </ul>
  );

  return (
    <section aria-labelledby="waiting-title" className="activity-panel">
      <div className="dashboard-panel-heading">
        <h2 id="waiting-title">Waiting for review</h2>
        {pullRequests.length > 0 ? (
          <Badge tone="neutral">{pullRequests.length} open</Badge>
        ) : null}
      </div>
      {pullRequests.length > 0 ? (
        <>
          {list(pullRequests.slice(0, SHOWN))}
          {hidden.length > 0 ? (
            <details className="dashboard-waiting-more">
              <summary>Show {hidden.length} more</summary>
              {list(hidden)}
            </details>
          ) : null}
        </>
      ) : (
        <div className="dashboard-empty">
          <span aria-hidden="true" className="dashboard-icon">
            <CheckCircle2 size={18} />
          </span>
          <p>
            <strong>No pull request is waiting</strong>
            <span>
              Open pull requests without a review show up here, longest wait
              first.
            </span>
          </p>
        </div>
      )}
    </section>
  );
}
