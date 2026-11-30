import type { MouseEvent, ReactNode } from "react";
import type { Notification } from "../api/types";
import NotificationBell from "./NotificationBell";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";

const primaryLinks = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/jobs", label: "Browse Jobs" },
  { href: "/saved", label: "Saved Jobs", candidateOnly: true },
  { href: "/interview", label: "Interview Prep", candidateOnly: true },
  { href: "/analytics", label: "Analytics", candidateOnly: true },
];

function NavLink({
  href,
  onNavigate,
  current,
  className,
  children,
}: {
  href: string;
  onNavigate: (href: string) => void;
  current?: "page" | "location";
  className: string;
  children: ReactNode;
}) {
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    onNavigate(href);
  }

  return (
    <a href={href} onClick={handleClick} aria-current={current} className={className}>
      {children}
    </a>
  );
}

interface NavbarProps {
  token: string;
  currentPath: string;
  onNavigate: (href: string) => void;
  onLogout: () => void | Promise<void>;
  isLoggingOut: boolean;
  isRecruiter: boolean;
  onNotificationClick: (notification: Notification) => void | Promise<void>;
}

export default function Navbar({
  token,
  currentPath,
  onNavigate,
  onLogout,
  isLoggingOut,
  isRecruiter,
  onNotificationClick,
}: NavbarProps) {
  return (
    <header className="border-b bg-card">
      <a
        href={currentPath === "/jobs" ? "#job-results" : "#main-content"}
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-4 focus:py-2 focus:focus-ring"
      >
        {currentPath === "/jobs" ? "Skip to job results" : "Skip to main content"}
      </a>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 sm:px-6 lg:flex-nowrap">
        <div className="flex items-center gap-2">
          <NavLink
            href="/dashboard"
            onNavigate={onNavigate}
            className="rounded-sm py-1 text-xl font-bold tracking-tight focus-visible:focus-ring"
          >
            Career<span className="text-primary">Connect</span>
          </NavLink>
          {isRecruiter && (
            <Badge variant="secondary" className="hidden min-[370px]:inline-flex">
              Recruiter
            </Badge>
          )}
        </div>
        <nav
          aria-label="Primary"
          className="order-last flex w-full flex-wrap items-center gap-x-1 lg:order-none lg:w-auto"
        >
          {primaryLinks.map(({ href, label, candidateOnly }) => {
            if (isRecruiter && candidateOnly) return null;
            const current =
              currentPath === href
                ? "page"
                : currentPath.startsWith(`${href}/`)
                  ? "location"
                  : undefined;
            return (
              <NavLink
                key={href}
                href={href}
                onNavigate={onNavigate}
                current={current}
                className="inline-flex min-h-10 items-center rounded-md px-2 text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:focus-ring [&[aria-current]]:bg-accent [&[aria-current]]:text-accent-foreground"
              >
                {label}
              </NavLink>
            );
          })}
        </nav>
        <div className="flex shrink-0 items-center gap-2">
          <NotificationBell token={token} onNotificationClick={onNotificationClick} />
          <Button variant="outline" size="sm" onClick={onLogout} disabled={isLoggingOut}>
            {isLoggingOut ? "Logging out…" : "Log out"}
          </Button>
        </div>
      </div>
    </header>
  );
}
