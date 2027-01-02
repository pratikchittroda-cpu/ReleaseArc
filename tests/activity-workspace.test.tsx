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
  branchNames,
  createDeliveryRepository,
  deliveryFromRow,
  pullRequestsInState,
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
        repository={{
          branches: async () => ["feature/RA-42", "main"],
          connection: async () => connection,
          list,
        }}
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
    expect(
      screen.getByText("feature/RA-42", { selector: "code" }),
    ).toBeTruthy();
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

  it("filters pull requests by status and source branch", async () => {
    const { list } = setup([row()]);
    await screen.findByText("#18 Improve checkout");
    expect(screen.queryByLabelText("Status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Pull requests" }));
    fireEvent.change(screen.getByLabelText("Status"), {
      target: { value: "not_merged" },
    });
    fireEvent.change(screen.getByLabelText("From branch"), {
      target: { value: "main" },
    });
    await vi.waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({
          branch: "main",
          kind: "pull_request",
          state: "not_merged",
        }),
      ),
    );

    // Status belongs to pull requests; the branch applies to every kind.
    fireEvent.click(screen.getByRole("button", { name: "Commits" }));
    await vi.waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({
          branch: "main",
          kind: "commit",
          state: null,
        }),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await vi.waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({ branch: null, kind: "commit" }),
      ),
    );
  });

  it("says when nothing matches the filters", async () => {
    const rows = [row()];
    setup(rows);
    await screen.findByText("#18 Improve checkout");
    rows.length = 0;
    fireEvent.change(screen.getByLabelText("Branch"), {
      target: { value: "main" },
    });
    expect(
      await screen.findByText("No activity matches these filters."),
    ).toBeTruthy();
  });

  it("uses each pull request's newest status", () => {
    const pullRequest = (
      id: string,
      number: number,
      status: string,
      repository_id = "repository-1",
    ) =>
      deliveryFromRow(
        row({ id, metadata: { number }, repository_id, status }),
      )!;
    const events = [
      pullRequest("merged-2", 2, "merged"),
      pullRequest("closed-3", 3, "closed"),
      pullRequest("open-4", 4, "open"),
      pullRequest("old-3", 3, "open"),
      pullRequest("old-2", 2, "opened"),
      pullRequest("other-repository", 2, "open", "repository-2"),
      deliveryFromRow(row({ id: "commit", kind: "commit" }))!,
    ];
    const ids = (state: Parameters<typeof pullRequestsInState>[1]) =>
      pullRequestsInState(events, state).map(({ id }) => id);
    expect(ids("merged")).toEqual(["merged-2"]);
    expect(ids("closed")).toEqual(["closed-3"]);
    expect(ids("open")).toEqual(["open-4", "other-repository"]);
    expect(ids("not_merged")).toEqual([
      "closed-3",
      "open-4",
      "other-repository",
    ]);
  });

  it("lists each branch once, without tags or commit IDs", () => {
    expect(
      branchNames([
        { kind: "commit", ref: "refs/heads/main" },
        { kind: "check_run", ref: "main" },
        { kind: "pull_request", ref: "feature/RA-42" },
        { kind: "release", ref: "v1.0" },
        { kind: "commit", ref: "refs/tags/v1.0" },
        { kind: "deployment", ref: "a".repeat(40) },
        { kind: "branch", ref: null },
      ]),
    ).toEqual(["main", "feature/RA-42"]);
  });

  it("finds a branch under both stored names and pages the results", async () => {
    const calls: unknown[][] = [];
    const rows = [1, 2, 3].map((number) =>
      row({ id: `pr-${number}`, metadata: { number }, status: "merged" }),
    );
    const query: unknown = new Proxy(
      {},
      {
        get: (_target, name) =>
          name === "then"
            ? (resolve: (value: unknown) => void) =>
                resolve({ data: rows, error: null })
            : (...args: unknown[]) => {
                calls.push([name, ...args]);
                return query;
              },
      },
    );
    const repository = createDeliveryRepository({
      from: () => query,
    } as unknown as Parameters<typeof createDeliveryRepository>[0]);
    const page = await repository.list(
      { organizationId: "organization-1", projectId: "project-1" },
      { branch: "main", kind: "pull_request", limit: 2, state: "merged" },
    );
    expect(calls).toContainEqual(["in", "ref", ["main", "refs/heads/main"]]);
    expect(page.deliveries.map(({ id }) => id)).toEqual(["pr-1", "pr-2"]);
    expect(page.hasMore).toBe(true);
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
