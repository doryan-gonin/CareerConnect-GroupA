import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import NotificationBell from "./NotificationBell";
import * as notificationsApi from "../api/notifications";
import type { Notification } from "../api/types";

vi.mock("../api/notifications", () => ({
  deleteNotification: vi.fn(),
  getNotifications: vi.fn(),
  markAllNotificationsAsRead: vi.fn(),
  markNotificationAsRead: vi.fn(),
}));

const unread: Notification = {
  id: 1,
  user_id: 3,
  title: "Application update",
  message: "Your application moved to Interview.",
  notification_type: "status_update",
  is_read: false,
  created_at: "2026-11-15T12:00:00Z",
  reference_id: 8,
  reference_type: "application",
};

const read: Notification = { ...unread, id: 2, title: "Older update", is_read: true };

describe("NotificationBell", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // A menu refresh should see the latest state after a successful mutation.
    let notifications = [unread, read];
    vi.mocked(notificationsApi.getNotifications).mockImplementation(async () => ({
      notifications,
      unread_count: notifications.filter((notification) => !notification.is_read).length,
      total_count: notifications.length,
    }));
    vi.mocked(notificationsApi.markNotificationAsRead).mockImplementation(async (_, id) => {
      const updated = { ...unread, id, is_read: true };
      notifications = notifications.map((notification) =>
        notification.id === id ? updated : notification,
      );
      return updated;
    });
    vi.mocked(notificationsApi.markAllNotificationsAsRead).mockImplementation(async () => {
      notifications = notifications.map((notification) => ({ ...notification, is_read: true }));
      return { message: "Marked 1 notification(s) as read." };
    });
    vi.mocked(notificationsApi.deleteNotification).mockImplementation(async (_, id) => {
      notifications = notifications.filter((notification) => notification.id !== id);
      return { message: "Notification deleted." };
    });
  });

  it("loads unread count and opens the notification list", async () => {
    const user = userEvent.setup();
    render(<NotificationBell token="token" />);

    expect(
      await screen.findByRole("button", { name: "Notifications (1 unread)" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Notifications (1 unread)" }));
    expect(screen.getByText("Application update")).toBeInTheDocument();
    expect(screen.getByText("Older update")).toBeInTheDocument();
  });

  it("marks a notification read and invokes the navigation callback", async () => {
    const user = userEvent.setup();
    const onNotificationClick = vi.fn();
    render(<NotificationBell token="token" onNotificationClick={onNotificationClick} />);
    await user.click(await screen.findByRole("button", { name: "Notifications (1 unread)" }));
    await user.click(screen.getByRole("button", { name: /Application update/ }));

    await waitFor(() =>
      expect(notificationsApi.markNotificationAsRead).toHaveBeenCalledWith("token", 1),
    );
    await waitFor(() =>
      expect(onNotificationClick).toHaveBeenCalledWith(expect.objectContaining({ id: 1 })),
    );
  });

  it("refreshes the unread count while the menu is closed and stops on unmount", async () => {
    vi.useFakeTimers();
    try {
      const { unmount } = render(<NotificationBell token="token" />);
      await act(async () => {});
      vi.mocked(notificationsApi.getNotifications).mockResolvedValue({
        notifications: [unread, { ...read, is_read: false }],
        unread_count: 2,
        total_count: 2,
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(screen.getByRole("button", { name: "Notifications (2 unread)" })).toBeInTheDocument();
      const requestCount = vi.mocked(notificationsApi.getNotifications).mock.calls.length;
      unmount();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(notificationsApi.getNotifications).toHaveBeenCalledTimes(requestCount);
    } finally {
      vi.useRealTimers();
    }
  });

  it("marks a single notification read without navigating", async () => {
    const user = userEvent.setup();
    const onNotificationClick = vi.fn();
    render(<NotificationBell token="token" onNotificationClick={onNotificationClick} />);
    await user.click(await screen.findByRole("button", { name: "Notifications (1 unread)" }));
    await user.click(screen.getByRole("button", { name: "Mark as read" }));
    expect(await screen.findByRole("button", { name: "Notifications" })).toBeInTheDocument();
    expect(screen.getByText("Application update")).toBeInTheDocument();
    expect(onNotificationClick).not.toHaveBeenCalled();
  });

  it("supports mark-all-read and dismiss actions", async () => {
    const user = userEvent.setup();
    render(<NotificationBell token="token" />);
    await user.click(await screen.findByRole("button", { name: "Notifications (1 unread)" }));
    await user.click(screen.getByRole("button", { name: "Mark all read" }));
    await waitFor(() =>
      expect(notificationsApi.markAllNotificationsAsRead).toHaveBeenCalledWith("token"),
    );
    expect(await screen.findByRole("button", { name: "Notifications" })).toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: "Dismiss" })[0]);
    await waitFor(() =>
      expect(notificationsApi.deleteNotification).toHaveBeenCalledWith("token", 1),
    );
    await waitFor(() => expect(screen.queryByText("Application update")).not.toBeInTheDocument());
  });
});
