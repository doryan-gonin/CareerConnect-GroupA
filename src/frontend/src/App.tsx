import {
  addTransitionType,
  startTransition,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  ViewTransition,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import AppearanceControl from "./components/AppearanceControl";
import LoggedInScreen from "./components/LoggedInScreen";
import LoginForm from "./components/LoginForm";
import SignupForm from "./components/SignupForm";
import Navbar from "./components/Navbar";
import JobSearchPage from "./components/JobSearchPage";
import JobDetailPage from "./components/JobDetailPage";
import RecruiterDashboard from "./components/RecruiterDashboard";
import InterviewPrepPage from "./components/InterviewPrepPage";
import InterviewNewSession from "./components/InterviewNewSession";
import InterviewConversation from "./components/InterviewConversation";
import AnalyticsPage from "./components/AnalyticsPage";
import SavedJobsPage from "./components/SavedJobsPage";
import { logoutUser, getCurrentUser } from "./api/auth";
import { getApplication } from "./api/applications";
import type { Notification, NotificationTarget } from "./api/types";
import {
  createRouteEntry,
  currentRouteEntry,
  useRouteScroll,
  type RouteScroll,
} from "./hooks/useRouteScroll";
import { authStorage } from "./lib/authStorage";
import { isAllowedAppPath, normalizePath, parseRoute } from "./routes";

const TOKEN_STORAGE_KEY = "accessToken";
const SHELL_NAVIGATION = "shell-navigation";
const shellNavigationClass = { [SHELL_NAVIGATION]: "shell-route-fade", default: "none" };

function isSignedInPage(path: string, isRecruiter: boolean) {
  const route = parseRoute(path);
  return Boolean(
    route &&
    route.kind !== "login" &&
    route.kind !== "signup" &&
    route.kind !== "recruiter-dashboard" &&
    (!isRecruiter ||
      (!path.startsWith("/interview") &&
        path !== "/analytics" &&
        path !== "/saved" &&
        !path.endsWith("/apply"))),
  );
}

function App(): ReactNode {
  const [token, setToken] = useState(() => authStorage.getItem(TOKEN_STORAGE_KEY) || "");
  const [isRecruiter, setIsRecruiter] = useState(
    () => authStorage.getItem("isRecruiter") === "true",
  );
  const initialRawPath = normalizePath(window.location.pathname);
  const intendedPathRef = useRef(
    isAllowedAppPath(initialRawPath) && initialRawPath !== "/login" && initialRawPath !== "/signup"
      ? initialRawPath
      : "/dashboard",
  );
  const [{ path: currentPath, scroll }, setLocation] = useState<{
    path: string;
    scroll: RouteScroll;
  }>(() => {
    const path = token
      ? initialRawPath !== "/recruiter/dashboard" && isAllowedAppPath(initialRawPath)
        ? initialRawPath
        : "/dashboard"
      : initialRawPath === "/signup"
        ? "/signup"
        : "/login";
    return { path, scroll: { kind: "keep" } };
  });
  const initialUrl = useRef({ pathname: window.location.pathname, canonicalPath: currentPath });
  const mainRef = useRef<HTMLElement>(null);
  const entry = useRef<string>("");
  const positions = useRef(new Map<string, number>());
  useRouteScroll(currentPath, scroll, mainRef);
  const [signupSuccessMessage, setSignupSuccessMessage] = useState("");
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [notificationTarget, setNotificationTarget] = useState<NotificationTarget | null>(null);

  function canAnimateRoute() {
    return (
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
      typeof document.startViewTransition === "function" &&
      CSS.supports(`selector(:active-view-transition-type(${SHELL_NAVIGATION}))`)
    );
  }

  function updatePage(path: string, scroll: RouteScroll, animate: boolean, snapshot = true) {
    const motion = animate && canAnimateRoute();
    // Browse Jobs opens portaled controls immediately. The browser excludes
    // named snapshot descendants from hit testing while a fade is active.
    // A live fade also avoids classic-scrollbar overflow in the native overlay.
    const native =
      motion &&
      snapshot &&
      path !== "/jobs" &&
      !document.documentElement.matches(":active-view-transition") &&
      window.innerWidth === document.documentElement.clientWidth;
    const next = { path, scroll: { ...scroll, fadeIn: motion && !native } };
    if (native) {
      startTransition(() => {
        addTransitionType(SHELL_NAVIGATION);
        setLocation(next);
      });
    } else {
      setLocation(next);
    }
  }

  function navigate(
    newPath: string,
    { replace = false, redirect = false }: { replace?: boolean; redirect?: boolean } = {},
  ): void {
    const path = normalizePath(newPath);
    const from = window.location.pathname;
    if (from === path) return;

    if (!replace && entry.current) positions.current.set(entry.current, window.scrollY);
    if (redirect) {
      window.history.replaceState(window.history.state, "", path);
    } else {
      entry.current = createRouteEntry(path, !replace);
    }
    const signedInDestination = isSignedInPage(path, isRecruiter);
    const animate = Boolean(
      token &&
      !isLoggingOut &&
      !redirect &&
      signedInDestination &&
      isSignedInPage(from, isRecruiter),
    );
    const scrolled = window.scrollY !== 0;
    // Do not cross-fade two different scroll positions. Scrolled pushes keep
    // a short incoming fade on live content, but the swap and reset are immediate.
    const scroll: RouteScroll =
      signedInDestination && !redirect ? { kind: "top" } : { kind: "keep" };
    updatePage(path, scroll, animate, !scrolled);
  }

  const navigateFromEffect = useEffectEvent(navigate);

  // Only canonicalize the initial URL here; a pending route render cannot
  // rewrite a newer history entry. Own same-document scroll restoration.
  useEffect(() => {
    const { pathname, canonicalPath } = initialUrl.current;
    if (pathname !== canonicalPath && window.location.pathname === pathname) {
      window.history.replaceState(window.history.state, "", canonicalPath);
    }
    entry.current = currentRouteEntry();
    const previous = history.scrollRestoration;
    history.scrollRestoration = "manual";
    return () => {
      history.scrollRestoration = previous;
    };
  }, []);

  useEffect(() => {
    if (!token) return;

    let isMounted = true;
    getCurrentUser(token)
      .then((user) => {
        if (isMounted && typeof user.is_recruiter === "boolean") {
          setIsRecruiter(user.is_recruiter);
          authStorage.setItem("isRecruiter", String(user.is_recruiter));
        }
      })
      .catch((err) => {
        if (isMounted && err.message && err.message.toLowerCase().includes("token")) {
          authStorage.removeItem(TOKEN_STORAGE_KEY);
          authStorage.removeItem("isRecruiter");
          setToken("");
          setIsRecruiter(false);
          navigateFromEffect("/login");
        }
      });

    return () => {
      isMounted = false;
    };
  }, [token]);

  useEffect(() => {
    if (!token) return;

    let active = true;
    const redirect = (path: string): void => {
      queueMicrotask(() => {
        if (active) navigateFromEffect(path, { replace: true, redirect: true });
      });
    };

    // Redirect obsolete recruiter route to unified dashboard
    if (currentPath === "/recruiter/dashboard") {
      redirect("/dashboard");
    } else if (isRecruiter) {
      // Role-based route protection
      if (currentPath === "/saved") {
        redirect("/dashboard");
      } else if (currentPath.startsWith("/interview") || currentPath === "/analytics") {
        redirect("/dashboard");
      } else if (currentPath.endsWith("/apply")) {
        const match = currentPath.match(/^(\/jobs\/\d+)\/apply$/);
        redirect(match ? match[1] : "/dashboard");
      }
    }

    return () => {
      active = false;
    };
  }, [token, isRecruiter, currentPath]);

  const restorePage = useEffectEvent(() => {
    history.scrollRestoration = "manual";
    const nextPath = normalizePath(window.location.pathname);
    const hasToken = Boolean(authStorage.getItem(TOKEN_STORAGE_KEY));
    const signedInDestination = hasToken && isSignedInPage(nextPath, isRecruiter);
    const path = signedInDestination
      ? nextPath
      : hasToken
        ? "/dashboard"
        : nextPath === "/signup"
          ? "/signup"
          : "/login";
    if (window.location.pathname !== path)
      window.history.replaceState(window.history.state, "", path);
    if (entry.current) positions.current.set(entry.current, window.scrollY);
    entry.current = currentRouteEntry();
    const top = signedInDestination ? (positions.current.get(entry.current) ?? 0) : 0;
    const animate =
      signedInDestination && isSignedInPage(currentPath, isRecruiter) && path !== currentPath;
    // A restoration to a different viewport must not wait behind a native
    // snapshot. The layout effect restores before paint when possible.
    // A top-to-top traversal can fade its live content. Commit it synchronously
    // like other traversals; async browser snapshots are not needed for history.
    const fade = animate && window.scrollY === 0 && top === 0;
    flushSync(() => updatePage(path, { kind: "restore", top }, fade, false));
  });

  useEffect(() => {
    const onPopState = () => restorePage();
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  function handleSignedUp(_email?: string, _isRecruiter?: boolean): void {
    setSignupSuccessMessage("Account created! You can now log in.");
    navigate("/login");
  }

  function handleLoggedIn(accessToken: string, recruiterFlag?: boolean): void {
    setToken(accessToken);
    authStorage.setItem(TOKEN_STORAGE_KEY, accessToken);
    if (typeof recruiterFlag === "boolean") {
      setIsRecruiter(recruiterFlag);
      authStorage.setItem("isRecruiter", String(recruiterFlag));
    }
    const target = intendedPathRef.current || "/dashboard";
    intendedPathRef.current = "/dashboard";
    navigate(target);
  }

  async function handleLogout() {
    setIsLoggingOut(true);
    try {
      if (token) {
        await logoutUser(token);
      }
    } finally {
      authStorage.removeItem(TOKEN_STORAGE_KEY);
      authStorage.removeItem("isRecruiter");
      setToken("");
      setIsRecruiter(false);
      setNotificationTarget(null);
      setSignupSuccessMessage("");
      setIsLoggingOut(false);
      navigate("/login");
    }
  }

  async function handleNotificationClick(notification: Notification): Promise<void> {
    if (notification.reference_type === "job_deadline" && notification.reference_id) {
      navigate(`/jobs/${notification.reference_id}`);
      return;
    }
    if (notification.reference_type === "application" && notification.reference_id) {
      try {
        const application = await getApplication(token, notification.reference_id);
        if (application?.job_id) {
          if (isRecruiter) {
            setNotificationTarget({ applicationId: application.id, jobId: application.job_id });
            navigate("/dashboard");
            return;
          }
          navigate(`/jobs/${application.job_id}`);
          return;
        }
      } catch {
        // Fall back to the dashboard if the application cannot be resolved.
      }
    }
    navigate("/dashboard");
  }

  function openApplication(jobId: number): void {
    navigate(`/jobs/${jobId}/apply`);
  }

  if (token) {
    const parsedRoute = parseRoute(currentPath);
    let pageContent: ReactNode;

    if (parsedRoute?.kind === "job-detail") {
      const { jobId, applying } = parsedRoute;
      pageContent = (
        <JobDetailPage
          token={token}
          jobId={jobId}
          isApplying={!isRecruiter && applying}
          onApply={isRecruiter ? undefined : () => openApplication(jobId)}
          onBackToPosting={() => navigate(`/jobs/${jobId}`)}
          onViewApplications={() => navigate("/dashboard")}
          onNavigateJobs={() => navigate("/jobs")}
          isRecruiter={isRecruiter}
        />
      );
    } else if (parsedRoute?.kind === "jobs") {
      pageContent = (
        <JobSearchPage
          token={token}
          onViewJob={(jobId) => navigate(`/jobs/${jobId}`)}
          onApplyJob={isRecruiter ? undefined : openApplication}
          isRecruiter={isRecruiter}
        />
      );
    } else if (isRecruiter) {
      pageContent = <RecruiterDashboard token={token} notificationTarget={notificationTarget} />;
    } else if (parsedRoute?.kind === "saved") {
      pageContent = (
        <SavedJobsPage
          token={token}
          onNavigateJobs={() => navigate("/jobs")}
          onViewJob={(jobId) => navigate(`/jobs/${jobId}`)}
        />
      );
    } else if (parsedRoute?.kind === "analytics") {
      pageContent = <AnalyticsPage token={token} onBack={() => navigate("/dashboard")} />;
    } else if (parsedRoute?.kind === "interview-session") {
      pageContent = (
        <InterviewConversation
          key={parsedRoute.sessionId}
          token={token}
          sessionId={parsedRoute.sessionId}
          onBack={() => navigate("/interview")}
        />
      );
    } else if (parsedRoute?.kind === "interview-new") {
      pageContent = (
        <InterviewNewSession
          token={token}
          onBack={() => navigate("/interview")}
          onBrowseJobs={() => navigate("/jobs")}
          onCreated={(id: number) => navigate(`/interview/${id}`, { replace: true })}
        />
      );
    } else if (parsedRoute?.kind === "interview") {
      pageContent = (
        <InterviewPrepPage
          token={token}
          onNewSession={() => navigate("/interview/new")}
          onOpenSession={(id: number) => navigate(`/interview/${id}`)}
        />
      );
    } else {
      pageContent = (
        <LoggedInScreen
          token={token}
          onViewAnalytics={() => navigate("/analytics")}
          onViewJob={(jobId) => navigate(`/jobs/${jobId}`)}
          onBrowseJobs={() => navigate("/jobs")}
        />
      );
    }

    return (
      <div className="app-shell min-h-screen bg-background text-foreground">
        <Navbar
          token={token}
          currentPath={currentPath}
          onNavigate={navigate}
          onLogout={handleLogout}
          isLoggingOut={isLoggingOut}
          isRecruiter={isRecruiter}
          onNotificationClick={handleNotificationClick}
        />
        <ViewTransition default="none" update={shellNavigationClass}>
          <main
            id="main-content"
            ref={mainRef}
            tabIndex={-1}
            className="mx-auto max-w-6xl px-4 py-6 focus-visible:focus-ring sm:px-6 sm:py-8"
          >
            {pageContent}
          </main>
        </ViewTransition>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-4">
      <div className="w-full max-w-md rounded-xl border bg-card p-8 text-card-foreground shadow-md">
        <div className="mb-4 flex justify-end">
          <AppearanceControl showLabel />
        </div>
        {currentPath === "/signup" ? (
          <SignupForm
            onSignedUp={handleSignedUp}
            onSwitchToLogin={() => {
              setSignupSuccessMessage("");
              navigate("/login");
            }}
          />
        ) : (
          <LoginForm
            successMessage={signupSuccessMessage}
            onLoggedIn={handleLoggedIn}
            onSwitchToSignup={() => {
              setSignupSuccessMessage("");
              navigate("/signup");
            }}
          />
        )}
      </div>
    </div>
  );
}

export default App;
