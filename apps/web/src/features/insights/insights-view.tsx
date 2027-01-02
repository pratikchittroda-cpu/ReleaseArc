import type { ReactNode } from "react";

import { relativeTime } from "../activity/activity-workspace.js";
import {
  formatDuration,
  INSIGHT_DAYS,
  type Comparison,
  type Insights,
  type PullRequestTime,
  type Stage,
  type StageId,
} from "./insights.js";
import "./insights.css";

const stageLabels: Record<StageId, { detail: string; label: string }> = {
  build: {
    detail: "First commit until it is ready for review",
    label: "Build",
  },
  waiting: {
    detail: "Ready for review until the first review",
    label: "Waiting for review",
  },
  review: {
    detail: "First review until it is merged",
    label: "Review and fixes",
  },
};

function PullRequestName({
  title,
  url,
}: Pick<PullRequestTime, "title" | "url">) {
  return url ? (
    <a href={url} rel="noreferrer" target="_blank">
      {title}
    </a>
  ) : (
    <span>{title}</span>
  );
}

function Figure({
  children,
  label,
  value,
}: {
  children: ReactNode;
  label: string;
  value: ReactNode;
}) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <strong>{value}</strong>
        <span>{children}</span>
      </dd>
    </div>
  );
}

const weekBefore = ({ previous }: Comparison) => `${previous} the week before`;

function StageRow({ longestMs, stage }: { longestMs: number; stage: Stage }) {
  const { detail, label } = stageLabels[stage.id];
  return (
    <li>
      <div className="insight-stage-name">
        <strong>{label}</strong>
        <span>{detail}</span>
      </div>
      {stage.typicalMs === null ? (
        <p className="muted">Not enough history yet</p>
      ) : (
        <div className="insight-stage-measure">
          <div className="insight-track">
            <span
              aria-hidden="true"
              className="insight-bar"
              style={{
                width: `${Math.max(1, (stage.typicalMs / longestMs) * 100)}%`,
              }}
            />
            <strong>{formatDuration(stage.typicalMs)}</strong>
          </div>
          <p>
            From {stage.count} pull request{stage.count === 1 ? "" : "s"}
            {stage.longest && stage.count > 1 ? (
              <>
                . Longest:{" "}
                <PullRequestName
                  title={stage.longest.title}
                  url={stage.longest.url}
                />
                , {formatDuration(stage.longest.ms)}
              </>
            ) : null}
          </p>
        </div>
      )}
    </li>
  );
}

export function InsightsView({
  insights,
  isPartial = false,
}: {
  insights: Insights;
  isPartial?: boolean;
}) {
  const { checks, mergedCount, stages, week, withoutReview } = insights;
  const longestMs = Math.max(
    1,
    ...stages.map(({ typicalMs }) => typicalMs ?? 0),
  );
  const slowest = stages.reduce<Stage | null>(
    (current, stage) =>
      stage.typicalMs !== null &&
      (!current || stage.typicalMs > current.typicalMs!)
        ? stage
        : current,
    null,
  );
  const isTied = stages.some(
    ({ id, typicalMs }) =>
      slowest !== null &&
      id !== slowest.id &&
      typicalMs !== null &&
      formatDuration(typicalMs) === formatDuration(slowest.typicalMs!),
  );

  return (
    <div className="insights">
      <section aria-labelledby="week-title" className="activity-panel">
        <h2 id="week-title">Last 7 days</h2>
        <dl className="insight-figures">
          <Figure label="Pull requests merged" value={week.merged.current}>
            {weekBefore(week.merged)}
          </Figure>
          <Figure label="Releases" value={week.releases.current}>
            {weekBefore(week.releases)}
          </Figure>
          <Figure
            label="Opened to merged"
            value={
              week.openToMergeMs.current === null
                ? "No merges"
                : formatDuration(week.openToMergeMs.current)
            }
          >
            {week.openToMergeMs.previous === null
              ? "No merges the week before"
              : `${formatDuration(week.openToMergeMs.previous)} the week before`}
          </Figure>
        </dl>
        <div className="insight-columns">
          <div>
            <h3>Shipped</h3>
            {week.shipped.length > 0 ? (
              <ul className="insight-list">
                {week.shipped.map((item) => (
                  <li key={item.key}>
                    <PullRequestName title={item.title} url={item.url} />
                    <time dateTime={new Date(item.mergedAt).toISOString()}>
                      {relativeTime(new Date(item.mergedAt).toISOString())}
                    </time>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Nothing was merged in the last 7 days.</p>
            )}
          </div>
          <div>
            <h3>Waited longest for a review</h3>
            {week.waitedLongest.length > 0 ? (
              <ul className="insight-list">
                {week.waitedLongest.map((item) => (
                  <li key={item.key}>
                    <PullRequestName title={item.title} url={item.url} />
                    <span>
                      {formatDuration(item.ms)}
                      {item.isWaiting ? ", still waiting" : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No pull request waited for a review.</p>
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby="time-title" className="activity-panel">
        <h2 id="time-title">
          {slowest && !isTied
            ? `${stageLabels[slowest.id].label} takes the most time`
            : "Where time goes"}
        </h2>
        <p className="muted">
          Typical (median) time in each stage, for {mergedCount} pull request
          {mergedCount === 1 ? "" : "s"} merged in the last {INSIGHT_DAYS} days.
        </p>
        <ul aria-label="Typical time in each stage" className="insight-stages">
          {stages.map((stage) => (
            <StageRow key={stage.id} longestMs={longestMs} stage={stage} />
          ))}
        </ul>
        <ul className="insight-notes">
          <li>
            {checks.typicalMs === null
              ? "CI checks: no timed checks yet. Times are kept for new checks."
              : `CI checks: one check usually takes ${formatDuration(checks.typicalMs)}. Checks run during the stages above.`}
          </li>
          {withoutReview > 0 ? (
            <li>
              {withoutReview} merged without a review, so{" "}
              {withoutReview === 1 ? "it has" : "they have"} no review times.
            </li>
          ) : null}
          {isPartial ? (
            <li>This project has a long history. Older events are left out.</li>
          ) : null}
        </ul>
      </section>
    </div>
  );
}
