// @vitest-environment jsdom

import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DesktopAlertsControl } from "../apps/web/src/features/alerts/desktop-alerts.js";
import {
  alertFromRow,
  createPullRequestSubscription,
  type PullRequestAlert,
  type PullRequestAlertRow,
} from "../apps/web/src/features/alerts/pull-request-alerts.js";
import { PullRequestToasts } from "../apps/web/src/features/alerts/pull-request-toasts.js";

function row(values: Partial<PullRequestAlertRow> = {}): PullRequestAlertRow {
  return {
    action: "closed",
    actor_login: "octocat",
    id: "delivery-1",
    kind: "pull_request",
    metadata: { number: 18, title: "Improve checkout" },
    occurred_at: "2027-01-01T10:00:00.000Z",
    project_id: "project-1",
    ref: "feature/RA-42",
    status: "merged",
    task_keys: [],
    url: "https://github.com/acme/checkout/pull/18",
    ...values,
  };
}

function fakeClient(missed: PullRequestAlertRow[] = []) {
  let insert: (payload: { new: PullRequestAlertRow }) => void = () => undefined;
  let status: (value: string) => void = () => undefined;
  const channel = {
    on: vi.fn((_type, _filter, callback) => {
      insert = callback;
      return channel;
    }),
    subscribe: vi.fn((callback) => {
      status = callback;
      return channel;
    }),
  };
  const query = {
    eq: () => query,
    gte: vi.fn(() => query),
    limit: async () => ({ data: missed, error: null }),
    order: () => query,
    select: () => query,
  };
  const from = vi.fn(() => query);
  return {
    channel,
    client: {
      channel: () => channel,
      from,
      removeChannel: async () => "ok",
    } as unknown as SupabaseClient,
    from,
    insert: (next: PullRequestAlertRow) => insert({ new: next }),
    query,
    status: (value: string) => status(value),
  };
}

function showToasts() {
  let send: (alert: PullRequestAlert) => void = () => undefined;
  const subscribe = (
    _organizationId: string,
    onAlert: (alert: PullRequestAlert) => void,
  ) => {
    send = onAlert;
    return () => undefined;
  };
  render(
    <PullRequestToasts
      organizationId="organization-1"
      projects={[{ id: "project-1", key: "RA", name: "Checkout" }]}
      subscribe={subscribe}
    />,
  );
  return (alert: PullRequestAlert | null) =>
    act(() => {
      if (alert) send(alert);
    });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("pull request alerts", () => {
  it.each([
    [{ action: "closed", status: "merged" }, "merged"],
    [{ action: "opened", status: "open" }, "opened"],
    [{ action: "reopened", status: "open" }, "opened"],
    [{ action: "closed", status: "closed" }, undefined],
    [{ action: "labeled", status: "merged" }, undefined],
    [{ action: "synchronize", status: "open" }, undefined],
    [{ action: "pushed", kind: "commit", status: "pushed" }, undefined],
  ])("maps %o to %s", (values, event) => {
    expect(alertFromRow(row(values))?.event).toBe(event);
  });

  it("listens to the whole organization and announces each event once", () => {
    const fake = fakeClient();
    const onAlert = vi.fn();
    const stop = createPullRequestSubscription(fake.client)("org-1", onAlert);
    expect(fake.channel.on.mock.calls[0]?.[1]).toEqual({
      event: "INSERT",
      filter: "organization_id=eq.org-1",
      schema: "public",
      table: "delivery_objects",
    });
    fake.status("SUBSCRIBED");
    fake.insert(row());
    fake.insert(row());
    expect(onAlert).toHaveBeenCalledTimes(1);
    expect(fake.from).not.toHaveBeenCalled();
    stop();
    fake.insert(row({ id: "delivery-2" }));
    expect(onAlert).toHaveBeenCalledTimes(1);
  });

  it("catches up after a dropped connection, but not past the page opening", async () => {
    vi.setSystemTime("2027-01-01T10:00:00.000Z");
    const fake = fakeClient([row({ id: "missed" }), row({ id: "delivery-1" })]);
    const onAlert = vi.fn();
    createPullRequestSubscription(fake.client)("org-1", onAlert);
    fake.status("SUBSCRIBED");
    fake.insert(row());
    vi.advanceTimersByTime(10_000);
    fake.status("CHANNEL_ERROR");
    fake.status("SUBSCRIBED");
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.query.gte).toHaveBeenCalledWith(
      "created_at",
      "2027-01-01T10:00:00.000Z",
    );
    expect(onAlert.mock.calls.map(([alert]) => alert.id)).toEqual([
      "delivery-1",
      "missed",
    ]);
  });

  it("shows a pop-up that links to GitHub and closes itself", () => {
    const send = showToasts();
    send(alertFromRow(row()));
    expect(screen.getByText("Pull request merged")).toBeTruthy();
    expect(
      screen.getByText("#18 Improve checkout · by octocat · Checkout"),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "View on GitHub" }).getAttribute("href"),
    ).toContain("/pull/18");
    act(() => vi.advanceTimersByTime(8_000));
    expect(screen.queryByText("Pull request merged")).toBeNull();
  });

  it("can be dismissed", () => {
    const send = showToasts();
    send(alertFromRow(row({ action: "opened", status: "open" })));
    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss notification" }),
    );
    expect(screen.queryByText("Pull request opened")).toBeNull();
  });

  it("keeps the pop-up and sends a desktop alert while the tab is hidden", () => {
    const desktop = vi.fn();
    class FakeNotification {
      static permission = "granted";
      constructor(...values: unknown[]) {
        desktop(...values);
      }
    }
    vi.stubGlobal("Notification", FakeNotification);
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const send = showToasts();
    send(alertFromRow(row()));
    expect(desktop).toHaveBeenCalledWith("Pull request merged", {
      body: "#18 Improve checkout · by octocat · Checkout",
      tag: "delivery-1",
    });
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByText("Pull request merged")).toBeTruthy();

    hidden.mockReturnValue(false);
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    fireEvent(document, new Event("visibilitychange"));
    send(alertFromRow(row({ id: "delivery-2" })));
    expect(desktop).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(8_000));
    expect(screen.queryByText("Pull request merged")).toBeNull();
  });

  it("asks for desktop permission only when the button is used", async () => {
    const requestPermission = vi.fn(async () => "granted");
    vi.stubGlobal("Notification", { permission: "default", requestPermission });
    render(<DesktopAlertsControl />);
    expect(requestPermission).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Turn on desktop alerts" }),
      );
    });
    expect(screen.getByText("Desktop alerts are on")).toBeTruthy();
  });
});
