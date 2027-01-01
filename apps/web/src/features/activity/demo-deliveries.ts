import {
  deliveryFromRow,
  type Delivery,
  type DeliveryRow,
} from "./delivery-repository.js";

const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

/** Sample events for the development-only demo workspace. */
export function demoDeliveries(): Delivery[] {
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
