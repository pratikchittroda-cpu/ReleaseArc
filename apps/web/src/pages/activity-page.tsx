import { useState } from "react";
import { Link } from "react-router-dom";

import { useAuth } from "../app/auth-context.js";
import { useOrganization } from "../app/organization-context.js";
import { useProject } from "../app/project-context.js";
import {
  ActivityFilters,
  ActivityWorkspace,
  DeliveryList,
  NO_FILTER,
  NoMatches,
} from "../features/activity/activity-workspace.js";
import { demoActivity } from "../features/activity/demo-deliveries.js";
import {
  branchNames,
  pullRequestsInState,
} from "../features/activity/delivery-repository.js";
import "../features/activity/activity.css";

function DemoActivity() {
  const [deliveries] = useState(demoActivity);
  const [filter, setFilter] = useState(NO_FILTER);
  const { branch, kind, state } = filter;
  const ofKind = deliveries.filter(
    (delivery) => !kind || delivery.kind === kind,
  );
  const onBranch = ofKind.filter(
    (delivery) => !branch || delivery.ref === branch,
  );
  const shown = state ? pullRequestsInState(onBranch, state) : onBranch;

  return (
    <div className="delivery-workspace">
      <p className="delivery-warning" role="status">
        This is sample data. Sign in and connect a repository to see your own
        GitHub activity.
      </p>
      <ActivityFilters
        branches={branchNames(ofKind)}
        onChange={setFilter}
        value={filter}
      />
      <section className="activity-panel">
        {shown.length > 0 ? <DeliveryList deliveries={shown} /> : <NoMatches />}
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
