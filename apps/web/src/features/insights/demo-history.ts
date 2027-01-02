import type { InsightRow } from "./insights.js";

const HOUR_MS = 3_600_000;

/** Sample history for the development-only demo workspace. */
export function demoHistory(): InsightRow[] {
  const at = (hoursAgo: number) =>
    new Date(Date.now() - hoursAgo * HOUR_MS).toISOString();
  const row = (
    hoursAgo: number,
    values: Partial<InsightRow> & Pick<InsightRow, "kind">,
  ): InsightRow => ({
    action: "imported",
    actor_login: "sample-dev",
    metadata: {},
    occurred_at: at(hoursAgo),
    ref: null,
    repository_id: "sample",
    status: null,
    url: null,
    ...values,
  });
  // Number, title, then hours ago: first commit, opened, reviewed, merged.
  const samples: Array<
    [number, string, number, number, number | null, number | null]
  > = [
    [21, "Show tax on receipts", 50, 32, null, null],
    [19, "Rotate webhook secrets", 110, 100, null, null],
    [18, "Improve checkout handoff", 70, 40, 12, 8],
    [17, "Fix cart totals", 98, 78, 54, 50],
    [16, "Retry failed payments", 190, 150, 96, 90],
    [15, "Add saved cards", 300, 280, 250, 240],
    [14, "Speed up the cart page", 420, 400, 352, 345],
  ];
  return [
    ...samples.flatMap(([number, title, start, opened, reviewed, merged]) => {
      const pullRequest = (hoursAgo: number, status: string) =>
        row(hoursAgo, {
          kind: "pull_request",
          metadata: {
            author: "sample-dev",
            created_at: at(opened),
            number,
            title,
          },
          ref: `feature/${number}`,
          status,
        });
      return [
        row(start, { kind: "commit", ref: `refs/heads/feature/${number}` }),
        pullRequest(opened, "open"),
        ...(reviewed === null
          ? []
          : [
              row(reviewed, {
                actor_login: "sample-lead",
                kind: "review",
                metadata: { number },
                status: "approved",
              }),
            ]),
        ...(merged === null ? [] : [pullRequest(merged, "merged")]),
      ];
    }),
    row(25, { kind: "release", ref: "v1.4.0", status: "published" }),
    row(200, { kind: "release", ref: "v1.3.0", status: "published" }),
    ...[4, 5, 7].map((minutes) =>
      row(9, {
        kind: "check_run",
        metadata: { completed_at: at(9 - minutes / 60), started_at: at(9) },
        status: "success",
      }),
    ),
  ];
}
