import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { useGlidingPill } from "./gliding-pill.js";

const sections = [
  { id: "product", label: "Product" },
  { id: "how-it-works", label: "How it works" },
  { id: "principles", label: "Privacy" },
] as const;

/** Where the page is: the section being read, and whether the bar is on night. */
function readPlace() {
  const line = window.innerHeight * 0.4;
  let section = -1;
  sections.forEach(({ id }, index) => {
    const top = document.getElementById(id)?.getBoundingClientRect().top;
    if (top !== undefined && top <= line) section = index;
  });
  const night = document.querySelector("[data-night]")?.getBoundingClientRect();
  return { isNight: Boolean(night && night.bottom > 44), section };
}

/**
 * A bar that floats over the page. It is clear over anything marked
 * `[data-night]`, and a light panel everywhere else.
 */
export function PublicHeader({ brand }: { brand: ReactNode }) {
  const [place, setPlace] = useState({ isNight: true, section: -1 });
  const nav = useRef<HTMLElement>(null);
  useGlidingPill(nav, place.section, "x");

  useEffect(() => {
    function read() {
      const next = readPlace();
      setPlace((current) =>
        current.isNight === next.isNight && current.section === next.section
          ? current
          : next,
      );
    }
    read();
    // The story can turn from night to day a moment after scrolling stops.
    const watcher = new MutationObserver(read);
    watcher.observe(document.body, {
      attributeFilter: ["data-night"],
      subtree: true,
    });
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    return () => {
      watcher.disconnect();
      window.removeEventListener("scroll", read);
      window.removeEventListener("resize", read);
    };
  }, []);

  return (
    <header
      className="public-header"
      data-over={place.isNight ? "night" : "day"}
    >
      {brand}
      <nav aria-label="Public page navigation" className="public-nav" ref={nav}>
        <span aria-hidden="true" className="tab-pill" data-pill />
        <span aria-hidden="true" className="tab-glow" data-glow />
        {sections.map(({ id, label }, index) => (
          <a
            aria-current={index === place.section ? "location" : undefined}
            data-tab
            href={`#${id}`}
            key={id}
          >
            <span>{label}</span>
          </a>
        ))}
      </nav>
      <Link className="button button-lime button-small" to="/auth/login">
        Sign in
      </Link>
    </header>
  );
}
