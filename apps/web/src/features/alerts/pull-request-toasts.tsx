import { useCallback, useEffect, useRef, useState } from "react";
import { Toast } from "@releasearc/ui";

import type { ProjectSummary } from "../../app/project-context.js";
import { showDesktopAlert } from "./desktop-alerts.js";
import {
  subscribeToPullRequests,
  type PullRequestAlert,
  type SubscribeToPullRequests,
} from "./pull-request-alerts.js";
import "./pull-request-toasts.css";

const VISIBLE_MS = 8_000;
const MAX_TOASTS = 4;

const titles: Record<PullRequestAlert["event"], string> = {
  merged: "Pull request merged",
  opened: "Pull request opened",
};

function describe(alert: PullRequestAlert, projects: ProjectSummary[]) {
  const project = projects.find(({ id }) => id === alert.projectId);
  return [alert.title, alert.actor && `by ${alert.actor}`, project?.name]
    .filter(Boolean)
    .join(" · ");
}

function PullRequestToast({
  alert,
  message,
  onDismiss,
}: {
  alert: PullRequestAlert;
  message: string;
  onDismiss: (id: string) => void;
}) {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The countdown waits until the tab is visible, so nothing is missed.
    const update = () => {
      clearTimeout(timer);
      if (!document.hidden) {
        timer = setTimeout(() => onDismiss(alert.id), VISIBLE_MS);
      }
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [alert.id, onDismiss]);

  return (
    <Toast
      action={
        alert.url ? (
          <a href={alert.url} rel="noreferrer" target="_blank">
            View on GitHub
          </a>
        ) : null
      }
      message={message}
      onDismiss={() => onDismiss(alert.id)}
      title={titles[alert.event]}
      tone={alert.event === "merged" ? "success" : "neutral"}
    />
  );
}

export function PullRequestToasts({
  organizationId,
  projects,
  subscribe = subscribeToPullRequests,
}: {
  organizationId: string;
  projects: ProjectSummary[];
  subscribe?: SubscribeToPullRequests;
}) {
  const [alerts, setAlerts] = useState<PullRequestAlert[]>([]);
  const projectsRef = useRef(projects);
  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  useEffect(() => {
    setAlerts([]);
    return subscribe(organizationId, (alert) => {
      setAlerts((current) => [...current, alert].slice(-MAX_TOASTS));
      showDesktopAlert({
        body: describe(alert, projectsRef.current),
        id: alert.id,
        title: titles[alert.event],
        url: alert.url,
      });
    });
  }, [organizationId, subscribe]);

  const dismiss = useCallback((id: string) => {
    setAlerts((current) => current.filter((alert) => alert.id !== id));
  }, []);

  return (
    <div className="pull-request-toasts">
      {alerts.map((alert) => (
        <PullRequestToast
          alert={alert}
          key={alert.id}
          message={describe(alert, projects)}
          onDismiss={dismiss}
        />
      ))}
    </div>
  );
}
