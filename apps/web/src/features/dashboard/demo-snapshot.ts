import type { DashboardSnapshot } from "./project-dashboard.js";
import type { WaitingPullRequest } from "./waiting-for-review.js";

const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

/** Sample numbers for the demo workspace and the public product preview. */
export function demoSnapshot(): DashboardSnapshot {
  return {
    activeTaskCount: 13,
    completedTaskCount: 21,
    events: [
      { eventType: "status_changed", occurredAt: minutesAgo(6), taskId: "42" },
      { eventType: "comment_added", occurredAt: minutesAgo(24), taskId: "38" },
      {
        eventType: "review_requested",
        occurredAt: minutesAgo(52),
        taskId: "42",
      },
      {
        eventType: "assignee_changed",
        occurredAt: minutesAgo(130),
        taskId: "45",
      },
    ],
    inReviewTaskCount: 4,
    risks: [
      {
        id: "risk-42",
        nextMove: "Ask for a second reviewer.",
        reason: "Waiting on review for 3 days.",
        severity: "high",
        taskId: "42",
        taskNumber: 42,
        title: "Retry failed payments",
      },
      {
        id: "risk-45",
        nextMove: "Assign an owner today.",
        reason: "Urgent, but nobody owns it.",
        severity: "medium",
        taskId: "45",
        taskNumber: 45,
        title: "Rotate webhook secrets",
      },
    ],
    tasks: [
      {
        id: "42",
        status: "in_review",
        taskNumber: 42,
        title: "Retry failed payments",
      },
      {
        id: "38",
        status: "in_progress",
        taskNumber: 38,
        title: "Cart totals round correctly",
      },
      {
        id: "45",
        status: "planned",
        taskNumber: 45,
        title: "Rotate webhook secrets",
      },
    ],
    totalTaskCount: 34,
  };
}

/** Sample pull requests for the development-only demo workspace. */
export function demoWaitingForReview(): WaitingPullRequest[] {
  const waiting = (
    number: number,
    title: string,
    branch: string,
    minutes: number,
  ) => ({
    author: "sample-dev",
    branch,
    number,
    repositoryId: "sample",
    title,
    url: null,
    waitingSince: minutesAgo(minutes),
  });
  return [
    waiting(19, "Rotate webhook secrets", "chore/PULSE-45-secrets", 6000),
    waiting(21, "Show tax on receipts", "feature/PULSE-47-tax", 1900),
    waiting(22, "Update the setup guide", "docs/setup-guide", 35),
  ];
}
