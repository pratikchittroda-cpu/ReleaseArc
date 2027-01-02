import { useMemo } from "react";

import { useAuth } from "../app/auth-context.js";
import { useProject } from "../app/project-context.js";
import {
  demoSnapshot,
  demoWaitingForReview,
} from "../features/dashboard/demo-snapshot.js";
import { LiveDashboardPage } from "../features/dashboard/live-dashboard.js";
import { ProjectDashboard } from "../features/dashboard/project-dashboard.js";

export function DashboardPage() {
  const { isDemoMode } = useAuth();
  const { project } = useProject();
  const sample = useMemo(
    () => ({ ...demoSnapshot(), waitingForReview: demoWaitingForReview() }),
    [],
  );

  return isDemoMode ? (
    <ProjectDashboard
      project={project}
      snapshot={sample}
      taskPath={() => "/app/tasks"}
    />
  ) : (
    <LiveDashboardPage />
  );
}
