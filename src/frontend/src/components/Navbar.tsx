import { Menu } from "@base-ui/react/menu";
import { ChevronDown, Menu as MenuIcon } from "lucide-react";
import type { MouseEvent } from "react";
import type { Notification } from "../api/types";
import AppearanceControl from "./AppearanceControl";
import NotificationBell from "./NotificationBell";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

const browse = { href: "/jobs", label: "Browse Jobs" };
const analytics = { href: "/analytics", label: "Analytics" };
const candidateMenuLinks = [
  { href: "/saved", label: "Saved Jobs" },
  { href: "/interview", label: "Interview Prep" },
];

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
  function current(href: string) {
    if (currentPath === href) return "page";
    if (currentPath.startsWith(`${href}/`)) return "location";
  }

  function follow(event: MouseEvent<HTMLAnchorElement>) {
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
    onNavigate(event.currentTarget.pathname);
  }

  const hasCurrentMenuLink = !isRecruiter && candidateMenuLinks.some(({ href }) => current(href));

  return (
    <header className="border-b bg-card">
      <a
        href={currentPath === "/jobs" ? "#job-results" : "#main-content"}
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-4 focus:py-2 focus:focus-ring"
      >
        {currentPath === "/jobs" ? "Skip to job results" : "Skip to main content"}
      </a>
      <nav
        aria-label="Primary"
        className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 px-4 pt-1 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:gap-x-6 sm:px-6 sm:py-1.5"
      >
        <a
          href="/dashboard"
          onClick={follow}
          aria-label="CareerConnect dashboard"
          aria-current={current("/dashboard")}
          className="relative inline-flex min-h-11 w-fit items-center rounded-sm text-lg font-bold tracking-tight whitespace-nowrap focus-visible:focus-ring after:absolute after:inset-x-0 after:bottom-1 after:h-0.5 after:rounded-full [&[aria-current]]:after:bg-primary"
        >
          <span>
            Career<span className="text-primary">Connect</span>
          </span>
        </a>
        <div className="col-span-2 row-start-2 -ml-2 flex min-w-0 items-center gap-1 sm:col-span-1 sm:row-start-auto sm:ml-0">
          {(isRecruiter ? [browse] : [browse, analytics]).map(({ href, label }) => (
            <a
              key={href}
              href={href}
              onClick={follow}
              aria-current={current(href)}
              className="relative inline-flex min-h-11 items-center rounded-md px-2 text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground focus-visible:focus-ring after:absolute after:inset-x-2 after:bottom-1 after:h-0.5 after:rounded-full [&[aria-current]]:text-primary [&[aria-current]]:after:bg-primary"
            >
              {label}
            </a>
          ))}
        </div>
        <div className="col-start-2 row-start-1 flex items-center gap-1 sm:col-start-3">
          <AppearanceControl />
          <NotificationBell token={token} onNotificationClick={onNotificationClick} />
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  className="relative h-11 gap-1 px-2 text-muted-foreground after:absolute after:inset-x-2 after:bottom-1 after:h-0.5 after:rounded-full data-[current]:text-primary data-[current]:after:bg-primary"
                  data-current={hasCurrentMenuLink || undefined}
                />
              }
            >
              <MenuIcon aria-hidden="true" className="sm:hidden" /> Menu
              <ChevronDown aria-hidden="true" className="hidden sm:block" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              {isRecruiter ? (
                <p className="px-2 py-1 text-xs text-muted-foreground">Recruiter account</p>
              ) : (
                candidateMenuLinks.map(({ href, label }) => (
                  <Menu.LinkItem
                    key={href}
                    href={href}
                    onClick={follow}
                    closeOnClick
                    aria-current={current(href)}
                    className="flex min-h-11 cursor-pointer items-center rounded-md px-2 text-sm outline-hidden data-highlighted:bg-accent data-highlighted:text-accent-foreground [&[aria-current]]:font-semibold [&[aria-current]]:text-primary"
                  >
                    {label}
                  </Menu.LinkItem>
                ))
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={onLogout}
                disabled={isLoggingOut}
                className="min-h-11 cursor-pointer"
              >
                {isLoggingOut ? "Logging out…" : "Log out"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </nav>
    </header>
  );
}
