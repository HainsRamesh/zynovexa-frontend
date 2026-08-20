import { useState, useEffect, useCallback } from 'react';
import { api } from '@/lib/api';
import { getSocket } from '@/lib/socket';
import { useAuth } from '@/contexts/AuthContext';

export interface Notification {
  id: string;
  user_id: string;
  type: string;
  title: string;
  message: string;
  data: Record<string, unknown>;
  is_read: boolean;
  priority: number;
  group_key: string | null;
  related_id: string | null;
  related_type: string | null;
  actor_id: string | null;
  actor_name: string | null;
  actor_avatar_url: string | null;
  created_at: string;
  read_at: string | null;
}

export interface GroupedNotification extends Notification {
  count?: number;
  latestActors?: { name: string; avatar: string | null }[];
}

export const NOTIFICATION_TYPES = {
  solution_submitted: { icon: '🧠', category: 'solutions', label: 'New Solution' },
  solution_approved: { icon: '✅', category: 'approvals', label: 'Approved' },
  solution_rejected: { icon: '❌', category: 'approvals', label: 'Rejected' },
  like: { icon: '👍', category: 'likes', label: 'Like' },
  interest: { icon: '✨', category: 'likes', label: 'Interest' },
  bookmark: { icon: '📌', category: 'bookmarks', label: 'Bookmarked' },
  investor_interest: { icon: '💰', category: 'investments', label: 'Investment' },
  comment: { icon: '💬', category: 'comments', label: 'Comment' },
  mention: { icon: '🏷️', category: 'mentions', label: 'Mention' },
  status_update: { icon: '🔔', category: 'updates', label: 'Update' },
  video_available: { icon: '🎥', category: 'videos', label: 'Video' },
  announcement: { icon: '📢', category: 'announcements', label: 'Announcement' },
  message: { icon: '✉️', category: 'messages', label: 'Message' },
} as const;

export type NotificationType = keyof typeof NOTIFICATION_TYPES;

export const getNotificationMeta = (type: string) => {
  return NOTIFICATION_TYPES[type as NotificationType] || { icon: '🔔', category: 'other', label: 'Notification' };
};

export const formatRelativeTime = (dateString: string): string => {
  const date = new Date(dateString);
  const now = new Date();
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

  if (diffInSeconds < 10) return 'Just now';
  if (diffInSeconds < 60) return `${diffInSeconds}s ago`;

  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) return `${diffInMinutes}m ago`;

  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) return `${diffInHours}h ago`;

  const diffInDays = Math.floor(diffInHours / 24);
  if (diffInDays < 7) return `${diffInDays}d ago`;

  const diffInWeeks = Math.floor(diffInDays / 7);
  if (diffInWeeks < 4) return `${diffInWeeks}w ago`;

  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

export const useNotifications = () => {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [hasNewNotification, setHasNewNotification] = useState(false);

  const fetchNotifications = useCallback(async () => {
    if (!user) {
      setNotifications([]);
      setUnreadCount(0);
      setIsLoading(false);
      return;
    }
    try {
      const data: Notification[] = await api.notifications.list({ limit: 100 });
      setNotifications(data);
      setUnreadCount(data.filter((n) => !n.is_read).length);
    } catch (error) {
      console.error('Error fetching notifications:', error);
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  const markAsRead = useCallback(async (notificationId: string) => {
    if (!user) return;
    setNotifications((prev) =>
      prev.map((n) => (n.id === notificationId ? { ...n, is_read: true, read_at: new Date().toISOString() } : n))
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));
    try {
      await api.notifications.markRead(notificationId);
    } catch (error) {
      console.error('Error marking notification as read:', error);
      fetchNotifications();
    }
  }, [user, fetchNotifications]);

  const markAllAsRead = useCallback(async () => {
    if (!user || unreadCount === 0) return;
    const prevNotifications = [...notifications];
    const prevUnreadCount = unreadCount;

    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true, read_at: new Date().toISOString() })));
    setUnreadCount(0);

    try {
      await api.notifications.markAllRead();
    } catch (error) {
      console.error('Error marking all notifications as read:', error);
      setNotifications(prevNotifications);
      setUnreadCount(prevUnreadCount);
    }
  }, [user, notifications, unreadCount]);

  const deleteNotification = useCallback(async (notificationId: string) => {
    if (!user) return;
    const targetNotif = notifications.find((n) => n.id === notificationId);

    setNotifications((prev) => prev.filter((n) => n.id !== notificationId));
    if (targetNotif && !targetNotif.is_read) {
      setUnreadCount((c) => Math.max(0, c - 1));
    }

    try {
      await api.notifications.remove(notificationId);
    } catch (error) {
      console.error('Error deleting notification:', error);
      fetchNotifications();
    }
  }, [user, notifications, fetchNotifications]);

  const groupedNotifications = useCallback((): GroupedNotification[] => {
    const groups = new Map<string, GroupedNotification>();
    const ungrouped: GroupedNotification[] = [];

    const sorted = [...notifications].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );

    sorted.forEach((notif) => {
      if (notif.group_key && !notif.is_read) {
        const existing = groups.get(notif.group_key);
        if (existing) {
          existing.count = (existing.count || 1) + 1;
          if (notif.actor_name) {
            existing.latestActors = existing.latestActors || [];
            if (!existing.latestActors.find((a) => a.name === notif.actor_name) && existing.latestActors.length < 3) {
              existing.latestActors.push({ name: notif.actor_name, avatar: notif.actor_avatar_url });
            }
          }
          if (new Date(notif.created_at) > new Date(existing.created_at)) {
            existing.created_at = notif.created_at;
          }
        } else {
          groups.set(notif.group_key, {
            ...notif,
            count: 1,
            latestActors: notif.actor_name ? [{ name: notif.actor_name, avatar: notif.actor_avatar_url }] : [],
          });
        }
      } else {
        ungrouped.push({ ...notif, count: 1 });
      }
    });

    const combined = [...groups.values(), ...ungrouped];
    return combined.sort((a, b) => {
      if (a.is_read !== b.is_read) return a.is_read ? 1 : -1;
      if (a.priority !== b.priority) return b.priority - a.priority;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [notifications]);

  const filterByCategory = useCallback((category: string | null): GroupedNotification[] => {
    const grouped = groupedNotifications();
    if (!category || category === 'all') return grouped;
    return grouped.filter((n) => getNotificationMeta(n.type).category === category);
  }, [groupedNotifications]);

  // Realtime — listen for live notification pushes (replaces supabase.channel() postgres_changes)
  useEffect(() => {
    if (!user) return;
    fetchNotifications();

    const socket = getSocket();
    const handleNew = (newNotification: Notification) => {
      setNotifications((prev) => [newNotification, ...prev]);
      setUnreadCount((prev) => prev + 1);
      setHasNewNotification(true);
      setTimeout(() => setHasNewNotification(false), 1500);
    };
    socket.on('notification', handleNew);

    return () => {
      socket.off('notification', handleNew);
    };
  }, [user, fetchNotifications]);

  return {
    notifications,
    groupedNotifications: groupedNotifications(),
    filterByCategory,
    unreadCount,
    isLoading,
    hasNewNotification,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    refetch: fetchNotifications,
  };
};
