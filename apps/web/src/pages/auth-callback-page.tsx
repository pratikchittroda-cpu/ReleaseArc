import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { supabase } from "../app/auth-client.js";
import { useAuth } from "../app/auth-context.js";
import { LoadingState } from "../app/loading-state.js";

export function AuthCallbackPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { status } = useAuth();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const code = searchParams.get("code");
    const hashParams = new URLSearchParams(
      window.location.hash.replace(/^#/u, ""),
    );
    const callbackError =
      searchParams.get("error_description") ??
      searchParams.get("error") ??
      hashParams.get("error_description") ??
      hashParams.get("error");
    const requestedNextPath = searchParams.get("next");
    const nextPath =
      requestedNextPath?.startsWith("/") && !requestedNextPath.startsWith("//")
        ? requestedNextPath
        : "/app";

    if (callbackError) {
      setError(callbackError);
      return;
    }

    let active = true;
    async function finishSignIn() {
      const exchange = code
        ? await supabase.auth.exchangeCodeForSession(code)
        : null;
      // Without a code, the client reads the session from the URL fragment
      // itself; getSession waits for that to finish.
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (!active) return;
      if (data.session && !exchange?.error) {
        navigate(nextPath, { replace: true });
        return;
      }
      setError(
        exchange?.error?.message ??
          sessionError?.message ??
          "This sign-in link is missing or expired. Request a new link to continue.",
      );
    }
    void finishSignIn().catch(() => {
      if (active) setError("Sign-in could not be completed. Try again.");
    });

    return () => {
      active = false;
    };
  }, [navigate, searchParams]);

  const isSignedIn = status === "authenticated";

  if (error) {
    return (
      <section className="state-card" role="alert">
        <p className="eyebrow">Sign-in error</p>
        <h1>We could not complete sign-in</h1>
        <p className="muted">{error}</p>
        <button
          className="button button-primary"
          onClick={() =>
            navigate(isSignedIn ? "/app/projects" : "/auth/login", {
              replace: true,
            })
          }
          type="button"
        >
          {isSignedIn ? "Return to Projects" : "Request a new sign-in link"}
        </button>
      </section>
    );
  }

  return (
    <LoadingState
      message="Completing your secure sign-in."
      title="Signing in"
    />
  );
}
