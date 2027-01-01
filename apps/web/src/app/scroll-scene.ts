import { type RefObject, useEffect, useRef } from "react";

import { prefersStillness } from "./motion.js";

const canPlay = () =>
  typeof IntersectionObserver !== "undefined" && !prefersStillness();

/** Where an element sits on the page, ignoring any transform on it. */
function layoutTop(element: HTMLElement) {
  let top = 0;
  let part: Element | null = element;
  while (part instanceof HTMLElement) {
    top += part.offsetTop;
    part = part.offsetParent;
  }
  return top;
}

/** 0 as an element enters at the foot of the window, 1 once it has settled. */
export function passOf(element: HTMLElement, settle = 0.4) {
  const height = window.innerHeight;
  const travelled = window.scrollY + height - layoutTop(element);
  return Math.min(1, Math.max(0, travelled / (height * (1 - settle))));
}

/**
 * Ties every `[data-scrub]` inside the container to the scroll by writing
 * `--pass` on it, from 0 to 1. CSS reads it as `var(--pass, 1)`, so without
 * this everything is simply in its place. The attribute's value is how far down
 * the window the element settles.
 */
export function useScrubs(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!root.current || !canPlay()) return undefined;
    const shown = new Map<HTMLElement, number>();
    const seen = new Set<HTMLElement>();
    let frame = 0;
    let last = 0;

    function tick(now: number) {
      const elapsed = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
      last = now;
      let isMoving = false;
      for (const element of seen) {
        const to = passOf(element, Number(element.dataset.scrub) || 0.4);
        const from = shown.get(element) ?? to;
        let at = from + (to - from) * (1 - Math.exp(-elapsed * 11));
        if (Math.abs(to - at) < 0.0008) at = to;
        else isMoving = true;
        shown.set(element, at);
        element.style.setProperty("--pass", at.toFixed(4));
      }
      frame = isMoving ? requestAnimationFrame(tick) : 0;
    }

    function wake() {
      if (frame || !seen.size) return;
      last = 0;
      frame = requestAnimationFrame(tick);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const { isIntersecting, target } of entries) {
          const element = target as HTMLElement;
          if (isIntersecting) {
            seen.add(element);
            continue;
          }
          seen.delete(element);
          const pass = passOf(element, Number(element.dataset.scrub) || 0.4);
          shown.set(element, pass);
          element.style.setProperty("--pass", pass.toFixed(4));
        }
        wake();
      },
      { rootMargin: "25% 0px" },
    );
    root.current
      .querySelectorAll("[data-scrub]")
      .forEach((element) => observer.observe(element));
    window.addEventListener("scroll", wake, { passive: true });
    window.addEventListener("resize", wake);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", wake);
      window.removeEventListener("resize", wake);
    };
  }, [root]);
}

/** Runs steps one after another, and can be stopped between any two. */
export function createScript() {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  return {
    at(delay: number, step: () => void) {
      const timer = setTimeout(() => {
        timers.delete(timer);
        step();
      }, delay);
      timers.add(timer);
    },
    stop() {
      timers.forEach(clearTimeout);
      timers.clear();
    },
  };
}

type Script = ReturnType<typeof createScript>;

/**
 * Plays a short demonstration the first time an element is properly in view.
 * `prepare` sets the opening state while it is still out of sight. Returns a
 * function that stops it, for when the visitor takes over. Nothing plays, and
 * nothing is prepared, if the element is already in view or motion is off.
 */
export function useArrival(
  root: RefObject<HTMLElement | null>,
  { play, prepare }: { play: (script: Script) => void; prepare?: () => void },
) {
  const latest = useRef({ play, prepare });
  const stop = useRef(() => {});

  useEffect(() => {
    const element = root.current;
    if (!element || !canPlay()) return undefined;
    if (element.getBoundingClientRect().top < window.innerHeight) {
      return undefined;
    }
    const script = createScript();
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        observer.disconnect();
        latest.current.play(script);
      },
      { rootMargin: "0px 0px -28% 0px" },
    );
    latest.current.prepare?.();
    observer.observe(element);
    stop.current = () => {
      observer.disconnect();
      script.stop();
    };
    return () => stop.current();
  }, [root]);

  return stop;
}

/** Punches elements in one after another. */
export function punchIn(elements: Iterable<Element>, gap = 40, delay = 0) {
  [...elements].forEach((element, index) => {
    element.animate?.(
      [
        { opacity: 0, transform: "scale(2.1)" },
        { offset: 0.6, opacity: 1, transform: "scale(0.86)" },
        { opacity: 1, transform: "scale(1)" },
      ],
      {
        delay: delay + index * gap,
        duration: 260,
        easing: "cubic-bezier(.2,.8,.2,1)",
        fill: "backwards",
      },
    );
  });
}
