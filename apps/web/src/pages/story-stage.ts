import { type RefObject, useEffect } from "react";

import { createTrail, prefersStillness } from "../app/motion.js";
import { createSky } from "./story-sky.js";

export const LAST_BEAT = 7;

/** x and y are shares of the stage from its centre, z is pixels, the rest degrees. */
interface Pose {
  rx: number;
  ry: number;
  rz: number;
  scale: number;
  x: number;
  y: number;
  z: number;
}

const pose = (
  x: number,
  y: number,
  scale: number,
  rx = 0,
  ry = 0,
  rz = 0,
  z = 0,
): Pose => ({ rx, ry, rz, scale, x, y, z });

/** Where the ticket is at each beat of the story. */
const ticketPoses = [
  pose(0, 0.27, 0.72, 50, 0, -9),
  pose(0.21, -0.03, 1, 9, -26, 5),
  pose(-0.21, -0.03, 1, 7, 25, -4),
  pose(0.21, 0, 0.92),
  pose(0.07, 0.19, 0.82, 4, -30, 2),
  pose(0.21, -0.04, 1.02, 3, -9, 1),
  pose(-0.21, -0.05, 1, 8, 22, -5),
  pose(0, -0.33, 0.46),
];

/** On a phone the words are on top and the ticket below them. */
const narrowPoses = [
  pose(0, 0.27, 0.6, 46, 0, -9),
  pose(0.03, 0.14, 0.66, 9, -24, 5),
  pose(-0.03, 0.14, 0.66, 7, 23, -4),
  pose(0, 0.14, 0.64),
  pose(-0.09, 0.24, 0.54, 4, -26, 2),
  pose(0, 0.2, 0.66, 3, -9, 1),
  pose(-0.02, 0.14, 0.66, 8, 20, -5),
  pose(0, -0.36, 0.28),
];

const lightAt = [0, 0.18, 0.38, 0.5, 0.5, 0.52, 0.78, 1];
const stuckAt = [0, 0, 0, 0.45, 1, 1, 0, 0];
const dawnAt = [0, 0, 0, 0, 0, 0, 0.12, 1];

const clamp = (value: number, low = 0, high = 1) =>
  Math.min(high, Math.max(low, value));
const smooth = (value: number) => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};
const mix = (from: number, to: number, share: number) =>
  from + (to - from) * share;

/** Reads a track of values, resting a little at every beat. */
function along(values: readonly number[], beat: number) {
  const index = Math.min(values.length - 2, Math.floor(beat));
  const share = smooth((beat - index - 0.15) / 0.7);
  return mix(values[index] ?? 0, values[index + 1] ?? 0, share);
}

function poseAt(poses: readonly Pose[], beat: number): Pose {
  const read = (part: keyof Pose) =>
    along(
      poses.map((each) => each[part]),
      beat,
    );
  return {
    rx: read("rx"),
    ry: read("ry"),
    rz: read("rz"),
    scale: read("scale"),
    x: read("x"),
    y: read("y"),
    z: read("z"),
  };
}

/** The tickets behind: they queue in the distance, then rise as an arc. */
function queuePose(index: number, beat: number, isNarrow: boolean) {
  const place = index + 1;
  const arrive = smooth((beat - 3.1 - index * 0.11) / 0.5);
  const leave = smooth((beat - 5.1 - index * 0.05) / 0.6);
  const rise = smooth((beat - 6.05 - index * 0.04) / 0.62);
  const queued = pose(
    (isNarrow ? -0.05 : 0.08) + place * (isNarrow ? 0.09 : 0.08),
    0.17 - place * 0.035 + (1 - arrive) * -0.1,
    isNarrow ? 0.54 : 0.82,
    4,
    -30,
    2,
    -190 * place - (1 - arrive) * 900,
  );
  // Three either side of the first ticket, which takes the top of the arc.
  const side = index % 2 ? 1 : -1;
  const angle = side * (Math.floor(index / 2) + 1) * 0.36;
  const risen = pose(
    Math.sin(angle) * (isNarrow ? 0.47 : 0.46),
    isNarrow ? 0.16 - Math.cos(angle) * 0.52 : 0.3 - Math.cos(angle) * 0.63,
    isNarrow ? 0.22 : 0.4,
    0,
    0,
    (angle * 180) / Math.PI / 1.6,
  );
  if (beat > 6) {
    return {
      opacity: rise,
      pose: { ...risen, y: risen.y + (1 - rise) * 0.9 },
      shade: 1,
    };
  }
  return {
    opacity: arrive * (1 - leave),
    pose: queued,
    shade: 1 - place * 0.1,
  };
}

/** How visible the words of one beat are. */
function captionAt(index: number, beat: number) {
  const away = beat - index;
  if ((index === 0 && away < 0) || (index === LAST_BEAT && away > 0)) return 1;
  return smooth((0.52 - Math.abs(away)) / 0.2);
}

export function scrollToBeat(section: HTMLElement, beat: number) {
  const words = section.querySelector<HTMLElement>(`[data-beat="${beat}"]`);
  if (prefersStillness()) {
    words?.scrollIntoView({ block: "center" });
    return;
  }
  const stage = section.querySelector<HTMLElement>("[data-stage]");
  if (!stage) return;
  const { height, top } = section.getBoundingClientRect();
  const pinned = parseFloat(getComputedStyle(stage).top) || 0;
  const share = beat / LAST_BEAT;
  window.scrollTo({
    behavior: "smooth",
    top: window.scrollY + top - pinned + share * (height - stage.offsetHeight),
  });
}

/**
 * Plays the story as the page scrolls. `charge` is how far the visitor has
 * held the button, from 0 to 1. `onBeat` reports the beat now showing.
 */
export function useStoryStage(
  root: RefObject<HTMLElement | null>,
  charge: RefObject<number>,
  onBeat: (beat: number) => void,
) {
  useEffect(() => {
    const section = root.current;
    const stage = section?.querySelector<HTMLElement>("[data-stage]");
    const canvas = section?.querySelector("canvas");
    const space = section?.querySelector<HTMLElement>("[data-space]");
    if (!section || !stage || !canvas || !space || prefersStillness())
      return undefined;

    const sky = createSky(canvas);
    if (sky) stage.dataset.sky = "";
    const captions = [...stage.querySelectorAll<HTMLElement>("[data-beat]")];
    const cards = [...stage.querySelectorAll<HTMLElement>("[data-card]")].map(
      (element) => ({
        element,
        trail: createTrail([
          ...element.querySelectorAll<HTMLElement>("[data-copy]"),
        ]),
        x: NaN,
        y: NaN,
      }),
    );
    // The nearer the ticket, the further forward it is painted.
    for (const [index, { element }] of cards.entries()) {
      element.style.zIndex = String(cards.length - index);
    }
    const pointer = { atX: 0, atY: 0, x: 0, y: 0 };
    let beat = NaN;
    let frame = 0;
    let last = 0;
    let shownBeat = 0;

    function wantedBeat() {
      const { height, top } = section!.getBoundingClientRect();
      const pinned = parseFloat(getComputedStyle(stage!).top) || 0;
      const travel = height - stage!.offsetHeight;
      return travel > 0 ? clamp((pinned - top) / travel) * LAST_BEAT : 0;
    }

    function tick(now: number) {
      const elapsed = clamp(last ? (now - last) / 1000 : 0.016, 0.001, 0.05);
      last = now;
      const wanted = wantedBeat();
      if (Number.isNaN(beat)) beat = wanted;
      beat += (wanted - beat) * (1 - Math.exp(-elapsed * 14));
      if (Math.abs(wanted - beat) < 0.0005) beat = wanted;
      pointer.atX += (pointer.x - pointer.atX) * (1 - Math.exp(-elapsed * 6));
      pointer.atY += (pointer.y - pointer.atY) * (1 - Math.exp(-elapsed * 6));

      const width = stage!.offsetWidth;
      const height = space!.offsetHeight;
      const isNarrow = width < 1080;
      // Cards are sized for a phone or a laptop, and fitted to anything else.
      const fit =
        Math.min(1, height / 720) *
        (isNarrow ? clamp(width / 390, 0.8, 1.5) : 1);
      const dawn = along(dawnAt, beat);
      const held = charge.current;
      sky?.draw(
        {
          dawn,
          light: along(lightAt, beat) + held * 0.1,
          stuck: along(stuckAt, beat) * (1 - held),
        },
        now,
      );
      stage!.style.setProperty("--dawn", `${(dawn * 100).toFixed(1)}%`);
      stage!.toggleAttribute("data-night", dawn < 0.35);
      stage!.style.setProperty("--told", (beat / LAST_BEAT).toFixed(4));

      for (const [index, caption] of captions.entries()) {
        const seen = captionAt(index, beat);
        caption.style.opacity = seen.toFixed(3);
        caption.style.setProperty(
          "--lift",
          `${((index - beat) * 5 * (1 - seen)).toFixed(2)}rem`,
        );
        caption.toggleAttribute("data-shown", seen > 0.6);
      }

      // Stuck work barely moves; everything else drifts.
      const life = 1 - along(stuckAt, beat) * 0.85;
      for (const [index, card] of cards.entries()) {
        const {
          opacity,
          pose: at,
          shade,
        } = index
          ? queuePose(index - 1, beat, isNarrow)
          : {
              opacity: 1,
              pose: poseAt(isNarrow ? narrowPoses : ticketPoses, beat),
              shade: 1,
            };
        const float = Math.sin(now / 1500 + index * 1.7) * life;
        const x = at.x * width;
        const y = at.y * height + float * 5;
        const tilt = index ? 3 : 8;
        card.element.style.setProperty("--shade", shade.toFixed(2));
        card.element.style.opacity = opacity.toFixed(3);
        card.element.style.visibility = opacity < 0.01 ? "hidden" : "visible";
        card.element.style.transform = `translate(-50%, -50%) translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${at.z.toFixed(0)}px) rotateX(${(at.rx - pointer.atY * tilt).toFixed(2)}deg) rotateY(${(at.ry + pointer.atX * tilt).toFixed(2)}deg) rotateZ(${(at.rz + float * 0.6).toFixed(2)}deg) scale(${(fit * (at.scale + (index ? 0 : held * 0.05))).toFixed(3)})`;
        if (!Number.isNaN(card.x) && opacity > 0.01) {
          card.trail.set((x - card.x) / elapsed, (y - card.y) / elapsed);
        }
        card.x = x;
        card.y = y;
      }

      const nearest = Math.round(beat);
      if (nearest !== shownBeat) {
        shownBeat = nearest;
        onBeat(nearest);
      }
      frame = requestAnimationFrame(tick);
    }

    function onPointer(event: PointerEvent) {
      if (event.pointerType === "touch") return;
      pointer.x = (event.clientX / window.innerWidth - 0.5) * 2;
      pointer.y = (event.clientY / window.innerHeight - 0.5) * 2;
    }

    function play(isVisible: boolean) {
      cancelAnimationFrame(frame);
      last = 0;
      if (isVisible) frame = requestAnimationFrame(tick);
    }

    const observer =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(([entry]) =>
            play(entry?.isIntersecting ?? false),
          );
    observer?.observe(section);
    window.addEventListener("pointermove", onPointer, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("pointermove", onPointer);
      for (const { trail } of cards) trail.clear();
    };
  }, [charge, onBeat, root]);
}
