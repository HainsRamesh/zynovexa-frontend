import { createContext, useContext, useState, useCallback, useEffect, ReactNode } from "react";
import { api } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import { useAuth } from "@/contexts/AuthContext";

interface ChatTarget {
  userId: string;
  userName: string | null;
  userAvatar?: string | null;
  prefilledMessage?: string;
  innovationId?: string;
  innovationTitle?: string;
}

interface ChatContextType {
  isDrawerOpen: boolean;
  activeChats: ChatTarget[];
  currentChatTarget: ChatTarget | null;
  openChat: (target: ChatTarget) => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
  switchToChat: (userId: string) => void;
  removeChat: (userId: string) => void;
  unreadCount: number;
  refreshUnreadCount: () => void;
}

const ChatContext = createContext<ChatContextType | undefined>(undefined);

export const ChatProvider = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [activeChats, setActiveChats] = useState<ChatTarget[]>([]);
  const [currentChatTarget, setCurrentChatTarget] = useState<ChatTarget | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);

  const refreshUnreadCount = useCallback(async () => {
    if (!user?.id) {
      setUnreadCount(0);
      return;
    }
    try {
      const { count } = await api.messaging.unreadCount();
      setUnreadCount(count);
    } catch {
      // silent
    }
  }, [user?.id]);

  useEffect(() => {
    refreshUnreadCount();
  }, [refreshUnreadCount]);

  // Realtime: any new message pushed to us (regardless of which conversation room we've joined)
  // refreshes the global unread count. The user's personal socket room ("user:<id>") receives
  // this because every message send also fires a notification to the recipient — see
  // server/src/routes/messaging.js.
  useEffect(() => {
    if (!user?.id) return;
    const socket = getSocket();

    const handleNotification = (n: { type: string }) => {
      if (n.type === "message") refreshUnreadCount();
    };
    socket.on("notification", handleNotification);

    return () => {
      socket.off("notification", handleNotification);
    };
  }, [user?.id, refreshUnreadCount]);

  const openChat = useCallback((target: ChatTarget) => {
    setActiveChats((prev) => {
      const existingIndex = prev.findIndex((c) => c.userId === target.userId);
      if (existingIndex >= 0) {
        const updated = [...prev];
        if (target.prefilledMessage) {
          updated[existingIndex] = { ...updated[existingIndex], ...target };
        }
        return updated;
      }
      return [...prev, target];
    });
    setCurrentChatTarget(target);
    setIsDrawerOpen(true);
  }, []);

  const closeDrawer = useCallback(() => {
    setIsDrawerOpen(false);
  }, []);

  const toggleDrawer = useCallback(() => {
    setIsDrawerOpen((prev) => !prev);
  }, []);

  const switchToChat = useCallback((userId: string) => {
    const chat = activeChats.find((c) => c.userId === userId);
    if (chat) {
      setCurrentChatTarget(chat);
    }
  }, [activeChats]);

  const removeChat = useCallback((userId: string) => {
    setActiveChats((prev) => prev.filter((c) => c.userId !== userId));
    if (currentChatTarget?.userId === userId) {
      setCurrentChatTarget(null);
    }
  }, [currentChatTarget]);

  return (
    <ChatContext.Provider
      value={{
        isDrawerOpen,
        activeChats,
        currentChatTarget,
        openChat,
        closeDrawer,
        toggleDrawer,
        switchToChat,
        removeChat,
        unreadCount,
        refreshUnreadCount,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
};

export const useChat = () => {
  const context = useContext(ChatContext);
  if (context === undefined) {
    return {
      isDrawerOpen: false,
      activeChats: [],
      currentChatTarget: null,
      openChat: () => {},
      closeDrawer: () => {},
      toggleDrawer: () => {},
      switchToChat: () => {},
      removeChat: () => {},
      unreadCount: 0,
      refreshUnreadCount: () => {},
    } as ChatContextType;
  }
  return context;
};
