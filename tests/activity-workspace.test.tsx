// @vitest-environment jsdom

import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ActivityWorkspace } from "../apps/web/src/features/activity/activity-workspace.js";
import {
  deliveryFromRow,
  type DeliveryRepository,
  type DeliveryRow,
} from "../apps/web/src/features/activity/delivery-repository.js";
import {
  createProjectRealtime,
  type ProjectRealtimeClient,
  type ProjectRealtimeHandlers,
} from "../apps/web/src/features/activity/project-realtime.js";

function row(values: Partial<DeliveryRow> = {}): DeliveryRow {
  return {
    action: "opened",
    actor_login: "octocat",
    id: "delivery-1",
    kind: "pull_request",
    metadata: { number: 18, title: "Improve checkout" },
    occurred_at: new Date().toISOString(),
    ref: "refs/heads/feature/RA-42",
    status: "open",
    task_keys: ["RA-42"],
    url: "https://github.com/acme/checkout/pull/18",
    ...values,
  };
}

function setup(
  rows: DeliveryRow[],
  connection = { connected: true, needsReconnect: false },
) {
  const list = vi.fn<DeliveryRepository["list"]>(async () => ({
    deliveries: rows
      .map(deliveryFromRow)
      .filter((delivery) => delivery !== null),
    hasMore: false,
  }));
  let handlers: ProjectRealtimeHandlers | undefined;
  render(
    <MemoryRouter>
      <ActivityWorkspace
        repository={{ connection: async () => connection, list }}
        scope={{ organizationId: "organization-1", projectId: "project-1" }}
        subscribe={(_projectId, _tables, nextHandlers) => {
          handlers = nextHandlers;
          return () => undefined;
        }}
      />
    </MemoryRouter>,
  );
  return { handlers: () => handlers, list };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("live GitHub activity", () => {
  it("shows a delivery with its GitHub link, branch, and task", async () => {
    setup([row()]);
    const link = await screen.findByRole("link", {
      name: "#18 Improve checkout",
    });
    expect(link.getAttribute("href")).toContain("/pull/18");
    expect(screen.getByText("feature/RA-42")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "RA-42" }).getAttribute("href"),
    ).toBe("/app/tasks?q=RA-42");
  });

  it("adds new events without a manual refresh", async () => {
    const rows = [row()];
    const { handlers } = setup(rows);
    await screen.findByText("#18 Improve checkout");
    rows.unshift(
      row({ id: "2", kind: "check_run", metadata: { name: "Unit tests" } }),
    );
    act(() => handlers()?.onChange());
    expect(await screen.findByText("Unit tests")).toBeTruthy();
  });

  it("requests only the selected kind", async () => {
    const { list } = setup([row()]);
    await screen.findByText("#18 Improve checkout");
    fireEvent.click(screen.getByRole("button", { name: "Deployments" }));
    await vi.waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({ kind: "deployment" }),
      ),
    );
  });

  it("explains missing and unverified repository connections", async () => {
    setup([], { connected: false, needsReconnect: false });
    expect(await screen.findByText("Connect a GitHub repository")).toBeTruthy();
    cleanup();
    setup([row()], { connected: true, needsReconnect: true });
    expect(await screen.findByText("Reconnect it in Projects")).toBeTruthy();
  });

  it("names Vercel deployments", () => {
    const vercel = row({
      kind: "deployment",
      metadata: { environment: "Production", provider: "vercel" },
      status: "success",
    });
    expect(deliveryFromRow(vercel)).toMatchObject({
      title: "Vercel deployment to Production",
      tone: "success",
    });
  });

  it("does not link to unsafe deployment URLs", () => {
    expect(deliveryFromRow(row({ url: "javascript:alert(1)" }))?.url).toBe(
      null,
    );
  });
});

describe("project realtime", () => {
  it("groups bursts, polls while offline, and stops on cleanup", () => {
    vi.useFakeTimers();
    let change = () => undefined as void;
    let status: (value: string) => void = () => undefined;
    const channel = {
      on: (_type: string, _filter: unknown, callback: () => void) => {
        change = callback;
        return channel;
      },
      subscribe: (callback: (value: string) => void) => {
        status = callback;
        return channel;
      },
    };
    const client = {
      channel: () => channel,
      removeChannel: vi.fn(async () => "ok"),
    };
    const onChange = vi.fn();
    const onState = vi.fn();
    const unsubscribe = createProjectRealtime(
      client as unknown as ProjectRealtimeClient,
    )("project-1", ["delivery_objects"], { onChange, onState });

    status("SUBSCRIBED");
    change();
    change();
    vi.advanceTimersByTime(300);
    expect(onChange).toHaveBeenCalledTimes(1);

    status("CHANNEL_ERROR");
    expect(onState).toHaveBeenLastCalledWith("offline");
    vi.advanceTimersByTime(30_300);
    expect(onChange).toHaveBeenCalledTimes(2);

    unsubscribe();
    vi.advanceTimersByTime(60_000);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(client.removeChannel).toHaveBeenCalledOnce();
  });
});
