import {
  REALTIME_SUBSCRIBE_STATES,
  type SupabaseClient,
} from "@supabase/supabase-js";

import { supabase } from "../../app/auth-client.js";

export type ProjectRealtimeTable = "delivery_objects" | "task_events" | "tasks";
export type ProjectRealtimeState = "connecting" | "live" | "offline";

export interface ProjectRealtimeHandlers {
  onChange: () => void;
  onState?: (state: ProjectRealtimeState) => void;
}

export type ProjectRealtimeClient = Pick<
  SupabaseClient,
  "channel" | "removeChannel"
>;

export type SubscribeToProject = (
  projectId: string,
  tables: readonly ProjectRealtimeTable[],
  handlers: ProjectRealtimeHandlers,
) => () => void;

// One push can store many rows, so changes are grouped into a single reload.
const CHANGE_DELAY_MS = 300;
// Keeps the view current when Realtime is unavailable.
const OFFLINE_POLL_MS = 30_000;
let channelSequence = 0;

export function createProjectRealtime(
  client: ProjectRealtimeClient = supabase,
): SubscribeToProject {
  return (projectId, tables, { onChange, onState }) => {
    let active = true;
    let established = false;
    let changeTimer: ReturnType<typeof setTimeout> | undefined;
    let pollTimer: ReturnType<typeof setInterval> | undefined;

    const scheduleChange = () => {
      if (!active || changeTimer) return;
      changeTimer = setTimeout(() => {
        changeTimer = undefined;
        if (active) onChange();
      }, CHANGE_DELAY_MS);
    };

    // Unique names keep a remount from reusing a channel that is still closing.
    channelSequence += 1;
    const channel = client.channel(
      `releasearc:project:${projectId}:${channelSequence}`,
    );
    for (const table of tables) {
      channel.on(
        "postgres_changes",
        {
          event: "*",
          filter: `project_id=eq.${projectId}`,
          schema: "public",
          table,
        },
        scheduleChange,
      );
    }
    onState?.("connecting");
    channel.subscribe((status) => {
      if (!active) return;
      if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) {
        clearInterval(pollTimer);
        pollTimer = undefined;
        onState?.("live");
        if (established) scheduleChange();
        established = true;
        return;
      }
      established = true;
      onState?.("offline");
      pollTimer ??= setInterval(scheduleChange, OFFLINE_POLL_MS);
    });

    return () => {
      if (!active) return;
      active = false;
      clearTimeout(changeTimer);
      clearInterval(pollTimer);
      void Promise.resolve(client.removeChannel(channel)).catch(
        () => undefined,
      );
    };
  };
}

export const subscribeToProject = createProjectRealtime();
