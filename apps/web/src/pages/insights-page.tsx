import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { useAuth } from "../app/auth-context.js";
import { useOrganization } from "../app/organization-context.js";
import { useProject } from "../app/project-context.js";
import { demoHistory } from "../features/insights/demo-history.js";
import {
  loadInsightHistory,
  type InsightHistory,
  type LoadInsightHistory,
} from "../features/insights/insights-repository.js";
import { buildInsights } from "../features/insights/insights.js";
import { InsightsView } from "../features/insights/insights-view.js";

function DemoInsights() {
  const insights = useMemo(() => buildInsights(demoHistory()), []);
  return <InsightsView insights={insights} />;
}

export function LiveInsights({
  load = loadInsightHistory,
  organizationId,
  projectId,
}: {
  load?: LoadInsightHistory;
  organizationId: string;
  projectId: string;
}) {
  const [history, setHistory] = useState<InsightHistory | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    load({ organizationId, projectId })
      .then((loaded) => {
        if (active) setHistory(loaded);
      })
      .catch((loadError: unknown) => {
        if (!active) return;
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Could not load insights.",
        );
      });
    return () => {
      active = false;
    };
  }, [load, organizationId, projectId]);

  const insights = useMemo(
    () => (history ? buildInsights(history.rows) : null),
    [history],
  );

  if (error) {
    return (
      <p className="auth-error" role="alert">
        {error}
      </p>
    );
  }
  if (!history || !insights) {
    return (
      <p className="muted" role="status">
        Loading insights…
      </p>
    );
  }
  if (history.rows.length === 0) {
    return (
      <section className="activity-panel delivery-empty">
        <h2>No GitHub history yet</h2>
        <p className="muted">
          Connect a repository, or use Repair connection to import its recent
          pull requests and commits.
        </p>
        <Link className="button button-primary" to="/app/projects">
          Go to Projects
        </Link>
      </section>
    );
  }
  return <InsightsView insights={insights} isPartial={history.isPartial} />;
}

export function InsightsPage() {
  const { isDemoMode } = useAuth();
  const { selectedOrganizationId } = useOrganization();
  const { isLoading, project } = useProject();

  return (
    <section aria-labelledby="insights-title">
      <div className="page-heading">
        <div>
          <h1 id="insights-title">Insights</h1>
          <p>
            What shipped and where work waits. It measures pull requests, never
            people.
          </p>
        </div>
      </div>
      {isDemoMode ? (
        <DemoInsights />
      ) : selectedOrganizationId && project.id ? (
        <LiveInsights
          key={project.id}
          organizationId={selectedOrganizationId}
          projectId={project.id}
        />
      ) : (
        <section className="activity-panel">
          <p className="muted">
            {isLoading ? "Loading project…" : "Choose a project first."}
          </p>
        </section>
      )}
    </section>
  );
}
