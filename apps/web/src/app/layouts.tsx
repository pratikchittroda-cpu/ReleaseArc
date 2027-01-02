import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router-dom";
import { ChevronsUpDown, LogOut, Menu, X } from "lucide-react";

import { ReleaseArcMark } from "./brand.js";
import { useGlidingPill } from "./gliding-pill.js";
import { NavIcon, WaveLabel } from "./nav-icon.js";
import { useAuth } from "./auth-context.js";
import { useOrganization } from "./organization-context.js";
import { PublicHeader } from "./public-header.js";
import { useProject } from "./project-context.js";
import { currentUserDisplayName } from "./user-directory.js";
import { PullRequestToasts } from "../features/alerts/pull-request-toasts.js";
import { useNotifications } from "../features/notifications/use-notifications.js";
import { NotificationHeaderLink } from "../pages/notifications-page.js";

const navigationGroups = [
  {
    items: [
      { end: true, icon: "overview", label: "Overview", to: "/app" },
      { end: false, icon: "activity", label: "Activity", to: "/app/activity" },
      { end: false, icon: "insights", label: "Insights", to: "/app/insights" },
      {
        end: false,
        icon: "notifications",
        label: "Notifications",
        to: "/app/notifications",
      },
    ],
    label: "Watch",
  },
  {
    items: [
      { end: false, icon: "tasks", label: "Tasks", to: "/app/tasks" },
      { end: false, icon: "board", label: "Board", to: "/app/board" },
      { end: false, icon: "backlog", label: "Backlog", to: "/app/backlog" },
      { end: false, icon: "roadmap", label: "Roadmap", to: "/app/roadmap" },
    ],
    label: "Plan",
  },
  {
    items: [
      {
        end: false,
        icon: "projects",
        label: "Projects",
        to: "/app/projects",
      },
      {
        end: false,
        icon: "organization",
        label: "Organization",
        to: "/app/organization",
      },
    ],
    label: "Manage",
  },
] as const;

const navigationItems = navigationGroups.flatMap(({ items }) => [...items]);

function Brand() {
  return (
    <Link className="brand" to="/">
      <ReleaseArcMark size={32} />
      <span className="brand-name">ReleaseArc</span>
    </Link>
  );
}

export function PublicLayout() {
  const { status } = useAuth();

  if (status === "authenticated") {
    return <Navigate replace to="/app" />;
  }

  return (
    <div className="public-layout">
      <PublicHeader brand={<Brand />} />
      <main className="public-content">
        <Outlet />
      </main>
      <footer className="public-footer">
        <Brand />
        <p>Planning and GitHub delivery, on one arc.</p>
        <nav aria-label="Footer navigation">
          <a href="#product">Product</a>
          <a href="#how-it-works">How it works</a>
          <Link to="/auth/login">Sign in</Link>
        </nav>
      </footer>
    </div>
  );
}

export function AuthLayout() {
  const { status } = useAuth();
  const { pathname } = useLocation();

  // The callback page finishes sign-in and picks its own destination.
  if (status === "authenticated" && pathname !== "/auth/callback") {
    return <Navigate replace to="/app" />;
  }

  return (
    <div className="auth-layout">
      <header className="auth-header">
        <Brand />
      </header>
      <main className="auth-content">
        <Outlet />
      </main>
    </div>
  );
}

export function AppLayout() {
  const location = useLocation();
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const {
    isLoading: isLoadingProjects,
    project,
    projects,
    selectProject,
  } = useProject();
  const { isDemoMode, session, signOut } = useAuth();
  const {
    isLoading: isLoadingOrganizations,
    organizations,
    selectOrganization,
    selectedOrganizationId,
  } = useOrganization();
  const notificationScope = useMemo(
    () =>
      session && selectedOrganizationId
        ? {
            organizationId: selectedOrganizationId,
            userId: session.user.id,
          }
        : null,
    [selectedOrganizationId, session],
  );
  const { unreadCount } = useNotifications(notificationScope);
  const hasSelectedProject = Boolean(project.id);
  const accountLabel = isDemoMode
    ? "Demo workspace"
    : session
      ? currentUserDisplayName(session.user)
      : "Signed-in user";
  const accountInitial = accountLabel.slice(0, 1).toUpperCase();
  const activeIndex = navigationItems.findIndex(({ end, to }) =>
    end
      ? location.pathname === to
      : `${location.pathname}/`.startsWith(`${to}/`),
  );
  const currentPage = navigationItems[activeIndex];
  const navigation = useRef<HTMLElement>(null);
  useGlidingPill(navigation, activeIndex, "y");
  // Icons and names move when a tab is chosen, not when the page first loads.
  const [firstIndex] = useState(activeIndex);
  const [hasMoved, setHasMoved] = useState(false);
  if (!hasMoved && activeIndex !== firstIndex) setHasMoved(true);

  useEffect(() => {
    setIsMobileNavOpen(false);
  }, [location.pathname]);

  function closeMobileNavigation() {
    setIsMobileNavOpen(false);
  }

  return (
    <div className="app-shell">
      <aside
        className={`app-sidebar${
          isMobileNavOpen ? " app-sidebar-mobile-open" : ""
        }`}
        id="app-sidebar"
      >
        <div className="sidebar-brand-row">
          <Brand />
          <button
            aria-label="Close navigation"
            className="mobile-nav-close"
            onClick={closeMobileNavigation}
            type="button"
          >
            <X aria-hidden="true" size={18} strokeWidth={2} />
          </button>
        </div>
        <div className="project-switcher" aria-label="Current project">
          <span className="project-switcher-mark" aria-hidden="true">
            {hasSelectedProject ? project.key.slice(0, 1) : "—"}
          </span>
          <div className="project-switcher-copy">
            <span className="project-key">
              {hasSelectedProject ? project.key : "Workspace"}
            </span>
            <strong>{project.name}</strong>
          </div>
          {projects.length > 0 ? (
            <>
              <ChevronsUpDown aria-hidden="true" size={16} />
              <select
                aria-label="Current project"
                className="sidebar-select"
                disabled={isLoadingProjects}
                onChange={(event) => selectProject(event.target.value)}
                value={project.id}
              >
                {projects.map((availableProject) => (
                  <option key={availableProject.id} value={availableProject.id}>
                    {availableProject.key} · {availableProject.name}
                  </option>
                ))}
              </select>
            </>
          ) : organizations.length > 0 ? (
            <Link className="context-link" to="/app/projects">
              Create a project
            </Link>
          ) : null}
        </div>
        <nav
          aria-label="Primary navigation"
          className={`sidebar-nav${hasMoved ? " sidebar-nav-moved" : ""}`}
          ref={navigation}
        >
          <span aria-hidden="true" className="tab-pill" data-pill />
          <span aria-hidden="true" className="tab-glow" data-glow />
          {navigationGroups.map((group) => (
            <div className="nav-group" key={group.label}>
              <p className="nav-heading">{group.label}</p>
              {group.items.map((item) => (
                <NavLink
                  className={({ isActive }) =>
                    `nav-link${isActive ? " nav-link-active" : ""}`
                  }
                  data-tab
                  end={item.end}
                  key={item.to}
                  onClick={closeMobileNavigation}
                  to={item.to}
                >
                  <span aria-hidden="true" className="tab-ripple" data-ripple />
                  <NavIcon name={item.icon} />
                  <WaveLabel text={item.label} />
                  {item.to === "/app/notifications" && unreadCount ? (
                    <span aria-hidden="true" className="nav-link-count">
                      {unreadCount > 99 ? "99+" : unreadCount}
                    </span>
                  ) : null}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="organization-switcher">
            <span className="context-label">Organization context</span>
            {organizations.length > 0 ? (
              <select
                aria-label="Current organization"
                className="sidebar-select"
                disabled={isLoadingOrganizations}
                onChange={(event) => selectOrganization(event.target.value)}
                value={selectedOrganizationId}
              >
                {organizations.map((organization) => (
                  <option key={organization.id} value={organization.id}>
                    {organization.name} · {organization.role}
                  </option>
                ))}
              </select>
            ) : (
              <Link className="context-link" to="/app/organization">
                Set up an organization
              </Link>
            )}
          </div>
          <div className="sidebar-account">
            <span className="account-avatar" aria-hidden="true">
              {accountInitial}
            </span>
            <span>
              <strong>{accountLabel}</strong>
              <small>{session?.user.email ?? "Preview account"}</small>
            </span>
            <button
              aria-label="Sign out"
              className="sidebar-sign-out"
              onClick={() => void signOut()}
              title="Sign out"
              type="button"
            >
              <LogOut aria-hidden="true" size={17} strokeWidth={1.9} />
            </button>
          </div>
        </div>
      </aside>
      <button
        aria-label="Close navigation"
        className={`app-sidebar-backdrop${
          isMobileNavOpen ? " app-sidebar-backdrop-visible" : ""
        }`}
        onClick={closeMobileNavigation}
        type="button"
      />
      <div className="app-main">
        <header className="app-header">
          <button
            aria-controls="app-sidebar"
            aria-expanded={isMobileNavOpen}
            aria-label="Open navigation"
            className="mobile-nav-toggle"
            onClick={() => setIsMobileNavOpen(true)}
            type="button"
          >
            <Menu aria-hidden="true" size={18} strokeWidth={2} />
          </button>
          <div className="app-breadcrumbs">
            <span>{project.name}</span>
            <span aria-hidden="true">/</span>
            <strong>{currentPage?.label ?? "Task"}</strong>
          </div>
          <div className="app-header-actions">
            <NotificationHeaderLink unreadCount={unreadCount} />
            {isDemoMode ? (
              <span className="header-status">
                <span
                  aria-hidden="true"
                  className="status-dot status-dot-paused"
                />
                Sample data
              </span>
            ) : null}
          </div>
        </header>
        <main className="app-content" id="main-content">
          <div className="app-page" key={location.pathname}>
            <Outlet />
          </div>
        </main>
      </div>
      {notificationScope ? (
        <PullRequestToasts
          organizationId={notificationScope.organizationId}
          projects={projects}
        />
      ) : null}
    </div>
  );
}
