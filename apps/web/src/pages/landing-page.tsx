import {
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, GitPullRequest, X } from "lucide-react";

import { fling, prefersStillness, useFlingIn } from "../app/motion.js";
import { passOf, punchIn, useArrival, useScrubs } from "../app/scroll-scene.js";
import { useGlidingPill } from "../app/gliding-pill.js";
import { DEMO_PROJECT } from "../app/project-context.js";
import { punches, PunchShape, TicketDrawing } from "../app/ticket.js";
import { DeliveryList } from "../features/activity/activity-workspace.js";
import { demoDeliveries } from "../features/activity/demo-deliveries.js";
import { demoSnapshot } from "../features/dashboard/demo-snapshot.js";
import { ProjectDashboard } from "../features/dashboard/project-dashboard.js";
import { BoardPreview } from "./board-preview.js";
import "../features/activity/activity.css";
import "./landing.css";
import { Story } from "./story.js";
import { createSky } from "./story-sky.js";

const previews = [
  {
    caption: "How far along the project is, and the one thing to do next.",
    id: "overview",
    label: "Overview",
  },
  {
    caption: "Drag a card to its next stage, or use its arrow.",
    id: "board",
    label: "Board",
  },
  {
    caption: "Reviews, checks and deploys from GitHub, as they arrive.",
    id: "activity",
    label: "Activity",
  },
] as const;

type PreviewId = (typeof previews)[number]["id"];

/** Draws the sample dashboard: the arc fills, the number climbs, cards land. */
function drawDashboard(body: HTMLElement) {
  body.querySelectorAll(".release-gauge-tick").forEach((tick, index) => {
    tick.animate?.(
      [
        { opacity: 0, strokeWidth: "9px" },
        { opacity: 1, strokeWidth: "3.2px" },
      ],
      {
        delay: index * 13,
        duration: 240,
        easing: "ease-out",
        fill: "backwards",
      },
    );
  });
  const next = body.querySelector<HTMLElement>(".dashboard-next");
  if (next) fling(next, 420, 0, { delay: 160, fade: true });

  const value = body.querySelector(".release-gauge-value strong")?.firstChild;
  const text = value?.nodeValue ?? "";
  const total = parseInt(text, 10);
  if (!value || !total) return;
  const start = performance.now();
  function count(now: number) {
    const share = Math.min(1, Math.max(0, (now - start) / 950));
    value!.nodeValue =
      share < 1 ? `${Math.round(total * (1 - (1 - share) ** 3))}%` : text;
    if (share < 1) requestAnimationFrame(count);
  }
  requestAnimationFrame(count);
}

function ProductPreview() {
  const [activeId, setActiveId] = useState<PreviewId>("overview");
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const snapshot = useMemo(() => demoSnapshot(), []);
  const deliveries = useMemo(() => demoDeliveries(), []);
  const active = previews.find(({ id }) => id === activeId) ?? previews[0];
  const tabList = useRef<HTMLDivElement>(null);
  const activeIndex = previews.indexOf(active);
  useGlidingPill(tabList, activeIndex, "x");
  const body = useRef<HTMLDivElement>(null);
  const shownIndex = useRef(activeIndex);
  useArrival(body, {
    play: () => {
      if (body.current) drawDashboard(body.current);
    },
  });

  // The new view slides in from the side its tab is on.
  useLayoutEffect(() => {
    if (shownIndex.current === activeIndex) return;
    if (body.current) {
      fling(body.current, activeIndex > shownIndex.current ? 260 : -260, 0, {
        fade: true,
      });
    }
    shownIndex.current = activeIndex;
  }, [activeIndex]);

  function moveFocus(event: KeyboardEvent, index: number) {
    const offset =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!offset) return;
    event.preventDefault();
    const next = (index + offset + previews.length) % previews.length;
    setActiveId(previews[next]!.id);
    tabs.current[next]?.focus();
  }

  return (
    <section
      aria-labelledby="product-title"
      className="landing-product"
      id="product"
    >
      <div className="landing-product-heading">
        <h2 id="product-title">The same week, on one screen.</h2>
        <div
          aria-label="Product preview"
          className="landing-tabs"
          ref={tabList}
          role="tablist"
        >
          <span aria-hidden="true" className="tab-pill" data-pill />
          <span aria-hidden="true" className="tab-glow" data-glow />
          {previews.map(({ id, label }, index) => (
            <button
              aria-controls="product-preview"
              aria-selected={id === active.id}
              data-tab
              id={`preview-tab-${id}`}
              key={id}
              onClick={() => setActiveId(id)}
              onKeyDown={(event) => moveFocus(event, index)}
              ref={(element) => {
                tabs.current[index] = element;
              }}
              role="tab"
              tabIndex={id === active.id ? 0 : -1}
              type="button"
            >
              <span aria-hidden="true" className="tab-ripple" data-ripple />
              <span className="landing-tab-name">{label}</span>
            </button>
          ))}
        </div>
      </div>
      <div
        aria-labelledby={`preview-tab-${active.id}`}
        className="landing-window"
        data-scrub="0.3"
        id="product-preview"
        role="tabpanel"
      >
        <p className="landing-window-caption">
          {active.caption} <span>Sample data</span>
        </p>
        {/* The dashboard and activity links lead nowhere here, so they are off. */}
        <div
          className="landing-window-body"
          inert={active.id !== "board"}
          key={active.id}
          ref={body}
        >
          {active.id === "overview" ? (
            <ProjectDashboard
              project={DEMO_PROJECT}
              snapshot={snapshot}
              taskPath={() => "/app/tasks"}
            />
          ) : active.id === "board" ? (
            <BoardPreview />
          ) : (
            <div className="activity-panel">
              <DeliveryList deliveries={deliveries} />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/** Finds a task key the way the GitHub webhook does. */
const TASK_KEY = /\b([A-Z][A-Z0-9]{1,9}-\d+)\b/i;

/** Side by side, the steps take turns. Stacked, each plays as it arrives. */
function turn(delay: number) {
  return window.matchMedia?.("(min-width: 901px)").matches ? delay : 350;
}

function ConnectStep() {
  const step = useRef<HTMLLIElement>(null);
  const [isConnected, setIsConnected] = useState(false);
  const stop = useArrival(step, {
    play: (script) => script.at(turn(450), () => setIsConnected(true)),
  });

  return (
    <li ref={step}>
      <div className="landing-step-visual">
        <span className="landing-repo">
          <GitPullRequest aria-hidden="true" size={18} />
          <span>acme/storefront</span>
          <button
            aria-pressed={isConnected}
            className="landing-chip"
            onClick={() => {
              stop.current();
              setIsConnected((connected) => !connected);
            }}
            type="button"
          >
            {isConnected ? "Connected" : "Connect"}
          </button>
        </span>
      </div>
      <h3>Connect a GitHub repository</h3>
      <p>
        ReleaseArc sets up the webhook for you. There are no secrets to copy.
      </p>
    </li>
  );
}

const SAMPLE_BRANCH = "feature/PULSE-42-retry";

function BranchStep() {
  const step = useRef<HTMLLIElement>(null);
  const [branch, setBranch] = useState(SAMPLE_BRANCH);
  const key = TASK_KEY.exec(branch)?.[1]?.toUpperCase();
  const stop = useArrival(step, {
    play: (script) => {
      for (let end = 1; end <= SAMPLE_BRANCH.length; end += 1) {
        script.at(turn(950) + end * 42, () =>
          setBranch(SAMPLE_BRANCH.slice(0, end)),
        );
      }
    },
    prepare: () => setBranch(""),
  });

  return (
    <li ref={step}>
      <div className="landing-step-visual">
        <label className="landing-branch">
          <span>Try a branch name</span>
          <input
            autoCapitalize="off"
            autoComplete="off"
            maxLength={60}
            onChange={(event) => {
              stop.current();
              setBranch(event.target.value);
            }}
            onFocus={() => {
              stop.current();
              setBranch((typed) =>
                SAMPLE_BRANCH.startsWith(typed) ? SAMPLE_BRANCH : typed,
              );
            }}
            spellCheck={false}
            value={branch}
          />
          <output data-found={key ? "" : undefined}>
            <PunchShape index={1} size={14} state={key ? "cleared" : "open"} />
            {key ? `Attaches to ${key}` : "No task key yet"}
          </output>
        </label>
      </div>
      <h3>Put the task key in your branch</h3>
      <p>
        Pull requests, checks and deploys that mention the key attach themselves
        to the task.
      </p>
    </li>
  );
}

function CheckStep() {
  const step = useRef<HTMLLIElement>(null);
  const alert = useRef<HTMLSpanElement>(null);
  const [isFixed, setIsFixed] = useState(false);
  const stop = useArrival(step, {
    play: (script) => {
      script.at(turn(2150), () => {
        if (alert.current) fling(alert.current, 26);
      });
      script.at(turn(2150) + 1100, () => setIsFixed(true));
    },
  });

  return (
    <li ref={step}>
      <div className="landing-step-visual">
        <span className="landing-alert" ref={alert}>
          <PunchShape
            index={3}
            key={String(isFixed)}
            size={22}
            state={isFixed ? "cleared" : "stuck"}
          />
          <span>
            <strong>
              {isFixed ? "Unit tests passed" : "Unit tests failed"}
            </strong>
            <small>PULSE-42, just now</small>
          </span>
          <button
            className="landing-chip"
            onClick={() => {
              stop.current();
              setIsFixed((fixed) => !fixed);
            }}
            type="button"
          >
            {isFixed ? "Reset" : "Run again"}
          </button>
        </span>
      </div>
      <h3>Watch it move, or stop</h3>
      <p>
        New events appear without a refresh. Stale reviews and blocked work rise
        to the top.
      </p>
    </li>
  );
}

function HowItWorks() {
  const section = useRef<HTMLElement>(null);
  useFlingIn(section);

  return (
    <section
      aria-labelledby="how-title"
      className="landing-section"
      id="how-it-works"
      ref={section}
    >
      <h2 data-fling="-260" id="how-title">
        Connect once. Then work the way you already do.
      </h2>
      <ol className="landing-coupons" data-scrub="0.38">
        <ConnectStep />
        <BranchStep />
        <CheckStep />
      </ol>
    </section>
  );
}

function PunchRow({
  count,
  of,
  shape,
}: Record<"count" | "of" | "shape", number>) {
  return (
    <span aria-hidden="true" className="landing-punch-row">
      {Array.from({ length: of }, (_, index) => (
        <PunchShape
          index={shape}
          key={index}
          size={18}
          state={index < count ? "cleared" : "open"}
        />
      ))}
    </span>
  );
}

const ROADMAP = [8, 5, 2];
const initiatives = ["Checkout reliability", "Order history", "Team accounts"];

function RoadmapTile() {
  const tile = useRef<HTMLElement>(null);
  const [counts, setCounts] = useState(ROADMAP);
  const stop = useArrival(tile, {
    play: (script) => {
      for (let step = 1; step <= 10; step += 1) {
        script.at(250 + step * 85, () =>
          setCounts(ROADMAP.map((count) => Math.min(count, step))),
        );
      }
    },
    prepare: () => setCounts([0, 0, 0]),
  });
  const done = counts.reduce((sum, count) => sum + count, 0);

  return (
    <article
      className="landing-tile landing-tile-roadmap"
      data-scrub="0.42"
      ref={tile}
    >
      <div className="landing-roadmap">
        {initiatives.map((label, row) => (
          <label key={label}>
            <span>
              {label} <b>{(counts[row] ?? 0) * 10}%</b>
            </span>
            <span className="landing-punch-slider">
              <PunchRow count={counts[row] ?? 0} of={10} shape={row} />
              <input
                aria-valuetext={`${counts[row]} of 10 tasks done`}
                max={10}
                min={0}
                onChange={(event) => {
                  stop.current();
                  setCounts((current) =>
                    current.map((count, index) =>
                      index === row ? Number(event.target.value) : count,
                    ),
                  );
                }}
                type="range"
                value={counts[row]}
              />
            </span>
          </label>
        ))}
      </div>
      <h3>Roadmaps that fill themselves in</h3>
      <p>
        Slide a row to finish tasks. The whole roadmap is now{" "}
        {Math.round((done / 30) * 100)}% done.
      </p>
    </article>
  );
}

function SprintTile() {
  const [sprint, setSprint] = useState({ carried: false, number: 12 });
  const row = useRef<HTMLDivElement>(null);
  useArrival(row, {
    play: () => punchIn(row.current?.querySelectorAll("svg") ?? [], 65),
  });

  function next() {
    setSprint(({ carried, number }) => ({
      carried: !carried,
      number: carried ? 12 : number + 1,
    }));
    row.current
      ?.querySelectorAll("svg")
      .forEach((punch, index) =>
        fling(punch, sprint.carried ? -180 : 180, 0, { delay: index * 14 }),
      );
  }

  return (
    <article className="landing-tile landing-tile-sprint" data-scrub="0.42">
      <div className="landing-sprint" ref={row}>
        <PunchRow
          count={sprint.carried ? 0 : 9}
          of={sprint.carried ? 5 : 14}
          shape={3}
        />
      </div>
      <h3>Sprints that carry over</h3>
      <p aria-live="polite">
        {sprint.carried
          ? `Sprint ${sprint.number} starts with the 5 unfinished tasks.`
          : `Sprint ${sprint.number} has 9 of 14 tasks done.`}
      </p>
      <button className="landing-chip" onClick={next} type="button">
        {sprint.carried ? "Go back" : "Close the sprint"}
      </button>
    </article>
  );
}

function RiskTile() {
  const [isAsked, setIsAsked] = useState(false);
  const drawing = useRef<SVGSVGElement>(null);
  const tile = useRef<HTMLElement>(null);
  useArrival(tile, {
    play: () => {
      if (drawing.current) fling(drawing.current, 380, 0, { fade: true });
    },
  });

  return (
    <article
      className="landing-tile landing-tile-risk"
      data-scrub="0.42"
      ref={tile}
    >
      <svg
        aria-hidden="true"
        className="landing-risk"
        ref={drawing}
        viewBox="-124 -58 248 116"
      >
        <TicketDrawing
          code={isAsked ? "Reviewer asked" : "3 days in review"}
          progress={{ cleared: 2, isStuck: !isAsked, now: 2 }}
          title="Retry payments"
        />
      </svg>
      <h3>Risk with a next step</h3>
      <p>
        Each blocked, stale or unowned task says why it is flagged and what to
        do about it.
      </p>
      <button
        className="landing-chip"
        onClick={() => {
          setIsAsked((asked) => !asked);
          if (drawing.current) fling(drawing.current, isAsked ? 120 : -120);
        }}
        type="button"
      >
        {isAsked ? "Undo" : "Ask for a reviewer"}
      </button>
    </article>
  );
}

function PresenceTile() {
  const tile = useRef<HTMLElement>(null);
  const people = useRef<HTMLDivElement>(null);
  const [isApproved, setIsApproved] = useState(false);
  useArrival(tile, {
    play: (script) => {
      people.current
        ?.querySelectorAll("p")
        .forEach((person, index) =>
          fling(person, -240, 0, { delay: index * 110, fade: true }),
        );
      script.at(1700, () => setIsApproved(true));
    },
  });

  return (
    <article
      className="landing-tile landing-tile-presence"
      data-scrub="0.42"
      ref={tile}
    >
      <div aria-hidden="true" className="landing-presence" ref={people}>
        {[
          ["AR", isApproved ? "Approved PULSE-42" : "Reviewing PULSE-42"],
          ["MK", "Editing PULSE-38"],
          ["SO", "Viewing the board"],
        ].map(([initials, doing]) => (
          <p key={initials}>
            <b>{initials}</b>
            <span className="landing-doing" key={doing}>
              {doing}
            </span>
          </p>
        ))}
      </div>
      <h3>See who is here</h3>
      <p>Know who has the board open before you message them.</p>
    </article>
  );
}

function Capabilities() {
  const section = useRef<HTMLElement>(null);
  useFlingIn(section);

  return (
    <section
      aria-labelledby="capabilities-title"
      className="landing-section"
      ref={section}
    >
      <h2 data-fling="-260" id="capabilities-title">
        Everything between the idea and the tag.
      </h2>
      <div className="landing-bento">
        <RoadmapTile />
        <SprintTile />
        <PresenceTile />
        <RiskTile />
      </div>
    </section>
  );
}

function Privacy() {
  return (
    <section
      aria-labelledby="privacy-title"
      className="landing-privacy"
      id="principles"
    >
      <div>
        <h2 data-scrub="0.35" id="privacy-title">
          {"It tracks the work, not the person."
            .split(" ")
            .map((word, index) => (
              <span
                className="landing-word"
                key={word + index}
                style={{ "--i": index } as CSSProperties}
              >
                {index ? ` ${word}` : word}
              </span>
            ))}
        </h2>
        <p>
          ReleaseArc is for finding stuck work. It has no use for how long
          anyone sat at a keyboard.
        </p>
      </div>
      <div className="landing-privacy-lists" data-scrub="0.3">
        <div>
          <h3>What your team sees</h3>
          <ul>
            {[
              "Tasks, owners and due dates",
              "Pull requests and reviews",
              "Checks, deploys and releases",
              "Only the projects their role allows",
            ].map((item, index) => (
              <li key={item} style={{ "--i": index } as CSSProperties}>
                <Check aria-hidden="true" size={18} /> <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3>What it doesn’t measure</h3>
          <ul>
            {[
              "Hours online",
              "Keystrokes or screenshots",
              "Lines of code per person",
              "Individual scores or rankings",
            ].map((item, index) => (
              <li key={item} style={{ "--i": index } as CSSProperties}>
                <X aria-hidden="true" size={18} /> <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/** The horizon again, the night before the next release. */
function useClosingSky(
  section: RefObject<HTMLElement | null>,
  canvas: RefObject<HTMLCanvasElement | null>,
) {
  useEffect(() => {
    if (
      !section.current ||
      !canvas.current ||
      typeof IntersectionObserver === "undefined"
    ) {
      return undefined;
    }
    const sky = createSky(canvas.current);
    if (!sky) return undefined;
    const still = prefersStillness();
    let frame = 0;
    function draw(now: number) {
      const pass = still ? 1 : passOf(section.current!, 0);
      sky!.draw({ dawn: 0, light: pass * 0.98, stuck: 0 }, still ? 0 : now);
      if (!still) frame = requestAnimationFrame(draw);
    }
    const observer = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      if (entry?.isIntersecting) frame = requestAnimationFrame(draw);
    });
    observer.observe(section.current);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [canvas, section]);
}

function ClosingTicket() {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stub = useRef<HTMLDivElement>(null);
  useClosingSky(section, canvas);
  useArrival(stub, {
    play: () => punchIn(stub.current?.querySelectorAll("svg") ?? [], 130, 200),
  });

  return (
    <section aria-labelledby="cta-title" className="landing-cta" ref={section}>
      <canvas aria-hidden="true" className="landing-cta-sky" ref={canvas} />
      <div className="landing-cta-ticket" data-scrub="0.42">
        <div>
          <h2 id="cta-title">Get the next one out.</h2>
          <p>Sign in with your work email. It takes one link, no password.</p>
          <Link className="button button-primary" to="/auth/login">
            Open the workspace <ArrowRight aria-hidden="true" size={18} />
          </Link>
        </div>
        <div aria-hidden="true" className="landing-cta-stub" ref={stub}>
          {punches.map(({ label }, index) => (
            <p key={label}>
              <PunchShape index={index} size={18} /> {label}
            </p>
          ))}
        </div>
      </div>
    </section>
  );
}

export function LandingPage() {
  const page = useRef<HTMLDivElement>(null);
  useScrubs(page);

  return (
    <div className="landing" ref={page}>
      <Story />
      <ProductPreview />
      <HowItWorks />
      <Capabilities />
      <Privacy />
      <ClosingTicket />
    </div>
  );
}
