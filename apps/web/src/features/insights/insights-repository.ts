import type { SupabaseClient } from "@supabase/supabase-js";

import { supabase } from "../../app/auth-client.js";
import type { DeliveryScope } from "../activity/delivery-repository.js";
import { HISTORY_DAYS, INSIGHT_DAYS, type InsightRow } from "./insights.js";

export interface InsightHistory {
  /** True when there was more history than one page view should load. */
  isPartial: boolean;
  rows: InsightRow[];
}

export type LoadInsightHistory = (
  scope: DeliveryScope,
) => Promise<InsightHistory>;

// The API returns at most 1,000 rows for one request.
const PAGE_ROWS = 1_000;
const MAX_PAGES = 4;
const DAY_MS = 86_400_000;

export function createInsightHistoryLoader(
  client: SupabaseClient = supabase,
): LoadInsightHistory {
  return async ({ organizationId, projectId }) => {
    const read = async (kinds: string[], days: number) => {
      const since = new Date(Date.now() - days * DAY_MS).toISOString();
      const rows: InsightRow[] = [];
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const { data, error } = await client
          .from("delivery_objects")
          .select(
            "action, actor_login, kind, metadata, occurred_at, ref, repository_id, status, url",
          )
          .eq("organization_id", organizationId)
          .eq("project_id", projectId)
          .in("kind", kinds)
          .gte("occurred_at", since)
          .order("occurred_at", { ascending: false })
          .order("id", { ascending: false })
          .range(page * PAGE_ROWS, (page + 1) * PAGE_ROWS - 1);
        if (error) throw new Error(error.message);
        rows.push(...((data ?? []) as InsightRow[]));
        if ((data ?? []).length < PAGE_ROWS) return { isPartial: false, rows };
      }
      return { isPartial: true, rows };
    };
    const parts = await Promise.all([
      read(["pull_request", "review", "release"], HISTORY_DAYS),
      read(["commit"], HISTORY_DAYS),
      read(["check_run"], INSIGHT_DAYS),
    ]);
    return {
      isPartial: parts.some(({ isPartial }) => isPartial),
      rows: parts.flatMap(({ rows }) => rows),
    };
  };
}

export const loadInsightHistory = createInsightHistoryLoader();
