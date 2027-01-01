import {
  REALTIME_SUBSCRIBE_STATES,
  type SupabaseClient,
} from "@supabase/supabase-js";

import { supabase } from "../../app/auth-client.js";
import {
  deliveryFromRow,
  type DeliveryRow,
} from "../activity/delivery-repository.js";

export interface PullRequestAlert {
  actor: string | null;
  event: "merged" | "opened";
  id: string;
  projectId: string;
  title: string;
  url: string | null;
}

export type PullRequestAlertRow = DeliveryRow & { project_id: string };

export type SubscribeToPullRequests = (
  organizationId: string,
  onAlert: (alert: PullRequestAlert) => void,
) => () => void;

// A dropped connection is noticed late, so catch-up looks a little further back.
const CATCH_UP_MARGIN_MS = 60_000;
const CATCH_UP_LIMIT = 20;
let channelSequence = 0;

export function alertFromRow(
  row: PullRequestAlertRow,
): PullRequestAlert | null {
  if (row.kind !== "pull_request") return null;
  // Later edits and labels keep the "merged" status, so the action decides.
  const event =
    row.action === "closed" && row.status === "merged"
      ? "merged"
      : row.action === "opened" || row.action === "reopened"
        ? "opened"
        : null;
  const delivery = event ? deliveryFromRow(row) : null;
  if (!event || !delivery) return null;
  return {
    actor: delivery.actor,
    event,
    id: delivery.id,
    projectId: row.project_id,
    title: delivery.title,
    url: delivery.url,
  };
}

export function createPullRequestSubscription(
  client: SupabaseClient = supabase,
): SubscribeToPullRequests {
  return (organizationId, onAlert) => {
    let active = true;
    let droppedAt: number | null = null;
    const seen = new Set<string>();

    const receive = (row: PullRequestAlertRow) => {
      if (!active || seen.has(row.id)) return;
      const alert = alertFromRow(row);
      if (!alert) return;
      seen.add(row.id);
      onAlert(alert);
    };

    const catchUp = async (since: number) => {
      const { data, error } = await client
        .from("delivery_objects")
        .select(
          "id, project_id, kind, action, actor_login, ref, status, url, task_keys, metadata, occurred_at",
        )
        .eq("organization_id", organizationId)
        .eq("kind", "pull_request")
        .gte("created_at", new Date(since).toISOString())
        .order("created_at", { ascending: false })
        .limit(CATCH_UP_LIMIT);
      if (error) return;
      for (const row of ((data ?? []) as PullRequestAlertRow[]).reverse()) {
        receive(row);
      }
    };

    const startedAt = Date.now();
    channelSequence += 1;
    const channel = client
      .channel(`releasearc:pull-requests:${organizationId}:${channelSequence}`)
      .on<PullRequestAlertRow>(
        "postgres_changes",
        {
          event: "INSERT",
          filter: `organization_id=eq.${organizationId}`,
          schema: "public",
          table: "delivery_objects",
        },
        ({ new: row }) => receive(row),
      )
      .subscribe((status) => {
        if (!active) return;
        if (status !== REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) {
          droppedAt ??= Date.now();
          return;
        }
        if (droppedAt === null) return;
        // Never announce what happened before the site was opened.
        const since = Math.max(startedAt, droppedAt - CATCH_UP_MARGIN_MS);
        droppedAt = null;
        void catchUp(since);
      });

    return () => {
      if (!active) return;
      active = false;
      void Promise.resolve(client.removeChannel(channel)).catch(
        () => undefined,
      );
    };
  };
}

export const subscribeToPullRequests = createPullRequestSubscription();
