import { useState, useEffect, useRef, useCallback, DragEvent } from "react";
import { format } from "date-fns";
import { Send, Loader2, ArrowLeft, MoreVertical, Flag, UserX, ShieldOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import { useProfileActions } from "@/hooks/useProfileActions";
import { ReportUserModal } from "@/components/profile/ReportUserModal";
import { BlockConfirmModal } from "@/components/profile/BlockConfirmModal";
import { EmojiPickerPopover } from "./EmojiPickerPopover";
import { AttachmentPicker, PendingAttachment } from "./AttachmentPicker";
import { AttachmentPreview } from "./AttachmentPreview";
import { MessageAttachmentsList, MessageAttachmentData } from "./MessageAttachment";
import { MessageActions } from "./MessageActions";
import { MessageEditForm } from "./MessageEditForm";
import { ReplyPreview, ReplyingTo } from "./ReplyPreview";
import { QuotedMessage } from "./QuotedMessage";
import { TypingIndicator } from "./TypingIndicator";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  text: string;
  type: string;
  message_type?: "text" | "file" | "image" | "mixed";
  file_url?: string | null;
  file_name?: string | null;
  file_mime?: string | null;
  file_size?: number | null;
  read_at: string | null;
  created_at: string;
  edited_at?: string | null;
  is_deleted?: boolean;
  attachments?: MessageAttachmentData[];
  reply_to_message_id?: string | null;
  reply_to_sender_id?: string | null;
  reply_to_snippet?: string | null;
}

interface ChatThreadProps {
  targetUserId: string;
  targetUserName: string | null;
  targetUserAvatar?: string | null;
  prefilledMessage?: string;
  onBack?: () => void;
  showBackButton?: boolean;
  onMessagesRead?: () => void;
  onMessageSent?: () => void;
}

// 15 minute edit window
const EDIT_WINDOW_MS = 15 * 60 * 1000;

export const ChatThread = ({
  targetUserId,
  targetUserName,
  targetUserAvatar,
  prefilledMessage,
  onBack,
  showBackButton = false,
  onMessagesRead,
  onMessageSent,
}: ChatThreadProps) => {
  const { user } = useAuth();
  const { isBlocked, blockUser, unblockUser, reportUser } = useProfileActions(targetUserId);
  const [isBlockedByOther, setIsBlockedByOther] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [showBlockModal, setShowBlockModal] = useState(false);
  const [messageText, setMessageText] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isInitializing, setIsInitializing] = useState(false);
  const [hasSetPrefilled, setHasSetPrefilled] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<ReplyingTo | null>(null);
  const [otherUserProfile, setOtherUserProfile] = useState<{
    full_name: string | null;
    avatar_url: string | null;
  } | null>(null);
  const [isOtherUserTyping, setIsOtherUserTyping] = useState(false);
  const [deletedMessageIds, setDeletedMessageIds] = useState<Set<string>>(new Set());
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messageRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const deletedMessageIdsRef = useRef<Set<string>>(new Set());

  // Keep ref in sync for real-time handlers
  useEffect(() => {
    deletedMessageIdsRef.current = deletedMessageIds;
  }, [deletedMessageIds]);

  // Attachments are always embedded directly on the message object by the backend
  // (see GET .../messages and the new_message socket payload) — no separate fetch needed.

  // Mark messages as read using the secure RPC function
  const markMessagesAsRead = useCallback(async (convId: string) => {
    if (!user?.id || !convId) return;

    try {
      const { marked_read: updatedCount } = await api.messaging.markRead(convId);

      if (updatedCount && updatedCount > 0) {
        // Update local state
        setMessages(prev => prev.map(msg => ({
          ...msg,
          read_at: msg.sender_id !== user.id && !msg.read_at 
            ? new Date().toISOString() 
            : msg.read_at
        })));
        
        // Notify parent to update unread counts
        onMessagesRead?.();
      }
    } catch (error) {
      console.error("Error marking messages as read:", error);
    }
  }, [user?.id, onMessagesRead]);

  // Fetch messages (attachments are already embedded per-message by the backend)
  const fetchMessages = useCallback(async (convId: string) => {
    if (!user?.id) return;

    setIsLoading(true);
    try {
      const messagesData: any[] = await api.messaging.messages.list(convId, { limit: 200 });

      const filteredMessages = (messagesData || [])
        .filter((msg) => !deletedMessageIds.has(msg.id));

      const messagesWithAttachments = filteredMessages.map(msg => ({
        ...msg,
        attachments: msg.attachments || [],
        message_type: (msg as any).type || "text",
      }));

      setMessages(messagesWithAttachments);
      
      // Mark messages as read after loading
      await markMessagesAsRead(convId);
    } catch (error) {
      console.error("Error fetching messages:", error);
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to load messages",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  }, [user?.id, markMessagesAsRead, deletedMessageIds]);

  // Edit message
  const handleEditMessage = async (messageId: string, newText: string) => {
    if (!user?.id) return;

    try {
      await api.messaging.messages.update(messageId, newText);

      setMessages(prev => prev.map(msg => 
        msg.id === messageId 
          ? { ...msg, text: newText, edited_at: new Date().toISOString() }
          : msg
      ));
      setEditingMessageId(null);
      
      toast({ description: "Message edited" });
    } catch (error) {
      console.error("Error editing message:", error);
      toast({
        title: "Error",
        description: "Failed to edit message",
        variant: "destructive",
      });
    }
  };

  // Delete message for me
  const handleDeleteForMe = async (messageId: string) => {
    if (!user?.id) return;

    try {
      await api.messaging.messages.remove(messageId);

      // Track deletion locally so realtime + refetch keep it hidden
      setDeletedMessageIds((prev) => {
        const next = new Set(prev);
        next.add(messageId);
        return next;
      });

      // Remove from local state immediately
      setMessages((prev) => prev.filter((msg) => msg.id !== messageId));
      
      toast({ description: "Message deleted for you" });
    } catch (error) {
      console.error("Error deleting message for me:", error);
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to delete message",
        variant: "destructive",
      });
    }
  };

  // Delete message for everyone
  const handleDeleteForEveryone = async (messageId: string) => {
    if (!user?.id) return;

    try {
      await api.messaging.messages.removeForEveryone(messageId);

      // Update local state to show "deleted" message
      setMessages(prev => prev.map(msg => 
        msg.id === messageId 
          ? { ...msg, is_deleted: true, text: "" }
          : msg
      ));
      
      toast({ description: "Message deleted for everyone" });
    } catch (error) {
      console.error("Error deleting message for everyone:", error);
      toast({
        title: "Error",
        description: "Failed to delete message",
        variant: "destructive",
      });
    }
  };

  // Check if message can be edited (within 15 min window)
  const canEditMessage = (createdAt: string) => {
    const messageTime = new Date(createdAt).getTime();
    const now = Date.now();
    return now - messageTime < EDIT_WINDOW_MS;
  };

  // Upload attachment via the backend's storage endpoint (S3 or local disk, both public URLs)
  const uploadAttachment = async (file: File): Promise<{ url: string; thumbnailUrl?: string } | null> => {
    if (!user?.id || !conversationId) return null;

    const { url } = await api.uploads.upload(file, "chat-attachments");
    return { url };
  };

  // Send message with attachments
  const sendMessageWithAttachments = async () => {
    if (!conversationId || (!messageText.trim() && pendingAttachments.length === 0)) return;
    if (!user?.id) return;

    const currentReply = replyingTo; // Capture before clearing
    const currentText = messageText.trim();
    const currentAttachments = [...pendingAttachments];
    
    // Optimistic update - clear inputs immediately for instant UX
    setMessageText("");
    setPendingAttachments([]);
    setReplyingTo(null);

    // Create optimistic message for instant UI
    const optimisticId = `optimistic-${Date.now()}`;
    const optimisticMessage: Message = {
      id: optimisticId,
      conversation_id: conversationId,
      sender_id: user.id,
      text: currentText || "",
      type: currentAttachments.length > 0 ? "mixed" : "text",
      read_at: null,
      created_at: new Date().toISOString(),
      attachments: [],
      reply_to_message_id: currentReply?.messageId || null,
      reply_to_sender_id: currentReply?.senderId || null,
      reply_to_snippet: currentReply?.snippet?.slice(0, 100) || null,
    };

    // Show message instantly
    setMessages(prev => [...prev, optimisticMessage]);

    try {
      // Upload all attachments first
      const uploadedAttachments: Array<{
        file: File;
        url: string;
        thumbnailUrl?: string;
      }> = [];

      for (const attachment of currentAttachments) {
        try {
          const result = await uploadAttachment(attachment.file);
          if (result) {
            uploadedAttachments.push({ file: attachment.file, ...result });
          }
        } catch (error) {
          console.error("Upload failed:", error);
          throw error;
        }
      }

      const optimisticAttachments = uploadedAttachments.map((att, index) => ({
        id: `${optimisticId}-att-${index}`,
        url: att.url,
        file_name: att.file.name,
        mime_type: att.file.type,
        size: att.file.size,
        thumbnail_url: att.thumbnailUrl || null,
        message_id: optimisticId,
      }));

      if (optimisticAttachments.length > 0) {
        setMessages(prev => prev.map(msg =>
          msg.id === optimisticId ? { ...msg, attachments: optimisticAttachments } : msg
        ));
      }

      // Determine message type
      let messageType = "text";
      if (uploadedAttachments.length > 0 && currentText) {
        messageType = "mixed";
      } else if (uploadedAttachments.length > 0) {
        const hasImages = uploadedAttachments.some(a => a.file.type.startsWith("image/"));
        const hasFiles = uploadedAttachments.some(a => !a.file.type.startsWith("image/"));
        if (hasImages && !hasFiles) {
          messageType = "image";
        } else {
          messageType = "file";
        }
      }

      const attachmentPayload = uploadedAttachments.map(att => ({
        url: att.url,
        file_name: att.file.name,
        mime_type: att.file.type,
        size: att.file.size,
        thumbnail_url: att.thumbnailUrl || null,
      }));

      // Single call: creates the message AND its attachments together (see server/src/routes/messaging.js)
      const newMessage: any = await api.messaging.messages.send(conversationId, currentText || "", {
        type: messageType,
        reply_to_message_id: currentReply?.messageId,
        attachments: attachmentPayload,
      });

      // Replace optimistic message with the real one (already includes saved attachments)
      setMessages(prev => prev.map(msg => 
        msg.id === optimisticId ? newMessage : msg
      ));
      onMessageSent?.();
    } catch (error) {
      console.error("Error sending message:", error);
      // Remove optimistic message on failure
      setMessages(prev => prev.filter(msg => msg.id !== optimisticId));
      toast({
        title: "Error",
        description: "Failed to send message",
        variant: "destructive",
      });
    }
  };

  // Handle file selection
  const handleFilesSelected = (files: File[]) => {
    const newAttachments: PendingAttachment[] = files.map(file => ({
      id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      file,
      type: file.type.startsWith("image/") ? "image" : "file",
      preview: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined,
    }));
    setPendingAttachments(prev => [...prev, ...newAttachments]);
  };

  // Handle attachment removal
  const handleRemoveAttachment = (id: string) => {
    setPendingAttachments(prev => {
      const attachment = prev.find(a => a.id === id);
      if (attachment?.preview) {
        URL.revokeObjectURL(attachment.preview);
      }
      return prev.filter(a => a.id !== id);
    });
  };

  const handleAttachmentDeleted = (messageId: string, attachmentId: string) => {
    setMessages(prev => prev
      .map(msg => msg.id === messageId
        ? { ...msg, attachments: (msg.attachments || []).filter(att => att.id !== attachmentId) }
        : msg
      )
      // If a message has no text and no attachments after deletion, drop it
      .filter(msg => (msg.attachments && msg.attachments.length > 0) || (msg.text?.trim().length ?? 0) > 0)
    );
  };

  // Handle emoji selection
  const handleEmojiSelect = (emoji: string) => {
    const textarea = textareaRef.current;
    if (textarea) {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const newText = messageText.slice(0, start) + emoji + messageText.slice(end);
      setMessageText(newText);
      // Set cursor position after emoji
      setTimeout(() => {
        textarea.selectionStart = textarea.selectionEnd = start + emoji.length;
        textarea.focus();
      }, 0);
    } else {
      setMessageText(prev => prev + emoji);
    }
  };

  // Drag and drop handlers
  const handleDragOver = (e: DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);

    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) {
      handleFilesSelected(files);
    }
  };

  // Check bidirectional block status
  useEffect(() => {
    const checkBidirectionalBlock = async () => {
      if (!user?.id || !targetUserId) return;
      try {
        const { they_blocked_me } = await api.blocks.status(targetUserId);
        setIsBlockedByOther(they_blocked_me);
      } catch {
        setIsBlockedByOther(false);
      }
    };
    checkBidirectionalBlock();
  }, [user?.id, targetUserId, isBlocked]);

  // Initialize conversation
  useEffect(() => {
    if (user?.id && targetUserId) {
      initializeConversation();
      fetchOtherUserProfile();
    }
  }, [user?.id, targetUserId]);

  // Scroll to bottom when messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Set prefilled message (only once per conversation)
  useEffect(() => {
    if (prefilledMessage && !hasSetPrefilled && messages.length === 0 && !isLoading && conversationId) {
      setMessageText(prefilledMessage);
      setHasSetPrefilled(true);
    }
  }, [prefilledMessage, hasSetPrefilled, messages.length, isLoading, conversationId]);

  // Reset state when target user changes
  useEffect(() => {
    setHasSetPrefilled(false);
    setMessageText("");
    setMessages([]);
    setConversationId(null);
    setPendingAttachments([]);
    setEditingMessageId(null);
    setReplyingTo(null);
    setIsOtherUserTyping(false);
  }, [targetUserId]);

  // Typing indicator via Socket.io (see server/src/sockets.js "typing" event)
  useEffect(() => {
    if (!conversationId || !user?.id) return;
    const socket = getSocket();

    const handleTyping = ({ userId, isTyping }: { userId: string; isTyping: boolean }) => {
      if (userId === targetUserId) setIsOtherUserTyping(isTyping);
    };
    socket.on("typing", handleTyping);

    return () => {
      socket.off("typing", handleTyping);
    };
  }, [conversationId, user?.id, targetUserId]);

  // Broadcast typing status
  const broadcastTyping = useCallback((isTyping: boolean) => {
    if (!conversationId || !user?.id) return;
    getSocket().emit("typing", { conversationId, isTyping });
  }, [conversationId, user?.id]);

  // Handle text input change with typing indicator
  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newText = e.target.value;
    setMessageText(newText);

    // Broadcast typing started
    if (newText.length > 0) {
      broadcastTyping(true);

      // Clear previous timeout
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }

      // Stop typing after 2 seconds of no input
      typingTimeoutRef.current = setTimeout(() => {
        broadcastTyping(false);
      }, 2000);
    } else {
      broadcastTyping(false);
    }
  };

  // Clean up typing timeout on unmount
  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
    };
  }, []);

  // Subscribe to real-time messages via Socket.io (server always embeds attachments already)
  useEffect(() => {
    if (!conversationId || !user?.id) return;
    const socket = getSocket();
    socket.emit("join_conversation", conversationId);

    const handleNewMessage = (newMessage: Message) => {
      if (newMessage.conversation_id !== conversationId) return;
      if (deletedMessageIdsRef.current.has(newMessage.id)) return;

      if (newMessage.sender_id === user.id) {
        // Our own message: the optimistic version is already replaced synchronously in
        // sendMessageWithAttachments, but guard against duplicates just in case.
        setMessages(prev => (prev.some(m => m.id === newMessage.id) ? prev : prev));
        return;
      }

      setMessages(prev => {
        if (prev.some(m => m.id === newMessage.id)) return prev;
        return [...prev, newMessage];
      });

      markMessagesAsRead(conversationId);
    };

    const handleMessageUpdated = (updatedMessage: Message) => {
      if (deletedMessageIdsRef.current.has(updatedMessage.id)) {
        setMessages(prev => prev.filter(m => m.id !== updatedMessage.id));
        return;
      }
      setMessages(prev => prev.map(msg =>
        msg.id === updatedMessage.id ? { ...msg, ...updatedMessage, attachments: msg.attachments } : msg
      ));
    };

    socket.on("new_message", handleNewMessage);
    socket.on("message_updated", handleMessageUpdated);

    return () => {
      socket.off("new_message", handleNewMessage);
      socket.off("message_updated", handleMessageUpdated);
      socket.emit("leave_conversation", conversationId);
    };
  }, [conversationId, user?.id, markMessagesAsRead]);

  const fetchOtherUserProfile = async () => {
    const data = await api.profiles.get(targetUserId).catch(() => null);
    setOtherUserProfile(data as any);
  };

  const initializeConversation = async () => {
    if (!user?.id) return;

    setIsInitializing(true);
    try {
      const conv: any = await api.messaging.conversations.create(targetUserId);
      const convId = conv.id;

      setConversationId(convId);
      await fetchMessages(convId);
    } catch (error) {
      console.error("Error initializing conversation:", error);
      toast({
        title: "Error",
        description: error instanceof Error ? error.message : "Failed to start conversation",
        variant: "destructive",
      });
    } finally {
      setIsInitializing(false);
    }
  };

  const handleSend = async () => {
    await sendMessageWithAttachments();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const getInitials = (name: string | null) => {
    if (!name) return "U";
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  const displayName = targetUserName || otherUserProfile?.full_name || "User";
  const displayAvatar = targetUserAvatar || otherUserProfile?.avatar_url;
  const canSend = messageText.trim() || pendingAttachments.length > 0;

  return (
    <div 
      className="flex flex-col h-full"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Header */}
      <div className="flex items-center gap-3 p-4 border-b border-border flex-shrink-0">
        {showBackButton && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onBack}
            className="h-8 w-8 -ml-1"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
        )}
        <Avatar className="h-9 w-9">
          <AvatarImage src={displayAvatar || undefined} />
          <AvatarFallback className="bg-muted text-sm">
            {getInitials(displayName)}
          </AvatarFallback>
        </Avatar>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold truncate">{displayName}</p>
        </div>

        {/* Safety menu */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8 flex-shrink-0">
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44 z-[200]">
            <DropdownMenuItem onClick={() => setShowReportModal(true)} className="gap-2">
              <Flag className="h-4 w-4" />
              Report User
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {isBlocked ? (
              <DropdownMenuItem onClick={() => unblockUser()} className="gap-2">
                <ShieldOff className="h-4 w-4" />
                Unblock User
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                onClick={() => setShowBlockModal(true)}
                className="gap-2 text-destructive focus:text-destructive"
              >
                <UserX className="h-4 w-4" />
                Block User
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Report User Modal */}
      <ReportUserModal
        open={showReportModal}
        onOpenChange={setShowReportModal}
        userName={displayName}
        onSubmit={async (reason, description) => {
          await reportUser(reason, description);
          setShowReportModal(false);
        }}
      />

      {/* Block User Confirm Modal */}
      <BlockConfirmModal
        open={showBlockModal}
        onOpenChange={setShowBlockModal}
        userName={displayName}
        onConfirm={async () => {
          await blockUser();
          setShowBlockModal(false);
          onBack?.();
        }}
      />

      {/* Drag overlay */}
      {isDragOver && (
        <div className="absolute inset-0 z-50 bg-primary/10 border-2 border-dashed border-primary flex items-center justify-center">
          <p className="text-primary font-medium">Drop files here</p>
        </div>
      )}

      {/* Messages Area */}
      <ScrollArea className="flex-1 p-4">
        {isInitializing || isLoading ? (
          <div className="flex items-center justify-center h-full py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : messages.length === 0 ? (
          <div className="flex items-center justify-center h-full py-8 text-muted-foreground">
            <p className="text-sm text-center">
              Start a conversation with {displayName}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {messages.map((message) => {
              const isOwn = message.sender_id === user?.id;
              const hasText = message.text && message.text.trim().length > 0;
              const hasAttachments = message.attachments && message.attachments.length > 0;
              const isDeleted = message.is_deleted;
              const isEditing = editingMessageId === message.id;
              const hasReply = !!message.reply_to_message_id;

              // Handler to scroll to the original message
              const scrollToOriginal = () => {
                if (!message.reply_to_message_id) return;
                const el = messageRefs.current[message.reply_to_message_id];
                if (el) {
                  el.scrollIntoView({ behavior: "smooth", block: "center" });
                  el.classList.add("ring-2", "ring-primary");
                  setTimeout(() => el.classList.remove("ring-2", "ring-primary"), 1500);
                }
              };

              // Get sender name for quoted message
              const getReplySenderName = () => {
                if (message.reply_to_sender_id === user?.id) return "You";
                if (message.reply_to_sender_id === targetUserId) return displayName;
                return "User";
              };

              // Handle reply action
              const handleReply = () => {
                const snippet = message.text?.slice(0, 100) || "";
                const hasAtt = (message.attachments?.length ?? 0) > 0;
                const attType = message.attachments?.[0]?.mime_type?.startsWith("image/") ? "image" : "file";
                
                setReplyingTo({
                  messageId: message.id,
                  senderId: message.sender_id,
                  senderName: isOwn ? "You" : displayName,
                  snippet: hasAtt && !snippet ? (attType === "image" ? "Photo" : "File") : snippet,
                  hasAttachment: hasAtt && !snippet,
                  attachmentType: attType as "image" | "file",
                });
                textareaRef.current?.focus();
              };

              // Render deleted message placeholder
              if (isDeleted) {
                return (
                  <div
                    key={message.id}
                    ref={(el) => { messageRefs.current[message.id] = el; }}
                    className={`flex ${isOwn ? "justify-end" : "justify-start"}`}
                  >
                      <div className={cn("max-w-[80%] flex flex-col", isOwn ? "items-end" : "items-start")}>
                      <div
                        className={cn(
                          "rounded-xl px-3 py-2 italic opacity-60 shadow-md",
                          isOwn
                            ? "bg-primary text-primary-foreground rounded-tr-sm"
                            : "bg-muted text-foreground rounded-tl-sm"
                        )}
                      >
                        <p className="text-sm">This message was deleted</p>
                      </div>
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        {format(new Date(message.created_at), "h:mm a")}
                      </p>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={message.id}
                  ref={(el) => { messageRefs.current[message.id] = el; }}
                  className={`flex ${isOwn ? "justify-end" : "justify-start"} group transition-all`}
                >
                  <div className={cn(
                    "max-w-[80%] flex gap-1",
                    isOwn ? "flex-row-reverse" : "flex-row"
                  )}>
                    {/* Message Actions */}
                    {!isDeleted && !isEditing && (
                      <MessageActions
                        messageId={message.id}
                        messageText={message.text}
                        isOwnMessage={isOwn}
                        canEdit={canEditMessage(message.created_at)}
                        onEdit={() => setEditingMessageId(message.id)}
                        onReply={handleReply}
                        onDeleteForMe={() => handleDeleteForMe(message.id)}
                        onDeleteForEveryone={() => handleDeleteForEveryone(message.id)}
                      />
                    )}
                    <div className={cn("flex flex-col", isOwn ? "items-end" : "items-start")}>
                      {/* Attachments */}
                      {hasAttachments && (
                        <MessageAttachmentsList
                          attachments={message.attachments!}
                          isOwn={isOwn}
                          onAttachmentDeleted={handleAttachmentDeleted}
                        />
                      )}
                      
                      {/* Message bubble with inline reply */}
                      {isEditing ? (
                        <MessageEditForm
                          initialText={message.text}
                          onSave={(newText) => handleEditMessage(message.id, newText)}
                          onCancel={() => setEditingMessageId(null)}
                          isOwn={isOwn}
                        />
                      ) : (hasText || hasReply) ? (
                        <div
                          className={cn(
                            "rounded-xl px-3 pt-1.5 pb-1 max-w-full shadow-md",
                            isOwn
                              ? "bg-primary text-primary-foreground rounded-tr-sm"
                              : "bg-muted text-foreground rounded-tl-sm"
                          )}
                        >
                          {/* Quoted reply inside bubble */}
                          {hasReply && (
                            <div className="mb-1 -mx-1.5 mt-0.5">
                              <QuotedMessage
                                senderName={getReplySenderName()}
                                snippet={message.reply_to_snippet || "Message"}
                                isOwnBubble={isOwn}
                                onClick={scrollToOriginal}
                              />
                            </div>
                          )}
                          {hasText && (
                            <p className="text-sm whitespace-pre-wrap break-words text-white">
                              {message.text}
                            </p>
                          )}
                          {/* Inline timestamp */}
                          <div className="flex items-center gap-1 justify-end mt-0.5 -mb-0.5">
                            {message.edited_at && (
                              <span className="text-[10px] opacity-60 italic">edited</span>
                            )}
                            <span className="text-[10px] opacity-60">
                              {format(new Date(message.created_at), "h:mm a")}
                            </span>
                          </div>
                        </div>
                      ) : null}
                      
                      {/* Timestamp outside only when no text bubble */}
                      {!hasText && !hasReply && (
                        <div className="flex items-center gap-1">
                          {message.edited_at && (
                            <span className="text-[10px] text-muted-foreground italic">edited</span>
                          )}
                          <p className="text-[10px] text-muted-foreground">
                            {format(new Date(message.created_at), "h:mm a")}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            
            {/* Typing Indicator */}
            {isOtherUserTyping && (
              <TypingIndicator userName={displayName} />
            )}
            
            <div ref={messagesEndRef} />
          </div>
        )}
      </ScrollArea>

      {/* Reply Preview */}
      {replyingTo && (
        <ReplyPreview
          replyingTo={replyingTo}
          onCancel={() => setReplyingTo(null)}
          isOwnMessage={replyingTo.senderId === user?.id}
        />
      )}

      {/* Attachment Preview */}
      <AttachmentPreview
        attachments={pendingAttachments}
        onRemove={handleRemoveAttachment}
      />

      {/* Input Area */}
      {isBlocked ? (
        <div className="p-4 border-t border-border flex-shrink-0 text-center">
          <p className="text-sm text-muted-foreground">
            You have blocked this user. <button onClick={() => unblockUser()} className="text-primary hover:underline font-medium">Unblock</button> to send messages.
          </p>
        </div>
      ) : isBlockedByOther ? (
        <div className="p-4 border-t border-border flex-shrink-0 text-center">
          <p className="text-sm text-muted-foreground">
            You can't send messages to this user.
          </p>
        </div>
      ) : (
      <div className="p-3 border-t border-border flex-shrink-0">
        <div className="flex items-end gap-2">
          <AttachmentPicker
            onFilesSelected={handleFilesSelected}
            currentCount={pendingAttachments.length}
            disabled={isInitializing}
          />
          <EmojiPickerPopover
            onEmojiSelect={handleEmojiSelect}
            disabled={isInitializing}
            focusTargetRef={textareaRef}
          />
          <Textarea
            ref={textareaRef}
            value={messageText}
            onChange={handleTextChange}
            onKeyDown={handleKeyDown}
            placeholder="Type a message..."
            className="flex-1 min-h-[36px] max-h-[120px] resize-none bg-background border-border text-sm py-2"
            disabled={isInitializing}
            rows={1}
          />
          <Button
            size="icon"
            onClick={handleSend}
            disabled={!canSend || isInitializing}
            className="h-9 w-9 flex-shrink-0"
          >
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </div>
      )}
    </div>
  );
};
