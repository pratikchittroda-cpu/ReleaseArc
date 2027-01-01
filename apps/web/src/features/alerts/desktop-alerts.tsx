import { useState } from "react";
import { Button } from "@releasearc/ui";

function permission(): NotificationPermission | "unsupported" {
  return typeof Notification === "undefined"
    ? "unsupported"
    : Notification.permission;
}

/** Shows a system notification when the user is looking at something else. */
export function showDesktopAlert({
  body,
  id,
  title,
  url,
}: {
  body: string;
  id: string;
  title: string;
  url: string | null;
}) {
  if (permission() !== "granted") return;
  if (!document.hidden && document.hasFocus()) return;
  try {
    // The shared tag keeps several open tabs from repeating the same alert.
    const notification = new Notification(title, { body, tag: id });
    notification.onclick = () => {
      window.focus();
      if (url) window.open(url, "_blank", "noopener,noreferrer");
      notification.close();
    };
  } catch {
    // Some mobile browsers only allow system notifications from a worker.
  }
}

export function DesktopAlertsControl() {
  const [state, setState] = useState(permission);
  if (state === "unsupported") return null;
  if (state === "default") {
    return (
      <Button
        onClick={() =>
          void Notification.requestPermission().then(setState, () => undefined)
        }
        size="sm"
        variant="secondary"
      >
        Turn on desktop alerts
      </Button>
    );
  }
  return (
    <span className="muted">
      {state === "granted"
        ? "Desktop alerts are on"
        : "Desktop alerts are blocked in your browser settings"}
    </span>
  );
}
