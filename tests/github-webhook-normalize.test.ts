import { describe, expect, it } from "vitest";

import { normalizeEvent } from "../supabase/functions/github-webhook/normalize.js";

const envelope = {
  repository: { full_name: "acme/checkout", id: 991 },
  sender: { login: "octocat" },
};
const normalize = (eventName: string, payload: Record<string, unknown>) =>
  normalizeEvent(eventName, { ...envelope, ...payload }, "delivery-1");

// GitHub sends every object ID below as a JSON number.
describe("GitHub webhook normalization", () => {
  it("keeps CI checks and reads the branch from the check suite", () => {
    expect(
      normalize("check_run", {
        action: "completed",
        check_run: {
          check_suite: { head_branch: "feature/RA-42-checkout" },
          completed_at: "2026-10-25T09:05:00Z",
          conclusion: "failure",
          id: 128620228,
          name: "Unit tests",
          status: "completed",
        },
      }),
    ).toEqual([
      expect.objectContaining({
        external_id: "delivery-1:check_run:128620228",
        metadata: { name: "Unit tests" },
        occurred_at: "2026-10-25T09:05:00.000Z",
        ref: "feature/RA-42-checkout",
        status: "failure",
        task_keys: ["RA-42"],
      }),
    ]);
  });

  it("keeps reviews, deployments, and releases", () => {
    const [review] = normalize("pull_request_review", {
      action: "submitted",
      pull_request: { number: 18, title: "RA-42 Checkout" },
      review: { id: 80, state: "APPROVED" },
    });
    const [deployment] = normalize("deployment_status", {
      action: "created",
      deployment: { environment: "production", ref: "main" },
      deployment_status: { id: 81, state: "success" },
    });
    const [release] = normalize("release", {
      action: "published",
      release: { id: 82, name: "Version 1", tag_name: "v1.0.0" },
    });
    expect(review).toMatchObject({ kind: "review", status: "approved" });
    expect(deployment).toMatchObject({
      kind: "deployment",
      metadata: { environment: "production" },
      status: "success",
    });
    expect(release).toMatchObject({ kind: "release", ref: "v1.0.0" });
  });

  it.each([
    ["opened", { state: "open" }, "open"],
    ["labeled", { state: "open" }, "open"],
    ["closed", { merged: false, state: "closed" }, "closed"],
    ["closed", { merged: true, state: "closed" }, "merged"],
  ])("maps a pull request %s action to its state", (action, values, status) => {
    expect(
      normalize("pull_request", {
        action,
        pull_request: { number: 18, title: "Checkout", ...values },
      })[0],
    ).toMatchObject({ metadata: { number: 18, title: "Checkout" }, status });
  });
});
