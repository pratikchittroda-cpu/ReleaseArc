// @vitest-environment jsdom

import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LandingPage } from "../apps/web/src/pages/landing-page.js";

window.scrollTo = vi.fn() as typeof window.scrollTo;
afterEach(cleanup);

describe("public landing page", () => {
  it("switches the product preview when a different tab is selected", () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );

    const panel = screen.getByRole("tabpanel");

    expect(panel.textContent).toContain("Do this next");
    expect(panel.textContent).toContain("Sample data");

    fireEvent.click(screen.getByRole("tab", { name: "Activity" }));

    expect(panel.textContent).not.toContain("Do this next");
    expect(panel.textContent).toContain("Unit tests");
  });

  it("tells the story in order and lets a keyboard ask for the reviewer", () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );

    const story = screen.getByRole("region", {
      name: "See what’s holding up your release.",
    });
    const beats = [...story.querySelectorAll("[data-beat] h2")].map(
      (heading) => heading.textContent,
    );
    expect(beats[0]).toBe("It started as one small ticket.");
    expect(beats.at(-1)).toBe("Version 1.4 is out.");
    expect(
      screen.getByRole("button", { name: "Show the release stage" }),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Hold to ask for a reviewer" }),
    );

    expect(screen.getByRole("button", { name: "Reviewer asked" })).toBeTruthy();
    expect(screen.getByText(/The ticket is moving again/)).toBeTruthy();
  });

  it("sends a sample card on to the next column", () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("tab", { name: "Board" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Move Retry payments to Completed" }),
    );

    expect(screen.getByText("Retry payments moved to Completed")).toBeTruthy();
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Move Retry payments to Planned",
    );
  });

  it("finds the task key in a branch name as it is typed", () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );
    const branch = screen.getByLabelText(/Try a branch name/);

    fireEvent.change(branch, { target: { value: "fix/shop-7-cart" } });
    expect(screen.getByText("Attaches to SHOP-7")).toBeTruthy();

    fireEvent.change(branch, { target: { value: "fix/cart" } });
    expect(screen.getByText("No task key yet")).toBeTruthy();
  });

  it("adds up the roadmap as a row of tasks is finished", () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByRole("slider", { name: /Team accounts/ }), {
      target: { value: "8" },
    });

    expect(screen.getByText(/The whole roadmap is now 70% done/)).toBeTruthy();
  });
});
