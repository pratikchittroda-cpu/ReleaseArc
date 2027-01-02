// @vitest-environment jsdom

import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  buildInsights,
  formatDuration,
  median,
  type InsightRow,
} from "../apps/web/src/features/insights/insights.js";
import { InsightsView } from "../apps/web/src/features/insights/insights-view.js";

const HOUR = 3_600_000;
const now = Date.parse("2027-01-02T12:00:00Z");
const at = (hoursAgo: number) => new Date(now - hoursAgo * HOUR).toISOString();

function row(
  hoursAgo: number,
  kind: string,
  values: Partial<InsightRow> = {},
): InsightRow {
  return {
    action: "imported",
    actor_login: "ann",
    kind,
    metadata: {},
    occurred_at: at(hoursAgo),
    ref: "feature",
    repository_id: "one",
    status: null,
    url: null,
    ...values,
  };
}

const pullRequest = (
  hoursAgo: number,
  number: number,
  status: string,
  values: Partial<InsightRow> = {},
  metadata: Record<string, unknown> = {},
) =>
  row(hoursAgo, "pull_request", {
    metadata: { author: "ann", number, title: `PR ${number}`, ...metadata },
    ref: `branch-${number}`,
    status,
    ...values,
  });
const review = (hoursAgo: number, number: number, actor_login = "bob") =>
  row(hoursAgo, "review", { actor_login, metadata: { number } });

afterEach(cleanup);

describe("insights", () => {
  it("measures build, waiting and review time", () => {
    const insights = buildInsights(
      [
        row(60, "commit", { ref: "refs/heads/branch-1" }),
        pullRequest(50, 1, "open"),
        // Bots and the author's own comments are not a review.
        review(49, 1, "helper[bot]"),
        review(48, 1, "ann"),
        review(20, 1),
        pullRequest(10, 1, "merged"),
      ],
      now,
    );
    expect(insights.stages.map(({ id, typicalMs }) => [id, typicalMs])).toEqual(
      [
        ["build", 10 * HOUR],
        ["waiting", 30 * HOUR],
        ["review", 10 * HOUR],
      ],
    );
    expect(insights.week.openToMergeMs.current).toBe(40 * HOUR);
  });

  it("starts waiting when a draft becomes ready", () => {
    const insights = buildInsights(
      [
        pullRequest(50, 1, "open", {}, { draft: true }),
        pullRequest(30, 1, "open", { action: "ready_for_review" }),
        review(24, 1),
        pullRequest(20, 1, "merged"),
      ],
      now,
    );
    expect(insights.stages[1]?.typicalMs).toBe(6 * HOUR);
  });

  it("does not invent times for a merge without a review", () => {
    const insights = buildInsights(
      [pullRequest(50, 1, "open"), pullRequest(20, 1, "merged"), review(10, 1)],
      now,
    );
    expect(insights.withoutReview).toBe(1);
    expect(insights.stages.map(({ typicalMs }) => typicalMs)).toEqual([
      null,
      null,
      null,
    ]);
  });

  it("keeps the merge date when an old pull request is edited", () => {
    const insights = buildInsights(
      [
        pullRequest(
          5,
          1,
          "merged",
          { action: "labeled" },
          { merged_at: at(24 * 10) },
        ),
      ],
      now,
    );
    expect(insights.week.merged).toEqual({ current: 0, previous: 1 });
  });

  it("starts a reused branch after its previous merge", () => {
    const develop = { ref: "develop" };
    const insights = buildInsights(
      [
        row(100, "commit", develop),
        pullRequest(90, 1, "open", develop),
        pullRequest(80, 1, "merged", develop),
        row(40, "commit", develop),
        pullRequest(30, 2, "open", develop),
        pullRequest(20, 2, "merged", develop),
      ],
      now,
    );
    expect(insights.stages[0]?.longest?.ms).toBe(10 * HOUR);
    expect(insights.stages[0]?.count).toBe(2);
  });

  it("lists open pull requests that still wait, but not drafts", () => {
    const { waitedLongest } = buildInsights(
      [
        pullRequest(100, 1, "open"),
        pullRequest(200, 2, "open", {}, { draft: true }),
        pullRequest(300, 3, "closed"),
      ],
      now,
    ).week;
    expect(waitedLongest).toEqual([
      expect.objectContaining({ isWaiting: true, title: "#1 PR 1" }),
    ]);
  });

  it("shows the slowest stage and never names people", () => {
    const { container } = render(
      <InsightsView
        insights={buildInsights(
          [
            pullRequest(50, 1, "open"),
            review(20, 1),
            pullRequest(10, 1, "merged"),
          ],
          now,
        )}
      />,
    );
    expect(
      screen.getByRole("heading", {
        name: "Waiting for review takes the most time",
      }),
    ).toBeTruthy();
    expect(container.textContent).not.toMatch(/\b(ann|bob)\b/u);
  });

  it("formats durations and medians", () => {
    expect(median([])).toBeNull();
    expect(median([4, 1, 3])).toBe(3);
    expect(median([1, 3])).toBe(2);
    expect(formatDuration(30_000)).toBe("under 1 min");
    expect(formatDuration(HOUR)).toBe("1 hour");
    expect(formatDuration(2.5 * HOUR)).toBe("2.5 hours");
    expect(formatDuration(72 * HOUR)).toBe("3 days");
  });
});
