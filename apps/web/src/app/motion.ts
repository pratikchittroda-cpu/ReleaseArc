import { type RefObject, useEffect } from "react";

/**
 * Movement with real motion blur: each element is smeared along the direction
 * it is travelling, by as much as its speed calls for, and is sharp at rest.
 * CSS `blur()` softens every direction equally, so this uses an SVG filter.
 */

/** Share of a second the imaginary shutter stays open. */
const SHUTTER = 0.0075;
const MOST_BLUR = 22;
const SVG = "http://www.w3.org/2000/svg";

/** Safari draws SVG filters on the processor, too slowly to change each frame. */
const isSmearSlow = typeof window !== "undefined" && "GestureEvent" in window;

let defs: SVGSVGElement | null = null;
let filterCount = 0;

export function prefersStillness() {
  return (
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false
  );
}

/** Smears one element. Speeds are in pixels per second. */
export function createSmear(element: HTMLElement | SVGElement) {
  let blur: SVGElement | null = null;
  let filter: SVGElement | null = null;
  let shown = "";

  function build() {
    if (!defs?.isConnected) {
      defs = document.createElementNS(SVG, "svg");
      defs.setAttribute("aria-hidden", "true");
      defs.style.cssText = "height:0;position:absolute;width:0";
      document.body.append(defs);
    }
    filterCount += 1;
    filter = document.createElementNS(SVG, "filter");
    filter.id = `smear-${filterCount}`;
    for (const [name, value] of [
      ["x", "-30%"],
      ["y", "-30%"],
      ["width", "160%"],
      ["height", "160%"],
      ["color-interpolation-filters", "sRGB"],
    ] as const) {
      filter.setAttribute(name, value);
    }
    blur = document.createElementNS(SVG, "feGaussianBlur");
    filter.append(blur);
    defs.append(filter);
  }

  function clear() {
    element.style.filter = "";
    filter?.remove();
    blur = null;
    filter = null;
    shown = "";
  }

  return {
    clear,
    set(speedX: number, speedY = 0) {
      const amount = (speed: number) =>
        Math.min(MOST_BLUR, Math.abs(speed) * SHUTTER);
      const x = amount(speedX);
      const y = amount(speedY);
      if (isSmearSlow || Math.max(x, y) < 0.4) {
        if (filter) clear();
        return;
      }
      if (!filter) build();
      const next = `${x.toFixed(1)} ${y.toFixed(1)}`;
      if (next === shown) return;
      shown = next;
      blur?.setAttribute("stdDeviation", next);
      element.style.filter = `url(#${filter!.id})`;
    },
  };
}

/** How far apart the first and last copies of a trail may be, in pixels. */
const LONGEST_TRAIL = 32;

/**
 * Motion blur for something large that moves for a long time. Faint copies are
 * spread along its path, and only ever moved, so no browser has to redraw them.
 */
export function createTrail(copies: readonly HTMLElement[]) {
  let isShown = false;

  function clear() {
    for (const copy of copies) copy.style.visibility = "hidden";
    isShown = false;
  }

  // Each copy is fainter than the one below it, so that all count the same.
  for (const [index, copy] of copies.entries()) {
    copy.style.opacity = (1 / (index + 2)).toFixed(3);
  }
  clear();

  return {
    clear,
    set(speedX: number, speedY = 0) {
      const speed = Math.hypot(speedX, speedY);
      const length = Math.min(LONGEST_TRAIL, speed * SHUTTER * 3);
      if (length < 1.5) {
        if (isShown) clear();
        return;
      }
      for (const [index, copy] of copies.entries()) {
        // Alternate sides, so the trail is centred on the element itself.
        const side = index % 2 ? -1 : 1;
        const along =
          ((side * (Math.floor(index / 2) + 1)) / copies.length) * length;
        copy.style.transform = `translate(${((speedX / speed) * along).toFixed(1)}px, ${((speedY / speed) * along).toFixed(1)}px)`;
        if (!isShown) copy.style.visibility = "visible";
      }
      isShown = true;
    },
  };
}

const flights = new WeakMap<Element, () => void>();

/** Brings an element in from an offset and settles it where it belongs. */
export function fling(
  element: HTMLElement | SVGElement,
  fromX: number,
  fromY = 0,
  { delay = 0, fade = false } = {},
) {
  flights.get(element)?.();
  if (prefersStillness() || typeof requestAnimationFrame === "undefined") {
    return;
  }
  const smear = createSmear(element);
  const x = { at: fromX, v: 0 };
  const y = { at: fromY, v: 0 };
  const distance = Math.max(1, Math.hypot(fromX, fromY));
  let frame = 0;
  let last = 0;
  let wait = delay / 1000;

  function land() {
    cancelAnimationFrame(frame);
    smear.clear();
    element.style.transform = "";
    element.style.opacity = "";
    flights.delete(element);
  }

  function paint() {
    element.style.transform = `translate(${x.at}px, ${y.at}px)`;
    if (fade) {
      const left = Math.hypot(x.at, y.at) / distance;
      element.style.opacity = `${Math.min(1, 1.15 - left)}`;
    }
    smear.set(x.v, y.v);
  }

  function tick(now: number) {
    const elapsed = Math.min(0.034, last ? (now - last) / 1000 : 0.016);
    last = now;
    if (wait > 0) {
      wait -= elapsed;
      frame = requestAnimationFrame(tick);
      return;
    }
    const steps = Math.ceil(elapsed * 480);
    for (let step = 0; step < steps; step += 1) {
      for (const part of [x, y]) {
        part.v += ((0 - part.at) * 420 - part.v * 36) * (elapsed / steps);
        part.at += part.v * (elapsed / steps);
      }
    }
    if (
      Math.hypot(x.at, y.at) < 0.3 &&
      Math.max(Math.abs(x.v), Math.abs(y.v)) < 4
    ) {
      land();
      return;
    }
    paint();
    frame = requestAnimationFrame(tick);
  }

  flights.set(element, land);
  paint();
  frame = requestAnimationFrame(tick);
}

/** Flings each `[data-fling]` inside the container in as it scrolls into view. */
export function useFlingIn(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === "undefined") {
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting || !(target instanceof HTMLElement)) continue;
        observer.unobserve(target);
        fling(target, Number(target.dataset.fling), 0, {
          delay: Number(target.dataset.flingDelay ?? 0),
          fade: true,
        });
      }
    });
    root.current
      .querySelectorAll("[data-fling]")
      .forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [root]);
}
