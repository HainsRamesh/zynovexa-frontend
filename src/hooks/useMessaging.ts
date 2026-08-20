import { useState, useEffect, useCallback, useRef } from "react";
import { api } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";

interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  text: string;
  read_at: string | null;
  created_at: string;
}

interface Conversation {
  id: string;
  participant_one: string;
  participant_two: string;
  created_at: string;
  updated_at: string;
  other_user?: {
    id: string;
    full_name: string | null;
    avatar_url: string | null;
  };
  last_message?: Message;
  unread_count?: number;
}

export const useMessaging = (otherUserId?: string) => {
  const { user } = useAuth();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [currentConversation, setCurrentConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const joinedRoomRef = useRef<string | null>(null);

  const fetchConversations = useCallback(async () => {
    if (!user?.id) return;
    try {
      const data: any[] = await api.messaging.conversations.list();
      const enriched: Conversation[] = data.map((conv) => ({
        ...conv,
        other_user: {
          id: conv.participant_one === user.id ? conv.participant_two : conv.participant_one,
          full_name: conv.other_full_name ?? null,
          avatar_url: conv.other_avatar_url ?? null,
        },
        last_message: conv.last_message ? { text: conv.last_message, created_at: conv.last_message_at } as any : undefined,
      }));
      setConversations(enriched);
    } catch (error) {
      console.error("Error fetching conversations:", error);
    }
  }, [user?.id]);

  const getOrCreateConversation = useCallback(
    async (targetUserId: string): Promise<string | null> => {
      if (!user?.id) return null;
      try {
        const conv: any = await api.messaging.conversations.create(targetUserId);
        return conv.id;
      } catch (error) {
        console.error("Error getting/creating conversation:", error);
        toast({ title: "Error", description: "Failed to start conversation", variant: "destructive" });
        return null;
      }
    },
    [user?.id]
  );

  const fetchMessages = useCallback(
    async (conversationId: string) => {
      if (!user?.id) return;
      setIsLoading(true);
      try {
        const data: Message[] = await api.messaging.messages.list(conversationId);
        setMessages(data || []);
        await api.messaging.markRead(conversationId);
      } catch (error) {
        console.error("Error fetching messages:", error);
      } finally {
        setIsLoading(false);
      }
    },
    [user?.id]
  );

  const sendMessage = async (conversationId: string, text: string): Promise<boolean> => {
    if (!user?.id || !text.trim()) return false;
    setIsSending(true);
    try {
      const data: Message = await api.messaging.messages.send(conversationId, text.trim());
      setMessages((prev) => [...prev, data]);
      return true;
    } catch (error) {
      console.error("Error sending message:", error);
      toast({ title: "Error", description: "Failed to send message", variant: "destructive" });
      return false;
    } finally {
      setIsSending(false);
    }
  };

  const openConversationWithUser = async (targetUserId: string) => {
    const conversationId = await getOrCreateConversation(targetUserId);
    if (!conversationId) return null;

    try {
      const conv: any = await api.messaging.conversations.create(targetUserId); // idempotent — returns the same conversation
      const profile: any = await api.profiles.get(targetUserId).catch(() => null);

      const enrichedConv: Conversation = {
        ...conv,
        other_user: profile || { id: targetUserId, full_name: null, avatar_url: null },
      };

      setCurrentConversation(enrichedConv);
      await fetchMessages(conversationId);
      return conversationId;
    } catch (error) {
      console.error("Error opening conversation:", error);
      return null;
    }
  };

  // Realtime — join the conversation's room and listen for new messages (replaces supabase.channel())
  useEffect(() => {
    if (!currentConversation?.id) return;
    const socket = getSocket();
    joinedRoomRef.current = currentConversation.id;
    socket.emit("join_conversation", currentConversation.id);

    const handleNewMessage = (newMessage: Message) => {
      if (newMessage.conversation_id !== currentConversation.id) return;
      setMessages((prev) => {
        if (prev.some((m) => m.id === newMessage.id)) return prev;
        return [...prev, newMessage];
      });
      if (newMessage.sender_id !== user?.id) {
        api.messaging.markRead(currentConversation.id).catch(() => {});
      }
    };

    socket.on("new_message", handleNewMessage);

    return () => {
      socket.off("new_message", handleNewMessage);
      if (joinedRoomRef.current) socket.emit("leave_conversation", joinedRoomRef.current);
    };
  }, [currentConversation?.id, user?.id]);

  return {
    conversations,
    currentConversation,
    messages,
    isLoading,
    isSending,
    fetchConversations,
    fetchMessages,
    sendMessage,
    openConversationWithUser,
    setCurrentConversation,
  };
};
