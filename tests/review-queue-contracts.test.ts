import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

let sql = "";

beforeAll(async () => {
  sql = await readFile(
    resolve(
      import.meta.dirname,
      "../supabase/migrations/20270102000000_review_queue_and_slack.sql",
    ),
    "utf8",
  );
});

describe("review queue and Slack migration", () => {
  it("keeps the Slack webhook URL away from browsers", () => {
    expect(sql).toContain(
      "revoke all on public.slack_alerts, public.slack_alert_log from anon, authenticated;",
    );
    expect(sql).toContain(
      "alter table public.slack_alerts enable row level security;",
    );
    expect(sql).not.toMatch(/create policy/iu);
    expect(sql).toMatch(
      /get_slack_alerts\([\s\S]*?returns table \(stuck_after_hours integer, weekly_summary boolean\)/u,
    );
  });

  it("reads the review queue with the caller's own access", () => {
    expect(sql).toMatch(
      /function public\.project_review_queue[\s\S]*?security invoker/u,
    );
  });

  it("never lets imported history or a failed move affect tasks or events", () => {
    expect(sql).toContain(
      "not in ('opened', 'reopened', 'ready_for_review', 'closed')",
    );
    expect(sql).toMatch(/exception when others then[\s\S]*?raise warning/u);
  });
});
