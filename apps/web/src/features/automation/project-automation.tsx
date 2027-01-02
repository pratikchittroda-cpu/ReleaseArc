import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from "@releasearc/ui";

import { supabase } from "../../app/auth-client.js";
import "./automation.css";

interface SlackSettings {
  stuck_after_hours: number;
  weekly_summary: boolean;
}

const DEFAULT_HOURS = "24";

/** Task moves and Slack alerts for one project. */
export function ProjectAutomation({
  canAdminister,
  organizationId,
  projectId,
}: {
  canAdminister: boolean;
  organizationId: string;
  projectId: string;
}) {
  const [movesTasks, setMovesTasks] = useState<boolean | null>(null);
  const [slack, setSlack] = useState<SlackSettings | null>(null);
  const [canUseSlack, setCanUseSlack] = useState(false);
  const [url, setUrl] = useState("");
  const [hours, setHours] = useState(DEFAULT_HOURS);
  const [weekly, setWeekly] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const scope = {
    target_organization_id: organizationId,
    target_project_id: projectId,
  };

  const load = useCallback(async () => {
    const [project, alerts] = await Promise.all([
      supabase.from("projects").select("auto_move_tasks").eq("id", projectId),
      supabase.rpc("get_slack_alerts", {
        target_organization_id: organizationId,
        target_project_id: projectId,
      }),
    ]);
    const setting = (
      project.data as Array<{ auto_move_tasks?: unknown }> | null
    )?.[0]?.auto_move_tasks;
    const saved =
      (alerts.data as SlackSettings[] | null | undefined)?.[0] ?? null;
    return {
      canUseSlack: !alerts.error && Array.isArray(alerts.data),
      movesTasks: typeof setting === "boolean" ? setting : null,
      slack: saved,
    };
  }, [organizationId, projectId]);

  const show = useCallback((loaded: Awaited<ReturnType<typeof load>>) => {
    setMovesTasks(loaded.movesTasks);
    setCanUseSlack(loaded.canUseSlack);
    setSlack(loaded.slack);
    setHours(String(loaded.slack?.stuck_after_hours ?? DEFAULT_HOURS));
    setWeekly(loaded.slack?.weekly_summary ?? true);
  }, []);

  useEffect(() => {
    let active = true;
    void load().then((loaded) => {
      if (active) show(loaded);
    });
    return () => {
      active = false;
    };
  }, [load, show]);

  async function run(
    action: () => PromiseLike<{ error: { message: string } | null }>,
    done: string,
  ) {
    setIsBusy(true);
    setError(null);
    setMessage(null);
    const { error: actionError } = await action();
    if (actionError) setError(actionError.message);
    else {
      setMessage(done);
      setUrl("");
      show(await load());
    }
    setIsBusy(false);
  }

  function saveSlack(event: FormEvent) {
    event.preventDefault();
    void run(
      () =>
        supabase.rpc("save_slack_alerts", {
          ...scope,
          new_stuck_after_hours: Number(hours),
          new_webhook_url: url.trim() || null,
          new_weekly_summary: weekly,
        }),
      "Slack alerts saved.",
    );
  }

  if (movesTasks === null && !canUseSlack) return null;

  return (
    <Card>
      <CardHeader>
        <div className="integration-card-heading">
          <div>
            <CardTitle>Automation</CardTitle>
            <CardDescription>
              Keep tasks up to date and tell the team when a pull request is
              stuck.
            </CardDescription>
          </div>
          {canUseSlack ? (
            <Badge tone={slack ? "success" : "neutral"}>
              {slack ? "Slack connected" : "Slack not connected"}
            </Badge>
          ) : null}
        </div>
      </CardHeader>
      <CardContent>
        <div className="automation">
          {movesTasks === null ? null : (
            <label className="automation-choice">
              <input
                checked={movesTasks}
                disabled={isBusy || !canAdminister}
                onChange={(event) => {
                  const next = event.target.checked;
                  void run(
                    () =>
                      supabase
                        .from("projects")
                        .update({ auto_move_tasks: next })
                        .eq("id", projectId),
                    next
                      ? "Pull requests now move their tasks."
                      : "Pull requests no longer move tasks.",
                  );
                }}
                type="checkbox"
              />
              <span>
                <strong>Move tasks with their pull requests</strong>
                <span>
                  Opening a pull request moves its task to In review. Merging it
                  into the default branch completes the task. The pull
                  request&apos;s title or branch must contain the task key.
                </span>
              </span>
            </label>
          )}
          {canUseSlack && canAdminister ? (
            <form className="automation-slack" onSubmit={saveSlack}>
              <h3>Slack alerts</h3>
              <p className="muted">
                In Slack, add an{" "}
                <a
                  href="https://api.slack.com/messaging/webhooks"
                  rel="noreferrer"
                  target="_blank"
                >
                  incoming webhook
                </a>{" "}
                to your channel, then paste its URL here. The URL is stored
                privately and is not shown again.
              </p>
              <Input
                autoComplete="off"
                label="Slack webhook URL"
                onChange={(event) => setUrl(event.target.value)}
                placeholder={
                  slack
                    ? "Saved. Paste a new URL to replace it"
                    : "https://hooks.slack.com/services/…"
                }
                required={!slack}
                type="password"
                value={url}
              />
              <Input
                label="Alert when a pull request waits this many hours"
                max={336}
                min={1}
                onChange={(event) => setHours(event.target.value)}
                required
                type="number"
                value={hours}
              />
              <label className="automation-choice">
                <input
                  checked={weekly}
                  onChange={(event) => setWeekly(event.target.checked)}
                  type="checkbox"
                />
                <span>
                  <strong>Send a weekly summary</strong>
                  <span>Mondays at 08:00 UTC</span>
                </span>
              </label>
              <div className="automation-actions">
                <Button disabled={isBusy} size="sm" type="submit">
                  {slack ? "Save" : "Connect Slack"}
                </Button>
                {slack ? (
                  <>
                    <Button
                      disabled={isBusy}
                      onClick={() =>
                        void run(
                          () => supabase.rpc("send_slack_test", scope),
                          "Test sent. Look for it in your Slack channel.",
                        )
                      }
                      size="sm"
                      type="button"
                      variant="secondary"
                    >
                      Send a test
                    </Button>
                    <Button
                      disabled={isBusy}
                      onClick={() =>
                        void run(
                          () => supabase.rpc("remove_slack_alerts", scope),
                          "Slack disconnected.",
                        )
                      }
                      size="sm"
                      type="button"
                      variant="danger"
                    >
                      Disconnect Slack
                    </Button>
                  </>
                ) : null}
              </div>
            </form>
          ) : null}
          {message ? <p role="status">{message}</p> : null}
          {error ? (
            <p className="auth-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
