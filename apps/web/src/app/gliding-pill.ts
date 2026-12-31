import { type RefObject, useLayoutEffect, useRef } from "react";

import { createSmear, prefersStillness } from "./motion.js";

/**
 * The pill behind a row or column of tabs: its front edge leads, its back edge
 * catches up, and a soft glow follows the pointer. The springs write straight
 * to the page, so React does not re-render while the pill moves.
 *
 * Mark up the container with `[data-pill]`, `[data-glow]` and one `[data-tab]`
 * per tab. The container must be the tabs' offset parent.
 */
interface Spring {
  v: number;
  x: number;
}

type Axis = "x" | "y";

const LEAD = [1500, 74] as const;
const TRAIL = [820, 54] as const;
const GLOW = [1300, 70] as const;

const spring = (x: number): Spring => ({ v: 0, x });

function createMotion(root: HTMLElement, start: number, axis: Axis) {
  const pill = root.querySelector<HTMLElement>("[data-pill]");
  const glow = root.querySelector<HTMLElement>("[data-glow]");
  const tabs = [...root.querySelectorAll<HTMLElement>("[data-tab]")];
  const measure = () =>
    tabs.map((tab) =>
      axis === "y"
        ? { size: tab.offsetHeight, start: tab.offsetTop }
        : { size: tab.offsetWidth, start: tab.offsetLeft },
    );

  let boxes = measure();
  let active = start;
  let direction = 1;
  let frame = 0;
  let hover = -1;
  let last = 0;
  const front = spring(boxes[active]?.start ?? 0);
  const back = spring((boxes[active]?.start ?? 0) + (boxes[active]?.size ?? 0));
  const light = spring(0);
  const smear = pill ? createSmear(pill) : null;

  function place(element: HTMLElement | null, from: number, size: number) {
    if (!element) return;
    element.style.transform =
      axis === "y" ? `translateY(${from}px)` : `translateX(${from}px)`;
    element.style[axis === "y" ? "height" : "width"] = `${size}px`;
  }

  function paint() {
    const least = (boxes[active]?.size ?? 0) * 0.8;
    const from = Math.min(front.x, back.x - least);
    const to = back.x;
    place(pill, from, to - from);
    if (pill) pill.style.opacity = active < 0 ? "0" : "1";
    place(glow, light.x, boxes[hover]?.size ?? boxes[0]?.size ?? 0);
    // Each name changes colour by as much of it as the pill covers.
    boxes.forEach((box, index) => {
      const overlap =
        Math.min(to, box.start + box.size) - Math.max(from, box.start);
      const covered =
        active < 0 || !box.size
          ? 0
          : Math.max(0, Math.min(1, overlap / box.size));
      tabs[index]?.style.setProperty(
        "--covered",
        `${Math.round(covered * covered * (3 - 2 * covered) * 100)}%`,
      );
    });
  }

  function tick(now: number) {
    frame = 0;
    const box = boxes[active];
    const targets: Array<[Spring, number, readonly [number, number]]> = [
      [front, box?.start ?? front.x, direction < 0 ? LEAD : TRAIL],
      [back, box ? box.start + box.size : back.x, direction > 0 ? LEAD : TRAIL],
      [light, boxes[hover]?.start ?? light.x, GLOW],
    ];
    const elapsed = Math.min(0.034, last ? (now - last) / 1000 : 0.016);
    const steps = Math.max(1, Math.ceil(elapsed * 600));
    const slice = elapsed / steps;
    for (let step = 0; step < steps; step += 1) {
      for (const [part, to, [stiffness, damping]] of targets) {
        part.v += ((to - part.x) * stiffness - part.v * damping) * slice;
        part.x += part.v * slice;
      }
    }
    last = now;
    const isMoving =
      !prefersStillness() &&
      targets.some(
        ([part, to]) => Math.abs(part.x - to) > 0.1 || Math.abs(part.v) > 1,
      );
    if (!isMoving) {
      for (const [part, to] of targets) Object.assign(part, spring(to));
    }
    paint();
    const speed = (front.v + back.v) / 2;
    smear?.set(axis === "x" ? speed : 0, axis === "y" ? speed : 0);
    if (isMoving) frame = requestAnimationFrame(tick);
  }

  function wake() {
    if (frame) return;
    last = 0;
    frame = requestAnimationFrame(tick);
  }

  function snap() {
    const box = boxes[active];
    if (!box) return;
    Object.assign(front, spring(box.start));
    Object.assign(back, spring(box.start + box.size));
  }

  function locate(event: PointerEvent) {
    const target = event.target instanceof Element ? event.target : null;
    const tab = target?.closest<HTMLElement>("[data-tab]");
    const index = tab ? tabs.indexOf(tab) : -1;
    if (!tab || index < 0) return null;
    const bounds = tab.getBoundingClientRect();
    return {
      index,
      tab,
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
    };
  }

  function onMove(event: PointerEvent) {
    const at = event.pointerType === "touch" ? null : locate(event);
    if (!at || !glow) return;
    glow.style.setProperty("--x", `${at.x}px`);
    glow.style.setProperty("--y", `${at.y}px`);
    if (at.index === hover) return;
    if (hover < 0) {
      Object.assign(light, spring(boxes[at.index]?.start ?? 0));
    }
    hover = at.index;
    glow.style.opacity = "1";
    wake();
  }

  function onLeave() {
    hover = -1;
    if (glow) glow.style.opacity = "0";
  }

  function onDown(event: PointerEvent) {
    const at = locate(event);
    const ripple = at?.tab.querySelector<HTMLElement>("[data-ripple]");
    if (!at || !ripple?.animate || prefersStillness()) return;
    const from = `translate(${at.x}px, ${at.y}px)`;
    ripple.animate(
      [
        { opacity: 1, transform: `${from} scale(0)` },
        { opacity: 0, transform: `${from} scale(12)` },
      ],
      { duration: 340, easing: "cubic-bezier(.2,.6,.2,1)" },
    );
  }

  // Fonts loading or a resize can move the tabs, so measure again.
  const resize =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(() => {
          boxes = measure();
          if (frame) return;
          snap();
          paint();
        });
  resize?.observe(root);
  root.addEventListener("pointermove", onMove);
  root.addEventListener("pointerleave", onLeave);
  root.addEventListener("pointerdown", onDown);
  paint();

  return {
    destroy() {
      cancelAnimationFrame(frame);
      smear?.clear();
      resize?.disconnect();
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
      root.removeEventListener("pointerdown", onDown);
    },
    go(next: number) {
      if (next === active) return;
      const wasHidden = active < 0;
      direction = next > active ? 1 : -1;
      active = next;
      // Coming back from a page with no tab, the pill appears in place.
      if (wasHidden) snap();
      wake();
    },
  };
}

export function useGlidingPill(
  root: RefObject<HTMLElement | null>,
  active: number,
  axis: Axis,
) {
  const motion = useRef<ReturnType<typeof createMotion> | null>(null);
  const latest = useRef(active);

  useLayoutEffect(() => {
    if (!root.current) return undefined;
    const created = createMotion(root.current, latest.current, axis);
    motion.current = created;
    return () => {
      created.destroy();
      motion.current = null;
    };
  }, [axis, root]);

  useLayoutEffect(() => {
    latest.current = active;
    motion.current?.go(active);
  }, [active]);
}
