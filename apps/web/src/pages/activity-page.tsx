import { useState } from "react";
import { Link } from "react-router-dom";

import { useAuth } from "../app/auth-context.js";
import { useOrganization } from "../app/organization-context.js";
import { useProject } from "../app/project-context.js";
import {
  ActivityWorkspace,
  DeliveryList,
  KindFilter,
} from "../features/activity/activity-workspace.js";
import { demoDeliveries } from "../features/activity/demo-deliveries.js";
import type { DeliveryKind } from "../features/activity/delivery-repository.js";
import "../features/activity/activity.css";

function DemoActivity() {
  const [deliveries] = useState(demoDeliveries);
  const [kind, setKind] = useState<DeliveryKind | null>(null);

  return (
    <div className="delivery-workspace">
      <p className="delivery-warning" role="status">
        This is sample data. Sign in and connect a repository to see your own
        GitHub activity.
      </p>
      <KindFilter onChange={setKind} value={kind} />
      <section className="activity-panel">
        <DeliveryList
          deliveries={deliveries.filter(
            (delivery) => !kind || delivery.kind === kind,
          )}
        />
      </section>
    </div>
  );
}

export function ActivityPage() {
  const { isDemoMode } = useAuth();
  const { selectedOrganizationId } = useOrganization();
  const { isLoading, project } = useProject();

  return (
    <section aria-labelledby="activity-title">
      <div className="page-heading">
        <div>
          <h1 id="activity-title">Live activity</h1>
          <p>
            Pull requests, reviews, CI checks, deployments and releases as they
            happen.
          </p>
        </div>
      </div>
      {isDemoMode ? (
        <DemoActivity />
      ) : selectedOrganizationId && project.id ? (
        <ActivityWorkspace
          key={project.id}
          scope={{
            organizationId: selectedOrganizationId,
            projectId: project.id,
          }}
        />
      ) : (
        <section className="activity-panel delivery-empty">
          {isLoading ? (
            <p className="muted">Loading project…</p>
          ) : (
            <>
              <h2>Choose a project first</h2>
              <p className="muted">
                GitHub activity is shown for the selected project.
              </p>
              <Link className="button button-primary" to="/app/projects">
                Go to Projects
              </Link>
            </>
          )}
        </section>
      )}
    </section>
  );
}
