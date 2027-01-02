import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { PageLayout } from "@releasearc/ui";

import { supabase } from "../../app/auth-client.js";
import { useAuth } from "../../app/auth-context.js";
import { useOrganization } from "../../app/organization-context.js";
import { useProject } from "../../app/project-context.js";
import { subscribeToProject } from "../activity/project-realtime.js";
import { taskDetailPath } from "../tasks/task-detail-repository.js";
import {
  ProjectDashboard,
  type DashboardSnapshot,
} from "./project-dashboard.js";
import {
  waitingFromRow,
  type WaitingPullRequestRow,
} from "./waiting-for-review.js";
import {
  readDashboardSnapshot,
  writeDashboardSnapshot,
} from "../../app/workspace-cache.js";

interface DashboardTaskRow {
  id: string;
  status: string;
  task_number: number;
  title: string;
}

interface DashboardEventRow {
  event_type: string;
  occurred_at: string;
  task_id: string;
}

interface DashboardSnapshotRow {
  active_task_count: number;
  completed_task_count: number;
  events: DashboardEventRow[];
  in_review_task_count: number;
  risks?: Array<{
    id: string;
    next_move: string;
    reason: string;
    severity: "high" | "medium";
    task_id: string;
    task_number: number;
    title: string;
  }>;
  tasks: DashboardTaskRow[];
  total_task_count: number;
}

function dashboardError(error: { message: string } | null) {
  return error
    ? new Error(error.message || "Could not load dashboard data.")
    : null;
}

async function loadDashboardSnapshot(
  organizationId: string,
  projectId: string,
): Promise<DashboardSnapshot> {
  const [
    { data, error },
    { data: riskData, error: riskError },
    { data: waitingData, error: waitingError },
  ] = await Promise.all([
    supabase.rpc("get_project_dashboard_snapshot", {
      target_organization_id: organizationId,
      target_project_id: projectId,
    }),
    supabase.rpc("get_project_delivery_risks", {
      target_organization_id: organizationId,
      target_project_id: projectId,
    }),
    supabase.rpc("project_review_queue", { target_project_id: projectId }),
  ]);
  const firstError = dashboardError(error);
  if (firstError) {
    throw firstError;
  }

  const row = (
    Array.isArray(data) ? data[0] : data
  ) as DashboardSnapshotRow | null;
  if (!row) {
    throw new Error("Could not load dashboard data.");
  }

  const riskRow = (Array.isArray(riskData) ? riskData[0] : riskData) as {
    risks?: DashboardSnapshotRow["risks"];
  } | null;

  const tasks = (row.tasks ?? []).map((task) => ({
    id: task.id,
    status: task.status,
    taskNumber: task.task_number,
    title: task.title,
  }));

  return {
    activeTaskCount: Number(row.active_task_count),
    completedTaskCount: Number(row.completed_task_count),
    events: (row.events ?? []).map((event) => ({
      eventType: event.event_type,
      occurredAt: event.occurred_at,
      taskId: event.task_id,
    })),
    inReviewTaskCount: Number(row.in_review_task_count),
    risks:
      riskError || !riskRow?.risks
        ? []
        : riskRow.risks.map((risk) => ({
            id: risk.id,
            nextMove: risk.next_move,
            reason: risk.reason,
            severity: risk.severity,
            taskId: risk.task_id,
            taskNumber: risk.task_number,
            title: risk.title,
          })),
    tasks,
    totalTaskCount: Number(row.total_task_count),
    waitingForReview:
      waitingError || !Array.isArray(waitingData)
        ? undefined
        : (waitingData as WaitingPullRequestRow[]).map(waitingFromRow),
  };
}

function EmptyDashboard({ needsOrganization }: { needsOrganization: boolean }) {
  return (
    <PageLayout
      description={
        needsOrganization
          ? "Create an organization to give your account a real workspace."
          : "Create a project to start seeing live tasks, events, and delivery signals."
      }
      eyebrow="Workspace setup"
      title="Welcome to ReleaseArc"
    >
      <section className="activity-panel dashboard-empty-state">
        <h3>
          {needsOrganization
            ? "Create your first organization."
            : "Create your first project."}
        </h3>
        <p className="muted">
          Once your workspace has data, this dashboard will show live metrics
          from your organization and project.
        </p>
        <Link
          className="button button-primary"
          to={needsOrganization ? "/app/organization" : "/app/projects"}
        >
          {needsOrganization ? "Set up organization" : "Create project"}
          <ArrowRight aria-hidden="true" size={17} />
        </Link>
      </section>
    </PageLayout>
  );
}

function DashboardLoadingState() {
  return (
    <div aria-live="polite" className="dashboard" role="status">
      <span className="visually-hidden">Loading project overview</span>
      <div className="dashboard-skeleton dashboard-skeleton-title" />
      <div className="dashboard-skeleton dashboard-skeleton-hero" />
      <div className="dashboard-columns">
        <div className="dashboard-skeleton dashboard-skeleton-panel" />
        <div className="dashboard-skeleton dashboard-skeleton-panel" />
      </div>
    </div>
  );
}

export function LiveDashboardPage() {
  const { session, status } = useAuth();
  const {
    error: organizationError,
    isLoading: loadingOrganizations,
    selectedOrganizationId,
  } = useOrganization();
  const {
    error: projectError,
    isLoading: loadingProjects,
    project,
  } = useProject();
  const [dashboardErrorMessage, setDashboardErrorMessage] = useState<
    string | null
  >(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshSequence, setRefreshSequence] = useState(0);
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const hasRealScope = Boolean(
    status === "authenticated" &&
      session &&
      selectedOrganizationId &&
      project.id,
  );

  useEffect(() => {
    let active = true;

    if (!hasRealScope || !session || !selectedOrganizationId || !project.id) {
      setDashboardErrorMessage(null);
      setIsRefreshing(false);
      setSnapshot(null);
      return () => {
        active = false;
      };
    }

    const cachedSnapshot = readDashboardSnapshot(
      session.user.id,
      selectedOrganizationId,
      project.id,
    );
    setSnapshot(cachedSnapshot);
    setDashboardErrorMessage(null);
    setIsRefreshing(true);
    void loadDashboardSnapshot(selectedOrganizationId, project.id)
      .then((nextSnapshot) => {
        if (active) {
          setSnapshot(nextSnapshot);
          writeDashboardSnapshot(
            session.user.id,
            selectedOrganizationId,
            project.id,
            nextSnapshot,
          );
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setDashboardErrorMessage(
            error instanceof Error
              ? error.message
              : "Could not load dashboard data.",
          );
        }
      })
      .finally(() => {
        if (active) {
          setIsRefreshing(false);
        }
      });

    return () => {
      active = false;
    };
  }, [
    hasRealScope,
    project.id,
    refreshSequence,
    selectedOrganizationId,
    session,
    status,
  ]);

  useEffect(() => {
    if (!hasRealScope) return undefined;
    return subscribeToProject(
      project.id,
      ["tasks", "task_events", "delivery_objects"],
      { onChange: () => setRefreshSequence((current) => current + 1) },
    );
  }, [hasRealScope, project.id]);

  if (status === "loading" || loadingOrganizations || loadingProjects) {
    return <DashboardLoadingState />;
  }

  if (organizationError || projectError) {
    return (
      <p className="auth-error" role="alert">
        {organizationError ?? projectError}
      </p>
    );
  }

  if (!session || !selectedOrganizationId) {
    return <EmptyDashboard needsOrganization />;
  }

  if (!project.id) {
    return <EmptyDashboard needsOrganization={false} />;
  }

  if (dashboardErrorMessage && !snapshot) {
    return (
      <p className="auth-error" role="alert">
        {dashboardErrorMessage}
      </p>
    );
  }

  if (!snapshot) {
    return <DashboardLoadingState />;
  }

  return (
    <ProjectDashboard
      isRefreshing={isRefreshing}
      onRefresh={() => setRefreshSequence((current) => current + 1)}
      project={project}
      snapshot={snapshot}
      taskPath={(taskId) =>
        taskDetailPath(
          { organizationId: selectedOrganizationId, projectId: project.id },
          taskId,
        )
      }
    />
  );
}
