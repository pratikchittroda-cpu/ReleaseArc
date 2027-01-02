/** Sidebar icons, split into parts so each can play a small move of its own. */
const icons = {
  activity: [{ d: "M2 12h3.5L9 4l6 16 3.5-8H22", move: "draw" }],
  backlog: [
    { body: true, d: "m12 2.5 9 4.5-9 4.5L3 7Z", move: "hop-1" },
    { d: "m3 12 9 4.5 9-4.5", move: "hop-2" },
    { d: "m3 17 9 4.5 9-4.5", move: "hop-3" },
  ],
  board: [
    {
      body: true,
      d: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z",
    },
    { d: "M9 3v18", move: "slide-1" },
    { d: "M15 3v18", move: "slide-2" },
  ],
  insights: [
    { d: "M4 3v18", move: "draw" },
    { d: "M8 7h12", move: "draw" },
    { d: "M8 12h7", move: "draw" },
    { d: "M8 17h10", move: "draw-late" },
  ],
  notifications: [
    {
      body: true,
      d: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9",
      move: "ring",
    },
    { d: "M10.3 21a1.94 1.94 0 0 0 3.4 0", move: "clapper" },
  ],
  organization: [
    {
      body: true,
      d: "M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18",
      move: "stretch",
    },
    { d: "M3 22h18" },
    { d: "M10 7h4M10 11.5h4M10 16h4", move: "draw" },
  ],
  overview: [
    {
      body: true,
      d: "M4 3h5v9H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z",
      move: "pop-1",
    },
    { d: "M15 3h5a1 1 0 0 1 1 1v4h-7V4a1 1 0 0 1 1-1Z", move: "pop-2" },
    {
      body: true,
      d: "M14 12h7v8a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1Z",
      move: "pop-3",
    },
    { d: "M3 16h7v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z", move: "pop-4" },
  ],
  projects: [
    {
      body: true,
      d: "M4 20a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4l2 3h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2Z",
    },
    { d: "M8 10.5v4", move: "grow-1" },
    { d: "M12 10.5v6", move: "grow-2" },
    { d: "M16 10.5v2", move: "grow-3" },
  ],
  roadmap: [
    { body: true, d: "M9 4 3 6.5v14L9 18l6 2.5 6-2.5V4l-6 2.5Z" },
    { d: "M9 4v14" },
    { d: "M15 6.5v14" },
  ],
  tasks: [
    { d: "m3 6.5 2 2 4-4", move: "draw" },
    { d: "m3 16.5 2 2 4-4", move: "draw-late" },
    { d: "M13 6.5h8M13 12h8M13 17.5h8" },
  ],
} as const satisfies Record<
  string,
  ReadonlyArray<{ body?: boolean; d: string; move?: string }>
>;

export type NavIconName = keyof typeof icons;

export function NavIcon({ name }: { name: NavIconName }) {
  const parts: ReadonlyArray<{ body?: boolean; d: string; move?: string }> =
    icons[name];
  return (
    <svg
      aria-hidden="true"
      className={`nav-icon nav-icon-${name}`}
      height="20"
      viewBox="0 0 24 24"
      width="20"
    >
      {parts.map(({ body, d, move }) => (
        <path
          className={
            [body ? "nav-icon-body" : "", move ? `nav-move-${move}` : ""]
              .filter(Boolean)
              .join(" ") || undefined
          }
          d={d}
          key={d}
          pathLength={move?.startsWith("draw") ? 1 : undefined}
        />
      ))}
    </svg>
  );
}

/** A tab's name whose letters ride a small wave. Screen readers get it whole. */
export function WaveLabel({ text }: { text: string }) {
  return (
    <span className="wave-label">
      <span className="visually-hidden">{text}</span>
      <span aria-hidden="true">
        {[...text].map((letter, index) => (
          <span
            className="wave-letter"
            key={index}
            style={{ animationDelay: `${20 + index * 9}ms` }}
          >
            {letter}
          </span>
        ))}
      </span>
    </span>
  );
}
