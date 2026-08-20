import { useEffect, useState, useCallback, useImperativeHandle, forwardRef, memo, useRef } from "react";
import { format } from "date-fns";
import { MessageCircle, Loader2 } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import { cn } from "@/lib/utils";

interface ConversationItem {
  id: string;
  participant_one: string;
  participant_two: string;
  updated_at: string;
  other_user?: {
    id: string;
    full_name: string | null;
    avatar_url: string | null;
  };
  last_message?: {
    text: string;
    created_at: string;
    sender_id: string;
  };
  unread_count?: number;
}

interface ConversationListProps {
  onSelectConversation: (userId: string, userName: string | null, avatarUrl: string | null) => void;
  selectedUserId?: string | null;
  onTotalUnreadChange?: (count?: number) => void;
}

export interface ConversationListRef {
  refreshConversations: () => Promise<void>;
}

const ConversationListInner = forwardRef<ConversationListRef, ConversationListProps>(({
  onSelectConversation,
  selectedUserId,
  onTotalUnreadChange,
}, ref) => {
  const { user } = useAuth();
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const debounceRef = useRef<NodeJS.Timeout | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const fetchConversations = useCallback(async () => {
    if (!user?.id) return;

    try {
      const data: any[] = await api.messaging.conversations.list();

      const enriched: ConversationItem[] = data.map((conv) => ({
        ...conv,
        other_user: {
          id: conv.participant_one === user.id ? conv.participant_two : conv.participant_one,
          full_name: conv.other_full_name ?? null,
          avatar_url: conv.other_avatar_url ?? null,
        },
        last_message: conv.last_message
          ? { text: conv.last_message, created_at: conv.last_message_at, sender_id: conv.last_message_sender_id }
          : undefined,
        unread_count: conv.unread_count || 0,
      }));

      setConversations(enriched);

      const totalUnread = enriched.reduce((sum, c) => sum + (c.unread_count || 0), 0);
      onTotalUnreadChange?.(totalUnread);
    } catch (error) {
      console.error("Error fetching conversations:", error);
    } finally {
      setIsLoading(false);
    }
  }, [user?.id, onTotalUnreadChange]);

  // Local optimistic update for the sidebar when the current user sends a message
  const updateConversationLocally = useCallback((conversationId: string, text: string, senderId: string, createdAt: string) => {
    setConversations(prev => {
      const idx = prev.findIndex(c => c.id === conversationId);
      if (idx < 0) return prev;

      const updated = [...prev];
      const conv = { ...updated[idx] };
      conv.last_message = { text, created_at: createdAt, sender_id: senderId };
      conv.updated_at = createdAt;
      // Move to top
      updated.splice(idx, 1);
      return [conv, ...updated];
    });
  }, []);

  useImperativeHandle(ref, () => ({
    refreshConversations: fetchConversations,
  }), [fetchConversations]);

  useEffect(() => {
    if (user?.id) {
      fetchConversations();
    }
  }, [user?.id, fetchConversations]);

  // Realtime: listen for message notifications across ALL conversations (not just an open one).
  // Every new message triggers a "message" notification to the recipient (see server/src/routes/messaging.js),
  // which is pushed to the user's personal socket room — that's what drives this list's live updates
  // for incoming messages. The sender's own view doesn't get a notification for their own message
  // (only the recipient does), so ChatThread.tsx calls refreshConversations() directly after a
  // successful send instead of relying on this listener for that case.
  useEffect(() => {
    if (!user?.id) return;
    const socket = getSocket();

    const handleNotification = (n: { type: string; related_id?: string; message?: string; actor_id?: string; created_at?: string }) => {
      if (n.type !== "message" || !n.related_id) return;

      // Update locally + debounced refetch (for accurate unread counts / ordering)
      updateConversationLocally(n.related_id, n.message || "", n.actor_id || "", n.created_at || new Date().toISOString());

      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        fetchConversations();
      }, 1500);
    };

    socket.on("notification", handleNotification);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      socket.off("notification", handleNotification);
    };
  }, [user?.id, fetchConversations, updateConversationLocally]);

  const getInitials = (name: string | null) => {
    if (!name) return "U";
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  const formatTime = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays === 0) {
      return format(date, "h:mm a");
    } else if (diffDays === 1) {
      return "Yesterday";
    } else if (diffDays < 7) {
      return format(date, "EEE");
    }
    return format(date, "MMM d");
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full py-8">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (conversations.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full py-8 px-4 text-center">
        <MessageCircle className="h-12 w-12 text-muted-foreground mb-3" />
        <p className="text-sm text-muted-foreground">No conversations yet</p>
        <p className="text-xs text-muted-foreground mt-1">
          Start messaging innovators to see your chats here
        </p>
      </div>
    );
  }

  return (
    <ScrollArea className="h-full" ref={scrollRef}>
      <div className="divide-y divide-border">
        {conversations.map((conv) => {
          const isSelected = selectedUserId === conv.other_user?.id;
          const hasUnread = (conv.unread_count || 0) > 0;

          return (
            <button
              key={conv.id}
              onClick={() =>
                onSelectConversation(
                  conv.other_user?.id || "",
                  conv.other_user?.full_name || null,
                  conv.other_user?.avatar_url || null
                )
              }
              className={cn(
                "w-full flex items-start gap-3 p-3 hover:bg-muted/50 transition-colors text-left",
                isSelected && "bg-muted",
                hasUnread && "bg-primary/5"
              )}
            >
              <Avatar className="h-10 w-10 flex-shrink-0">
                <AvatarImage src={conv.other_user?.avatar_url || undefined} />
                <AvatarFallback className="bg-muted text-muted-foreground text-sm">
                  {getInitials(conv.other_user?.full_name)}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      "text-sm truncate",
                      hasUnread ? "font-semibold text-foreground" : "font-medium text-foreground"
                    )}
                  >
                    {conv.other_user?.full_name || "User"}
                  </span>
                  {conv.last_message && (
                    <span className="text-xs text-muted-foreground flex-shrink-0">
                      {formatTime(conv.last_message.created_at)}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <p
                    className={cn(
                      "text-xs truncate flex-1",
                      hasUnread ? "text-foreground font-medium" : "text-muted-foreground"
                    )}
                  >
                    {conv.last_message
                      ? conv.last_message.sender_id === user?.id
                        ? `You: ${conv.last_message.text}`
                        : conv.last_message.text
                      : "No messages yet"}
                  </p>
                  {hasUnread && (
                    <Badge className="h-5 min-w-[20px] flex items-center justify-center p-0 text-xs bg-primary text-primary-foreground">
                      {conv.unread_count}
                    </Badge>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </ScrollArea>
  );
});

ConversationListInner.displayName = "ConversationList";

// Memoize to prevent re-renders from parent state changes
export const ConversationList = memo(ConversationListInner);
