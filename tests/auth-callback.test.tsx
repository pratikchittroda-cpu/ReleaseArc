// @vitest-environment jsdom

import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@supabase/supabase-js";

import { supabase } from "../apps/web/src/app/auth-client.js";
import { AuthProvider } from "../apps/web/src/app/auth-context.js";
import { AuthLayout } from "../apps/web/src/app/layouts.js";
import { AuthCallbackPage } from "../apps/web/src/pages/auth-callback-page.js";

function renderCallback(url: string, session: Session | null) {
  vi.spyOn(supabase.auth, "getSession").mockResolvedValue({
    data: { session },
    error: null,
  } as Awaited<ReturnType<typeof supabase.auth.getSession>>);
  render(
    <AuthProvider initialStatus={session ? "authenticated" : "signed_out"}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route element={<AuthLayout />} path="/auth">
            <Route element={<AuthCallbackPage />} path="callback" />
          </Route>
          <Route element={<div>dashboard</div>} path="/app" />
          <Route element={<div>projects</div>} path="/app/projects" />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("sign-in callback", () => {
  const session = { user: { id: "user-1" } } as Session;

  it("accepts a session delivered without a code", async () => {
    renderCallback("/auth/callback", session);
    expect(await screen.findByText("dashboard")).toBeTruthy();
  });

  it("returns to Projects after GitHub authorization", async () => {
    renderCallback("/auth/callback?next=%2Fapp%2Fprojects", session);
    expect(await screen.findByText("projects")).toBeTruthy();
  });

  it("explains an expired link", async () => {
    renderCallback("/auth/callback", null);
    expect(await screen.findByText(/missing or expired/u)).toBeTruthy();
  });
});
