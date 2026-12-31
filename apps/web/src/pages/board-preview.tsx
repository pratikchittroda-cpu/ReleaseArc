import {
  type PointerEvent as ReactPointerEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ArrowRight, RotateCcw } from "lucide-react";
import { PriorityBadge } from "@releasearc/ui";

import { createSmear, fling, prefersStillness } from "../app/motion.js";
import { StatusPunch, StatusPunches } from "../app/ticket.js";

const columns = [
  { label: "Planned", status: "planned" },
  { label: "In progress", status: "in_progress" },
  { label: "In review", status: "in_review" },
  { label: "Completed", status: "completed" },
] as const;

const startingCards = [
  { column: 0, key: "PULSE-45", priority: "urgent", title: "Rotate secrets" },
  { column: 0, key: "PULSE-47", priority: "low", title: "Empty search state" },
  {
    column: 1,
    key: "PULSE-38",
    priority: "medium",
    title: "Round cart totals",
  },
  { column: 1, key: "PULSE-44", priority: "high", title: "Faster lookup" },
  { column: 2, key: "PULSE-42", priority: "high", title: "Retry payments" },
  { column: 3, key: "PULSE-31", priority: "medium", title: "Email receipts" },
] as const;

type Card = Omit<(typeof startingCards)[number], "column"> & { column: number };

/** A small working board: drag a card, or send it on with its button. */
export function BoardPreview() {
  const [cards, setCards] = useState<Card[]>([...startingCards]);
  const [said, setSaid] = useState("");
  const board = useRef<HTMLDivElement>(null);
  const elements = useRef(new Map<string, HTMLElement>());
  const before = useRef(new Map<string, DOMRect>());
  const focusKey = useRef<string | null>(null);

  // Cards that changed place travel there from where they were.
  useLayoutEffect(() => {
    for (const [key, from] of before.current) {
      const element = elements.current.get(key);
      if (!element) continue;
      const to = element.getBoundingClientRect();
      const [x, y] = [from.left - to.left, from.top - to.top];
      if (Math.hypot(x, y) > 1) fling(element, x, y);
    }
    before.current.clear();
    if (focusKey.current) {
      elements.current.get(focusKey.current)?.querySelector("button")?.focus();
      focusKey.current = null;
    }
  }, [cards]);

  function remember() {
    before.current = new Map(
      [...elements.current].map(([key, element]) => [
        key,
        element.getBoundingClientRect(),
      ]),
    );
    // Measure the new places without any leftover offset from a drag.
    elements.current.forEach((element) => {
      element.style.transform = "";
    });
  }

  function move(card: Card, column: number) {
    remember();
    setCards((current) => [
      ...current.filter(({ key }) => key !== card.key),
      { ...card, column },
    ]);
    setSaid(`${card.title} moved to ${columns[column]?.label}`);
  }

  function drag(event: ReactPointerEvent<HTMLElement>, card: Card) {
    if (event.button || (event.target as Element).closest("button")) return;
    const element = event.currentTarget;
    const smear = createSmear(element);
    const start = { x: event.clientX, y: event.clientY };
    let previous = { at: performance.now(), ...start };
    let settle = 0;
    element.setPointerCapture(event.pointerId);
    element.dataset.held = "";

    const columnAt = (x: number, y: number) =>
      [...(board.current?.children ?? [])].findIndex((column) => {
        const box = column.getBoundingClientRect();
        return (
          x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
        );
      });

    function mark(index: number) {
      [...(board.current?.children ?? [])].forEach((column, position) =>
        column.toggleAttribute("data-over", position === index),
      );
    }

    function onMove(moved: PointerEvent) {
      const now = performance.now();
      const elapsed = Math.max(8, now - previous.at) / 1000;
      if (!prefersStillness()) {
        smear.set(
          (moved.clientX - previous.x) / elapsed,
          (moved.clientY - previous.y) / elapsed,
        );
      }
      // A pointer that stops sends no event, so sharpen up without one.
      clearTimeout(settle);
      settle = window.setTimeout(() => smear.clear(), 50);
      previous = { at: now, x: moved.clientX, y: moved.clientY };
      element.style.transform = `translate(${moved.clientX - start.x}px, ${moved.clientY - start.y}px) rotate(-2deg)`;
      mark(columnAt(moved.clientX, moved.clientY));
    }

    function finish(ended: PointerEvent) {
      element.removeEventListener("pointermove", onMove);
      element.removeEventListener("pointerup", finish);
      element.removeEventListener("pointercancel", finish);
      clearTimeout(settle);
      smear.clear();
      mark(-1);
      delete element.dataset.held;
      const column =
        ended.type === "pointerup"
          ? columnAt(ended.clientX, ended.clientY)
          : -1;
      if (column >= 0 && column !== card.column) {
        move(card, column);
        return;
      }
      element.style.transform = "";
      const [x, y] = [ended.clientX - start.x, ended.clientY - start.y];
      if (ended.type === "pointerup" && Math.hypot(x, y) > 1) {
        fling(element, x, y);
      }
    }

    element.addEventListener("pointermove", onMove);
    element.addEventListener("pointerup", finish);
    element.addEventListener("pointercancel", finish);
  }

  return (
    <>
      <div className="preview-board" ref={board}>
        {columns.map(({ label, status }, column) => {
          const inColumn = cards.filter((card) => card.column === column);
          const next = (column + 1) % columns.length;
          return (
            <div className="preview-column" key={label}>
              <p>
                <StatusPunch status={status} />
                <strong>{label}</strong> <span>{inColumn.length}</span>
              </p>
              {inColumn.map((card) => (
                <article
                  key={card.key}
                  onPointerDown={(event) => drag(event, card)}
                  ref={(element) => {
                    if (element) elements.current.set(card.key, element);
                    else elements.current.delete(card.key);
                  }}
                >
                  <div className="preview-card-top">
                    <code>{card.key}</code>
                    <StatusPunches status={status} />
                  </div>
                  <strong>{card.title}</strong>
                  <div aria-hidden="true" className="ticket-tear" />
                  <div className="preview-card-foot">
                    <PriorityBadge priority={card.priority} />
                    <button
                      aria-label={`Move ${card.title} to ${columns[next]!.label}`}
                      onClick={() => {
                        focusKey.current = card.key;
                        move(card, next);
                      }}
                      type="button"
                    >
                      {next ? (
                        <ArrowRight aria-hidden="true" size={16} />
                      ) : (
                        <RotateCcw aria-hidden="true" size={15} />
                      )}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          );
        })}
      </div>
      <p className="visually-hidden" role="status">
        {said}
      </p>
    </>
  );
}
