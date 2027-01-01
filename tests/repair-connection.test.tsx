// @vitest-environment jsdom

import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { supabase } from "../apps/web/src/app/auth-client.js";
import { ProjectsPage } from "../apps/web/src/pages/projects-page.js";

const mocks = vi.hoisted(() => ({
  linkGithubIdentity: vi.fn(),
  selectProject: vi.fn(),
  project: { id: "project-1", key: "RA", name: "Release" },
}));

vi.mock("../apps/web/src/app/auth-context.js", () => ({
  useAuth: () => ({
    githubAuthEnabled: true,
    linkGithubIdentity: mocks.linkGithubIdentity,
    session: null,
    status: "authenticated",
  }),
}));
vi.mock("../apps/web/src/app/organization-context.js", () => ({
  useOrganization: () => ({
    selectedOrganization: { id: "org-1", role: "owner" },
    selectedOrganizationId: "org-1",
  }),
}));
vi.mock("../apps/web/src/app/project-context.js", () => ({
  useProject: () => ({
    error: null,
    isLoading: false,
    project: mocks.project,
    projects: [mocks.project],
    refreshProjects: vi.fn(),
    selectProject: mocks.selectProject,
  }),
}));
vi.mock("../apps/web/src/features/activity/project-realtime.js", () => ({
  subscribeToProject: () => () => undefined,
}));
vi.mock("../apps/web/src/app/user-directory.js", () => ({
  displayNameFor: () => "Someone",
  loadUserDirectory: () => Promise.resolve(new Map()),
}));

const url = "https://github.com/acme/app";
const rows: Record<string, unknown[]> = {
  repositories: [
    {
      default_branch: "main",
      github_repository_id: 1,
      id: "repo-1",
      name: "app",
      provider: "github",
      url,
    },
  ],
};

/** A stand-in for a Supabase query that can be chained and awaited. */
function query(table: string) {
  const result = Promise.resolve({ data: rows[table] ?? [], error: null });
  const chain = {
    eq: () => chain,
    order: () => chain,
    select: () => chain,
    then: result.then.bind(result),
  };
  return chain;
}

function signedInWith(token: string | undefined, scopes: string | null) {
  vi.spyOn(supabase.auth, "getSession").mockResolvedValue({
    data: { session: { provider_token: token } },
    error: null,
  } as never);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      scopes === null
        ? new Response("{}", { status: 401 })
        : new Response("{}", { headers: { "x-oauth-scopes": scopes } }),
    ),
  );
}

let invoke: ReturnType<typeof vi.fn>;

function renderPage() {
  render(
    <MemoryRouter>
      <ProjectsPage />
    </MemoryRouter>,
  );
}

async function clickRepair() {
  fireEvent.click(
    await screen.findByRole("button", { name: "Repair connection" }),
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
  mocks.linkGithubIdentity.mockReset().mockResolvedValue({ error: null });
  mocks.selectProject.mockReset();
  vi.spyOn(supabase, "from").mockImplementation(query as never);
  vi.spyOn(supabase, "rpc").mockResolvedValue({ data: [] } as never);
  invoke = vi.fn().mockResolvedValue({
    data: { webhook: { created: false } },
    error: null,
  });
  vi.spyOn(supabase, "functions", "get").mockReturnValue({ invoke } as never);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Repair connection", () => {
  it("repairs at once when GitHub already allows repository access", async () => {
    signedInWith("token", "repo, user:email");
    renderPage();
    await clickRepair();
    expect(await screen.findByText(/configuration refreshed/u)).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith("github-connect", {
      body: {
        github_access_token: "token",
        project_id: "project-1",
        repository_url: url,
      },
    });
    expect(mocks.linkGithubIdentity).not.toHaveBeenCalled();
  });

  it.each([
    ["only allows reading the email address", "user:email"],
    ["has expired", null],
  ])("asks GitHub again when the sign-in %s", async (_, scopes) => {
    signedInWith("token", scopes);
    renderPage();
    await clickRepair();
    await waitFor(() => expect(mocks.linkGithubIdentity).toHaveBeenCalled());
    expect(invoke).not.toHaveBeenCalled();
  });

  it("finishes by itself after returning from GitHub, once", async () => {
    signedInWith(undefined, "");
    renderPage();
    await clickRepair();
    await waitFor(() => expect(mocks.linkGithubIdentity).toHaveBeenCalled());
    cleanup();

    signedInWith("token", "repo");
    renderPage();
    expect(await screen.findByText(/configuration refreshed/u)).toBeTruthy();
    expect(invoke).toHaveBeenCalledTimes(1);
    cleanup();

    renderPage();
    await screen.findByRole("button", { name: "Repair connection" });
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("does not loop when GitHub access was not granted", async () => {
    signedInWith("token", "user:email");
    renderPage();
    await clickRepair();
    await waitFor(() =>
      expect(mocks.linkGithubIdentity).toHaveBeenCalledTimes(1),
    );
    cleanup();

    renderPage();
    expect(await screen.findByText(/did not grant/u)).toBeTruthy();
    expect(mocks.linkGithubIdentity).toHaveBeenCalledTimes(1);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("shows a failure next to the button", async () => {
    signedInWith("token", "repo");
    invoke.mockResolvedValue({
      data: null,
      error: {
        context: new Response(JSON.stringify({ error: "Repository is gone." })),
        message: "failed",
      },
    });
    renderPage();
    await clickRepair();
    const alert = await screen.findByText("Repository is gone.");
    expect(alert.closest(".github-setup-panel")).toBeTruthy();
  });
});
