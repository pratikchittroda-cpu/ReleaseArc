import {
  deliveryFromRow,
  type Delivery,
  type DeliveryRow,
} from "./delivery-repository.js";

const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

const row = (
  id: string,
  minutes: number,
  values: Partial<DeliveryRow> & Pick<DeliveryRow, "kind">,
): DeliveryRow => ({
  action: "completed",
  actor_login: "sample-dev",
  id,
  metadata: {},
  occurred_at: minutesAgo(minutes),
  ref: "feature/PULSE-42-checkout",
  status: null,
  task_keys: ["PULSE-42"],
  url: null,
  ...values,
});

/** Sample events for the development-only demo workspace. */
export function demoDeliveries(): Delivery[] {
  return [
    row("demo-1", 4, {
      kind: "check_run",
      metadata: { name: "Unit tests" },
      status: "success",
    }),
    row("demo-2", 9, {
      kind: "review",
      metadata: { number: 18, title: "Improve checkout handoff" },
      status: "approved",
    }),
    row("demo-3", 26, {
      kind: "pull_request",
      metadata: { number: 18, title: "Improve checkout handoff" },
      status: "open",
    }),
    row("demo-4", 31, {
      kind: "commit",
      metadata: { title: "PULSE-42 retry failed payments" },
      status: "pushed",
    }),
    row("demo-7", 40, {
      kind: "deployment",
      metadata: { environment: "Preview", provider: "vercel" },
      status: "success",
    }),
    row("demo-5", 95, {
      kind: "deployment",
      metadata: { environment: "staging" },
      ref: "main",
      status: "failure",
      task_keys: [],
    }),
    row("demo-6", 1500, {
      kind: "release",
      metadata: { title: "Version 1.4" },
      ref: "v1.4.0",
      status: "published",
      task_keys: [],
    }),
  ]
    .map(deliveryFromRow)
    .filter((delivery) => delivery !== null);
}

/** The same events plus a merged pull request, so every filter has a match. */
export function demoActivity(): Delivery[] {
  const mergedPullRequest = [
    row("demo-8", 180, {
      kind: "pull_request",
      actor_login: "sample-lead",
      metadata: {
        author: "sample-dev",
        base: "main",
        number: 17,
        title: "Fix cart totals",
      },
      ref: "fix/PULSE-38-cart-totals",
      status: "merged",
      task_keys: ["PULSE-38"],
    }),
    row("demo-9", 240, {
      kind: "pull_request",
      metadata: {
        author: "sample-dev",
        base: "main",
        number: 17,
        title: "Fix cart totals",
      },
      ref: "fix/PULSE-38-cart-totals",
      status: "open",
      task_keys: ["PULSE-38"],
    }),
  ]
    .map(deliveryFromRow)
    .filter((delivery) => delivery !== null);
  const sample = demoDeliveries().map((delivery) =>
    delivery.kind === "pull_request"
      ? { ...delivery, author: "sample-dev", base: "main" }
      : delivery.kind === "review"
        ? { ...delivery, actor: "sample-lead" }
        : delivery,
  );
  return [...sample, ...mergedPullRequest].sort((left, right) =>
    right.occurredAt.localeCompare(left.occurredAt),
  );
}
