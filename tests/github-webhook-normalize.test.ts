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
        metadata: {
          completed_at: "2026-10-25T09:05:00Z",
          name: "Unit tests",
        },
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

  describe("Vercel", () => {
    const sha = "7ac5f0360c2457bd1796973f696c077907927c3e";
    const url = "https://vercel.com/acme/checkout/8Z2Fxge86Dehe3aX6DR9";
    const branch = (name: string, head = sha) => ({
      commit: { sha: head },
      name,
    });
    const status = (values: Record<string, unknown> = {}) =>
      normalize("status", {
        branches: [branch("main")],
        commit: {
          author: { login: "octocat" },
          commit: { message: "RA-42 Checkout" },
        },
        context: "Vercel",
        repository: { ...envelope.repository, default_branch: "main" },
        sender: { login: "vercel[bot]" },
        sha,
        state: "success",
        target_url: url,
        updated_at: "2026-11-15T14:38:10Z",
        ...values,
      });

    it("turns a commit status into a production deployment", () => {
      expect(status()).toEqual([
        {
          action: "created",
          actor_login: "octocat",
          external_id: `vercel:${sha}`,
          kind: "deployment",
          metadata: { environment: "Production", provider: "vercel" },
          occurred_at: "2026-11-15T14:38:10.000Z",
          ref: "main",
          status: "success",
          task_keys: ["RA-42"],
          url,
        },
      ]);
    });

    it("keeps a preview a preview after its branch is merged", () => {
      const branches = [branch("main", "other"), branch("feature/RA-7")];
      expect(status({ branches })[0]).toMatchObject({
        metadata: { environment: "Preview" },
        ref: "feature/RA-7",
      });
      expect(status({ branches: [] })[0]).toMatchObject({
        metadata: { environment: "Preview" },
        ref: sha,
      });
    });

    it("separates projects that deploy the same commit", () => {
      expect(status({ context: "Vercel – docs" })[0]).toMatchObject({
        external_id: `vercel:${sha}:docs`,
        metadata: { environment: "Production – docs" },
      });
    });

    it.each(["Production", "Production – docs"])(
      "stores a status and a GitHub deployment to %s as one row",
      (environment) => {
        const [deployment] = normalize("deployment_status", {
          action: "created",
          deployment: {
            creator: { login: "vercel[bot]" },
            environment,
            ref: sha,
            sha,
          },
          deployment_status: { id: 81, state: "success" },
        });
        const context = environment.replace("Production", "Vercel");
        expect(deployment?.external_id).toBe(
          status({ context })[0]?.external_id,
        );
        expect(deployment?.metadata).toEqual({
          environment,
          provider: "vercel",
        });
      },
    );

    it("ignores statuses that are not Vercel deployments", () => {
      expect(status({ sender: { login: "octocat" } })).toEqual([]);
      expect(status({ context: "ci/build" })).toEqual([]);
    });
  });
});
