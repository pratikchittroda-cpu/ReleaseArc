import { describe, expect, it, vi } from "vitest";

import {
  importHistory,
  missingDetails,
  newEvents,
  pullRequestEvents,
  type ExistingDelivery,
  type ImportStore,
} from "../supabase/functions/github-connect/import.js";

const pullRequest = {
  base: { ref: "main" },
  created_at: "2026-12-01T09:00:00Z",
  head: { ref: "feature/RA-42" },
  html_url: "https://github.com/acme/checkout/pull/18",
  merged_at: "2026-12-03T09:00:00Z",
  number: 18,
  state: "closed",
  title: "Improve checkout",
  user: { login: "ann" },
};
const commit = (sha: string) => ({
  commit: {
    author: { date: "2026-11-30T09:00:00Z", name: "Ann" },
    message: `RA-42 ${sha}`,
  },
  html_url: `https://github.com/acme/checkout/commit/${sha}`,
  sha,
});
const stored = (values: Partial<ExistingDelivery>): ExistingDelivery => ({
  id: "stored",
  kind: "pull_request",
  metadata: { number: 18 },
  status: "opened",
  url: pullRequest.html_url,
  ...values,
});

describe("GitHub history import", () => {
  it("keeps when a pull request was opened and merged", () => {
    const [opened, merged] = pullRequestEvents(pullRequest);
    expect(opened).toMatchObject({
      action: "imported",
      actor_login: "ann",
      external_id: "import:pull_request:18:open",
      occurred_at: "2026-12-01T09:00:00.000Z",
      status: "open",
      task_keys: ["RA-42"],
    });
    expect(merged).toMatchObject({
      action: "imported",
      metadata: { author: "ann", base: "main", number: 18 },
      occurred_at: "2026-12-03T09:00:00.000Z",
      status: "merged",
    });
  });

  it("skips events that a webhook already stored", () => {
    const added = newEvents(pullRequestEvents(pullRequest), [stored({})]);
    expect(added.map(({ status }) => status)).toEqual(["merged"]);
  });

  it("completes older rows without replacing what they hold", () => {
    expect(
      missingDetails(pullRequestEvents(pullRequest), [
        stored({ metadata: { number: 18, title: "Title at the time" } }),
        stored({ id: "complete", metadata: { base: "main", title: "Done" } }),
      ]),
    ).toEqual([
      {
        id: "stored",
        metadata: expect.objectContaining({
          base: "main",
          title: "Title at the time",
        }),
      },
    ]);
  });

  it("imports each commit once, on the branch it was written on", async () => {
    const lists: Record<string, unknown[]> = {
      "/commits?": [commit("a1"), commit("b2")],
      "/pulls/18/commits?": [commit("a1")],
      "/pulls/18/reviews?": [
        {
          html_url: "https://github.com/acme/checkout/pull/18#review-7",
          id: 7,
          state: "APPROVED",
          submitted_at: "2026-12-02T09:00:00Z",
          user: { login: "bob" },
        },
      ],
      "/pulls?": [pullRequest],
      "/releases?": [
        {
          author: { login: "ann" },
          html_url: "https://github.com/acme/checkout/releases/tag/v1",
          id: 3,
          name: "Version 1",
          published_at: "2026-12-04T09:00:00Z",
          tag_name: "v1",
        },
      ],
    };
    const ingest = vi.fn<ImportStore["ingest"]>(async () => ({
      data: null,
      error: null,
    }));
    const count = await importHistory(
      async (path) => {
        const match = Object.keys(lists).find((key) =>
          path.startsWith(`/repos/acme/checkout${key}`),
        );
        return (match ? lists[match] : []) as Record<string, unknown>[];
      },
      {
        existing: async () => ({ data: [], error: null }),
        ingest,
        updateMetadata: async () => undefined,
      },
      "/repos/acme/checkout",
      "main",
    );
    const events = ingest.mock.calls[0]![0];
    expect(count).toBe(6);
    expect(events.every(({ action }) => action === "imported")).toBe(true);
    expect(
      events
        .filter(({ kind }) => kind === "commit")
        .map(({ occurred_at, ref }) => [ref, occurred_at]),
    ).toEqual([
      ["refs/heads/feature/RA-42", "2026-11-30T09:00:00.000Z"],
      ["refs/heads/main", "2026-11-30T09:00:00.000Z"],
    ]);
    expect(events.find(({ kind }) => kind === "review")).toMatchObject({
      actor_login: "bob",
      occurred_at: "2026-12-02T09:00:00.000Z",
      status: "approved",
    });
  });

  it("does not store anything twice when it runs again", async () => {
    const ingest = vi.fn<ImportStore["ingest"]>();
    const count = await importHistory(
      async (path) => (path.includes("/pulls?") ? [pullRequest] : []),
      {
        existing: async () => ({
          data: [
            stored({ status: "open" }),
            stored({ id: "merged", status: "merged" }),
          ],
          error: null,
        }),
        ingest,
        updateMetadata: async () => undefined,
      },
      "/repos/acme/checkout",
      "main",
    );
    expect(count).toBe(0);
    expect(ingest).not.toHaveBeenCalled();
  });
});
