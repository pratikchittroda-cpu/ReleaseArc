import {
  type ComponentProps,
  type CSSProperties,
  type MouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowRight } from "lucide-react";

import { PunchShape, TicketDrawing } from "../app/ticket.js";
import { LAST_BEAT, scrollToBeat, useStoryStage } from "./story-stage.js";
import "./story.css";

const HOLD_MS = 900;
const ASK_BEAT = 5;
/** Copies of the first ticket that blur it as it moves. */
const TRAIL_COPIES = 4;

/** What the ticket shows at each beat. */
const ticketAt = [
  { cleared: 0, now: 0 },
  { cleared: 0, now: 0 },
  { cleared: 1, now: 1 },
  { cleared: 2, now: 2 },
  { cleared: 2, isStuck: true, now: 2 },
  { cleared: 2, isStuck: true, now: 2 },
  { cleared: 4 },
  { cleared: 5 },
];

const dayAt = [1, 1, 2, 3, 5, 5, 5, 6];

/** The beat at which each stage of the release begins. */
const stages = [
  { beat: 1, label: "Plan" },
  { beat: 2, label: "Build" },
  { beat: 3, label: "Review" },
  { beat: 6, label: "Checks" },
  { beat: 7, label: "Release" },
];

const waiting = [
  ["PULSE-38", "Cart totals"],
  ["PULSE-44", "Faster lookup"],
  ["PULSE-45", "Rotate secrets"],
  ["PULSE-47", "Empty search"],
  ["PULSE-31", "Email receipts"],
  ["PULSE-51", "Order history"],
] as const;

/** Fills while it is held. A keyboard or assistive click counts as a hold. */
function HoldButton({
  charge,
  isDone,
  onDone,
}: {
  charge: { current: number };
  isDone: boolean;
  onDone: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const frame = useRef(0);
  const [isShort, setIsShort] = useState(false);

  const show = useCallback(
    (share: number) => {
      charge.current = share;
      button.current?.style.setProperty("--held", share.toFixed(3));
    },
    [charge],
  );

  const release = useCallback(() => {
    cancelAnimationFrame(frame.current);
    let last = performance.now();
    function drain(now: number) {
      show(Math.max(0, charge.current - (now - last) / 300));
      last = now;
      if (charge.current > 0) frame.current = requestAnimationFrame(drain);
    }
    frame.current = requestAnimationFrame(drain);
  }, [charge, show]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function press() {
    if (isDone) return;
    cancelAnimationFrame(frame.current);
    setIsShort(false);
    const start = performance.now() - charge.current * HOLD_MS;
    function fill(now: number) {
      const share = Math.min(1, Math.max(0, (now - start) / HOLD_MS));
      show(share);
      if (share < 1) {
        frame.current = requestAnimationFrame(fill);
      } else {
        onDone();
        release();
      }
    }
    frame.current = requestAnimationFrame(fill);
  }

  function letGo() {
    if (isDone || charge.current === 0) return;
    setIsShort(true);
    release();
  }

  return (
    <button
      aria-disabled={isDone}
      className="story-hold"
      onClick={(event: MouseEvent) => {
        if (event.detail === 0 && !isDone) onDone();
      }}
      onContextMenu={(event) => event.preventDefault()}
      onPointerCancel={letGo}
      onPointerDown={(event) => {
        if (event.button === 0) press();
      }}
      onPointerLeave={letGo}
      onPointerUp={letGo}
      ref={button}
      type="button"
    >
      <span>
        {isDone
          ? "Reviewer asked"
          : isShort
            ? "Keep holding"
            : "Hold to ask for a reviewer"}
      </span>
    </button>
  );
}

function StoryCard({
  copies = 0,
  ...ticket
}: ComponentProps<typeof TicketDrawing> & { copies?: number }) {
  return (
    <div className="story-card" data-card>
      {Array.from({ length: copies + 1 }, (_, index) => (
        <div data-copy={index ? "" : undefined} key={index}>
          <svg viewBox="-124 -58 248 116">
            <TicketDrawing {...ticket} />
          </svg>
        </div>
      ))}
    </div>
  );
}

/** One ticket's week, told as the page scrolls. */
export function Story() {
  const section = useRef<HTMLElement>(null);
  const charge = useRef(0);
  const [beat, setBeat] = useState(0);
  const [isAsked, setIsAsked] = useState(false);
  useStoryStage(section, charge, setBeat);

  const goTo = useCallback((next: number) => {
    if (section.current) scrollToBeat(section.current, next);
  }, []);

  const isMoving = isAsked && beat >= 4 && beat <= ASK_BEAT;
  const progress = isMoving ? { cleared: 2, now: 2 } : ticketAt[beat]!;
  const code = isMoving
    ? "Reviewer asked"
    : beat === 4 || beat === ASK_BEAT
      ? "3 days in review"
      : "PULSE-42";

  return (
    <section
      aria-labelledby="story-title"
      className="story"
      onFocus={(event) => {
        // A control in words that are not showing brings them into view.
        const words = (event.target as HTMLElement).closest<HTMLElement>(
          "[data-beat]",
        );
        const at = Number(words?.dataset.beat ?? beat);
        if (at !== beat) goTo(at);
      }}
      ref={section}
      style={{ "--beats": LAST_BEAT } as CSSProperties}
    >
      <div className="story-stage" data-night data-stage>
        <canvas aria-hidden="true" className="story-sky" />
        <div aria-hidden="true" className="story-space" data-space>
          <StoryCard
            code={code}
            copies={TRAIL_COPIES}
            progress={progress}
            title="Retry payments"
          />
          {waiting.map(([waitingCode, title]) => (
            <StoryCard
              code={waitingCode}
              key={waitingCode}
              progress={
                beat === LAST_BEAT ? { cleared: 5 } : { cleared: 4, now: 4 }
              }
              title={title}
            />
          ))}
        </div>

        <div className="story-words story-words-centre" data-beat="0">
          <h1 id="story-title">See what’s holding up your release.</h1>
          <p>
            ReleaseArc joins your team’s tasks to the pull requests, checks and
            deploys behind them. Here is one ticket’s week.
          </p>
          <div className="landing-actions">
            <button
              className="button button-lime"
              onClick={() => goTo(1)}
              type="button"
            >
              Follow the ticket <ArrowDown aria-hidden="true" size={18} />
            </button>
            <a className="button button-outline" href="#product">
              Skip to the product
            </a>
          </div>
        </div>
        <div className="story-words" data-beat="1">
          <h2>It started as one small ticket.</h2>
          <p>Retry a payment when the card fails. A day of work, maybe two.</p>
        </div>
        <div className="story-words story-words-right" data-beat="2">
          <h2>By day two, the code was done.</h2>
          <p>
            The branch had the ticket’s key in its name, so pull request #18
            attached itself.
          </p>
        </div>
        <div className="story-words" data-beat="3">
          <h2>Then it waited.</h2>
          <p>
            It needed one review. Everyone thought someone else was doing it.
          </p>
        </div>
        <div className="story-words" data-beat="4">
          <h2>Soon, everything was waiting.</h2>
          <p>Six finished tickets, held up by one that nobody had opened.</p>
        </div>
        <div className="story-words" data-beat="5">
          <h2>ReleaseArc shows you which one.</h2>
          <p>
            It says what is stuck, for how long, and what to do next. This one
            needs a reviewer.
          </p>
          <HoldButton
            charge={charge}
            isDone={isAsked}
            onDone={() => {
              setIsAsked(true);
              goTo(ASK_BEAT + 1);
            }}
          />
          <p aria-live="polite" className="visually-hidden">
            {isAsked ? "A reviewer was asked. The ticket is moving again." : ""}
          </p>
        </div>
        <div className="story-words story-words-right" data-beat="6">
          <h2>Eleven minutes later, it moved.</h2>
          <p>Approved, merged, and every check passed on the first run.</p>
        </div>
        <div className="story-words story-words-dawn" data-beat="7">
          <h2>
            <span className="story-together">Version 1.4</span> is out.
          </h2>
          <p>All seven tickets, on the morning of day six.</p>
          <div className="landing-actions">
            <Link className="button button-primary" to="/auth/login">
              Open the workspace <ArrowRight aria-hidden="true" size={18} />
            </Link>
          </div>
        </div>

        <nav aria-label="Story" className="story-rule">
          <span aria-hidden="true" className="story-needle">
            <b>Day {dayAt[beat]}</b>
          </span>
          {stages.map(({ beat: at, label }, index) => (
            <button
              aria-label={`Show the ${label.toLowerCase()} stage`}
              aria-current={
                beat >= at && beat < (stages[index + 1]?.beat ?? Infinity)
                  ? "step"
                  : undefined
              }
              key={label}
              onClick={() => goTo(at)}
              style={{ "--at": at / LAST_BEAT } as CSSProperties}
              type="button"
            >
              <PunchShape
                index={index}
                size={15}
                state={beat >= at ? "cleared" : "open"}
              />
              {label}
            </button>
          ))}
        </nav>
      </div>
    </section>
  );
}
