// @vitest-environment jsdom

import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { supabase } from "../apps/web/src/app/auth-client.js";
import { ProjectAutomation } from "../apps/web/src/features/automation/project-automation.js";
import {
  waitingFromRow,
  WaitingForReview,
  waitingTime,
} from "../apps/web/src/features/dashboard/waiting-for-review.js";

let slack: unknown[] | null;
let movesTasks: boolean | undefined;
const update = vi.fn();
const rpc = vi.fn();

beforeEach(() => {
  slack = [];
  movesTasks = true;
  update.mockReset().mockReturnValue({ eq: async () => ({ error: null }) });
  rpc.mockReset().mockImplementation(async (name: string) => {
    if (name !== "get_slack_alerts") return { data: null, error: null };
    return slack
      ? { data: slack, error: null }
      : { data: null, error: { message: "function not found" } };
  });
  vi.spyOn(supabase, "rpc").mockImplementation(rpc as never);
  vi.spyOn(supabase, "from").mockReturnValue({
    select: () => ({
      eq: async () =>
        movesTasks === undefined
          ? { data: null, error: { message: "column not found" } }
          : { data: [{ auto_move_tasks: movesTasks }], error: null },
    }),
    update,
  } as never);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const show = (canAdminister = true) =>
  render(
    <ProjectAutomation
      canAdminister={canAdminister}
      organizationId="org-1"
      projectId="project-1"
    />,
  );

describe("project automation", () => {
  it("turns automatic task moves off", async () => {
    show();
    fireEvent.click(
      await screen.findByRole("checkbox", { name: /Move tasks/u }),
    );
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith({ auto_move_tasks: false }),
    );
  });

  it("connects Slack and clears the private URL from the form", async () => {
    show();
    const input = (await screen.findByLabelText(
      "Slack webhook URL",
    )) as HTMLInputElement;
    expect(input.type).toBe("password");
    const url = "https://hooks.slack.com/services/T0/B0/example";
    fireEvent.change(input, { target: { value: url } });
    slack = [{ stuck_after_hours: 24, weekly_summary: true }];
    fireEvent.click(screen.getByRole("button", { name: "Connect Slack" }));
    await screen.findByText("Slack alerts saved.");
    expect(rpc).toHaveBeenCalledWith("save_slack_alerts", {
      new_stuck_after_hours: 24,
      new_webhook_url: url,
      new_weekly_summary: true,
      target_organization_id: "org-1",
      target_project_id: "project-1",
    });
    expect(input.value).toBe("");
    expect(screen.getByRole("button", { name: "Send a test" })).toBeTruthy();
  });

  it("only lets owners and admins change it", async () => {
    show(false);
    const choice = (await screen.findByRole("checkbox")) as HTMLInputElement;
    expect(choice.disabled).toBe(true);
    expect(screen.queryByLabelText("Slack webhook URL")).toBeNull();
  });

  it("stays hidden until the database supports it", async () => {
    slack = null;
    movesTasks = undefined;
    const { container } = show();
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    await Promise.resolve();
    expect(container.innerHTML).toBe("");
  });
});

describe("waiting for review", () => {
  const pullRequest = (number: number, hours: number) =>
    waitingFromRow({
      author: "ann",
      branch: "feature",
      pull_request_number: number,
      repository_id: "one",
      title: "Pay",
      url: number === 1 ? "javascript:alert(1)" : "https://github.com/a/b",
      waiting_since: new Date(Date.now() - hours * 3_600_000).toISOString(),
    });

  it("shows each wait and links only to web pages", () => {
    render(
      <WaitingForReview
        pullRequests={[pullRequest(1, 80), pullRequest(2, 1)]}
      />,
    );
    expect(screen.getByText("3 days")).toBeTruthy();
    expect(screen.getByText("1 hour")).toBeTruthy();
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("says when nothing waits", () => {
    render(<WaitingForReview pullRequests={[]} />);
    expect(screen.getByText("No pull request is waiting")).toBeTruthy();
    expect(waitingTime(new Date().toISOString())).toBe("Under an hour");
  });
});
