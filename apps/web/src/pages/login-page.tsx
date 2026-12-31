import { type FormEvent, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Github as GithubLogo } from "lucide-react";

import { punches, TicketDrawing } from "../app/ticket.js";
import { useAuth } from "../app/auth-context.js";

interface LoginLocationState {
  error?: string;
  from?: string;
}

export function LoginPage() {
  const {
    demoModeEnabled,
    enterDemoMode,
    error: authError,
    githubAuthEnabled,
    isDemoMode,
    localTestAccounts,
    requestMagicLink,
    signInWithGithub,
    signInWithPassword,
  } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const state = location.state as LoginLocationState | null;
  const destination = state?.from ?? "/app";
  const [email, setEmail] = useState("");
  const [isPending, setIsPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsPending(true);
    setMessage(null);
    const result = await requestMagicLink(email);
    setIsPending(false);

    if (!result.error) {
      setMessage("Check your email for a secure ReleaseArc sign-in link.");
    }
  }

  async function handleGithubSignIn() {
    setIsPending(true);
    setMessage(null);
    const result = await signInWithGithub();
    setIsPending(false);

    if (!result.error) {
      navigate(destination, { replace: true });
    }
  }

  async function handleLocalAccountSignIn(
    account: (typeof localTestAccounts)[number],
  ) {
    setIsPending(true);
    setMessage(null);
    const result = await signInWithPassword(account.email, account.password);
    setIsPending(false);
    if (!result.error) navigate(destination, { replace: true });
  }

  function handleDemoMode() {
    enterDemoMode();
    navigate(destination, { replace: true });
  }

  return (
    <section className="auth-card auth-card-wide" aria-labelledby="login-title">
      <div className="auth-card-intro">
        <svg
          aria-hidden="true"
          className="auth-arc"
          fill="none"
          viewBox="0 0 700 460"
        >
          <path className="auth-track" d="M70 460A280 340 0 0 1 630 460" />
          <path className="auth-scale" d="M30 460A320 380 0 0 1 670 460" />
          {[
            [94, 316],
            [186, 193],
            [350, 120],
            [514, 193],
            [606, 316],
          ].map(([x, y], index) => (
            <g
              key={index}
              transform={`translate(${(x ?? 0) - 13} ${(y ?? 0) - 13}) scale(1.08)`}
            >
              <path className="punch" d={punches[index]?.d} />
            </g>
          ))}
          <g transform="translate(350 120) scale(1.2)">
            <TicketDrawing
              code="PULSE-42"
              progress={{ cleared: 2, now: 2 }}
              title="Retry payments"
            />
          </g>
        </svg>
        <h1 id="login-title">Pick up where the work is.</h1>
        <p>
          Your tasks, reviews, checks and releases are waiting in one place.
        </p>
      </div>
      <div className="auth-card-form">
        <div className="auth-form-heading">
          <h2>Sign in to ReleaseArc</h2>
          <p>
            We’ll email you a one-time link. There is no separate signup screen:
            new here? Use the same form.
          </p>
        </div>
        {state?.error || authError ? (
          <p className="auth-error" role="alert">
            {state?.error ?? authError}
          </p>
        ) : null}
        {message ? (
          <p className="auth-success" role="status">
            {message}
          </p>
        ) : null}
        <form className="auth-form" onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="email">Work email</label>
            <input
              autoComplete="email"
              className="pp-input"
              id="email"
              name="email"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@company.com"
              required
              type="email"
              value={email}
            />
          </div>
          <button
            className="button button-primary"
            disabled={isPending}
            type="submit"
          >
            {isPending ? "Sending link…" : "Send magic link"}
          </button>
        </form>
        {githubAuthEnabled ? (
          <>
            <div className="auth-divider" aria-hidden="true">
              <span>or</span>
            </div>
            <button
              className="button button-secondary auth-provider-button"
              disabled={isPending}
              onClick={handleGithubSignIn}
              type="button"
            >
              <GithubLogo aria-hidden="true" size={18} />
              Continue with GitHub
            </button>
          </>
        ) : null}
        {demoModeEnabled ? (
          <div className="demo-access-panel">
            <div>
              <span className="demo-access-label">Local preview</span>
              <p>
                {isDemoMode
                  ? "Demo mode is active on this browser."
                  : "Explore the workspace without connecting an account."}
              </p>
            </div>
            <button
              className="button button-demo"
              disabled={isPending}
              onClick={handleDemoMode}
              type="button"
            >
              {isDemoMode ? "Open demo workspace" : "Continue in demo mode"}
            </button>
          </div>
        ) : null}
        {localTestAccounts.length ? (
          <div className="demo-access-panel">
            <div>
              <span className="demo-access-label">Realtime test accounts</span>
              <p>Use separate browser profiles to test two live users.</p>
            </div>
            <div className="project-actions">
              {localTestAccounts.map((account) => (
                <button
                  className="button button-secondary button-small"
                  disabled={isPending}
                  key={account.email}
                  onClick={() => void handleLocalAccountSignIn(account)}
                  type="button"
                >
                  {account.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <p className="muted auth-return-link">
          <Link to="/">Back to the home page</Link>
        </p>
      </div>
    </section>
  );
}
