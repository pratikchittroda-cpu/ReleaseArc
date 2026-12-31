import type { CSSProperties } from "react";

import { punches, PunchShape } from "./ticket.js";

interface LoadingStateProps {
  message?: string;
  title?: string;
}

export function LoadingState({
  message = "ReleaseArc is preparing your workspace.",
  title = "Loading workspace",
}: LoadingStateProps) {
  return (
    <section className="state-card" role="status" aria-live="polite">
      <div aria-hidden="true" className="loading-punches">
        {punches.map(({ label }, index) => (
          <span
            key={label}
            style={{ "--wait": `${index * 90}ms` } as CSSProperties}
          >
            <PunchShape index={index} size={28} />
          </span>
        ))}
      </div>
      <div>
        <h1>{title}</h1>
        <p className="muted">{message}</p>
      </div>
    </section>
  );
}
