import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { useAuth } from "../app/auth-context.js";
import { useOrganization } from "../app/organization-context.js";
import { useProject } from "../app/project-context.js";
import {
  NO_FILTER,
  useActivityFilter,
} from "../features/activity/activity-filter.js";
import {
  ActivityFilters,
  ActivityWorkspace,
  FilteredDeliveries,
  NoMatches,
} from "../features/activity/activity-workspace.js";
import { demoActivity } from "../features/activity/demo-deliveries.js";
import {
  branchNames,
  filterDeliveries,
} from "../features/activity/delivery-repository.js";
import "../features/activity/activity.css";

function DemoActivity() {
  const [deliveries] = useState(demoActivity);
  const [filter, setFilter] = useActivityFilter();
  const ofKind = deliveries.filter(
    ({ kind }) => !filter.kind || kind === filter.kind,
  );
  const unique = (values: Array<string | null>) => [
    ...new Set(values.filter((value) => value !== null)),
  ];
  const shown = filterDeliveries(deliveries, filter);

  return (
    <div className="delivery-workspace">
      <p className="delivery-warning" role="status">
        This is sample data. Sign in and connect a repository to see your own
        GitHub activity.
      </p>
      <ActivityFilters
        onChange={setFilter}
        options={{
          bases: unique(ofKind.map(({ base }) => base)),
          branches: branchNames(ofKind),
          people: unique(ofKind.map(({ actor }) => actor)),
        }}
        value={filter}
      />
      <section className="activity-panel">
        {shown.length > 0 ? (
          <FilteredDeliveries deliveries={shown} filter={filter} />
        ) : (
          <NoMatches />
        )}
      </section>
    </div>
  );
}

export function ActivityPage() {
  const { isDemoMode } = useAuth();
  const { selectedOrganizationId } = useOrganization();
  const { isLoading, project } = useProject();
  const [, setFilter] = useActivityFilter();
  const shownProjectId = useRef(project.id);

  // Another project has other branches and people.
  useEffect(() => {
    if (shownProjectId.current && project.id !== shownProjectId.current) {
      setFilter(NO_FILTER);
    }
    shownProjectId.current = project.id;
  }, [project.id, setFilter]);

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
