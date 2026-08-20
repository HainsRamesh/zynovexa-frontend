import { useState, useEffect } from "react";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";

interface ConnectionStatus {
  isConnected: boolean;
  isPending: boolean;
  requestedByMe: boolean;
}

export const useProfileActions = (targetUserId: string | undefined) => {
  const { user } = useAuth();
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>({
    isConnected: false,
    isPending: false,
    requestedByMe: false,
  });
  const [isBlocked, setIsBlocked] = useState(false);
  const [isRestricted, setIsRestricted] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (user?.id && targetUserId && user.id !== targetUserId) {
      fetchRelationshipStatus();
    } else {
      setIsLoading(false);
    }
  }, [user?.id, targetUserId]);

  const fetchRelationshipStatus = async () => {
    if (!user?.id || !targetUserId) return;
    setIsLoading(true);
    try {
      const connection: any = await api.connections.getWith(targetUserId);
      if (connection) {
        setConnectionStatus({
          isConnected: connection.status === "accepted",
          isPending: connection.status === "pending",
          requestedByMe: connection.requester_id === user.id,
        });
      } else {
        setConnectionStatus({ isConnected: false, isPending: false, requestedByMe: false });
      }

      const blocks: any[] = await api.blocks.list();
      setIsBlocked(blocks.some((b) => b.blocked_user_id === targetUserId));

      const restrictions: any[] = await api.restrictions.list();
      setIsRestricted(restrictions.some((r) => r.restricted_user_id === targetUserId));
    } catch (error) {
      console.error("Error fetching relationship status:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const sendConnectionRequest = async () => {
    if (!user?.id || !targetUserId) return false;
    try {
      await api.connections.create(targetUserId);
      setConnectionStatus({ isConnected: false, isPending: true, requestedByMe: true });
      toast({ title: "Connection request sent", description: "Your connection request has been sent." });
      return true;
    } catch (error) {
      console.error("Error sending connection request:", error);
      toast({
        title: "Error",
        description: error instanceof ApiError ? error.message : "Failed to send connection request",
        variant: "destructive",
      });
      return false;
    }
  };

  const cancelConnectionRequest = async () => {
    if (!user?.id || !targetUserId) return false;
    try {
      await api.connections.removeWith(targetUserId);
      setConnectionStatus({ isConnected: false, isPending: false, requestedByMe: false });
      toast({ title: "Request cancelled", description: "Your connection request has been cancelled." });
      return true;
    } catch (error) {
      console.error("Error cancelling connection request:", error);
      return false;
    }
  };

  const acceptConnectionRequest = async () => {
    if (!user?.id || !targetUserId) return false;
    try {
      const connection: any = await api.connections.getWith(targetUserId);
      if (!connection) return false;
      await api.connections.respond(connection.id, "accepted");
      setConnectionStatus({ isConnected: true, isPending: false, requestedByMe: false });
      toast({ title: "Connection accepted", description: "You are now connected!" });
      return true;
    } catch (error) {
      console.error("Error accepting connection request:", error);
      return false;
    }
  };

  const removeConnection = async () => {
    if (!user?.id || !targetUserId) return false;
    try {
      await api.connections.removeWith(targetUserId);
      setConnectionStatus({ isConnected: false, isPending: false, requestedByMe: false });
      toast({ title: "Connection removed", description: "You are no longer connected." });
      return true;
    } catch (error) {
      console.error("Error removing connection:", error);
      return false;
    }
  };

  const blockUser = async () => {
    if (!user?.id || !targetUserId) return false;
    try {
      await api.connections.removeWith(targetUserId);
      await api.blocks.create(targetUserId);
      setIsBlocked(true);
      setConnectionStatus({ isConnected: false, isPending: false, requestedByMe: false });
      toast({ title: "User blocked", description: "This user has been blocked." });
      return true;
    } catch (error) {
      console.error("Error blocking user:", error);
      toast({
        title: "Error",
        description: error instanceof ApiError ? error.message : "Failed to block user",
        variant: "destructive",
      });
      return false;
    }
  };

  const unblockUser = async () => {
    if (!user?.id || !targetUserId) return false;
    try {
      await api.blocks.remove(targetUserId);
      setIsBlocked(false);
      toast({ title: "User unblocked", description: "This user has been unblocked." });
      return true;
    } catch (error) {
      console.error("Error unblocking user:", error);
      return false;
    }
  };

  const restrictUser = async () => {
    if (!user?.id || !targetUserId) return false;
    try {
      await api.restrictions.create(targetUserId);
      setIsRestricted(true);
      toast({ title: "User restricted", description: "This user has been restricted. They won't be notified." });
      return true;
    } catch (error) {
      console.error("Error restricting user:", error);
      toast({
        title: "Error",
        description: error instanceof ApiError ? error.message : "Failed to restrict user",
        variant: "destructive",
      });
      return false;
    }
  };

  const unrestrictUser = async () => {
    if (!user?.id || !targetUserId) return false;
    try {
      await api.restrictions.remove(targetUserId);
      setIsRestricted(false);
      toast({ title: "User unrestricted", description: "This user is no longer restricted." });
      return true;
    } catch (error) {
      console.error("Error unrestricting user:", error);
      return false;
    }
  };

  const reportUser = async (reason: string, description?: string) => {
    if (!user?.id || !targetUserId) return false;
    try {
      await api.reports.user(targetUserId, reason, description);
      toast({ title: "Report submitted", description: "Thank you for reporting. We'll review this soon." });
      return true;
    } catch (error) {
      console.error("Error reporting user:", error);
      toast({
        title: "Error",
        description: error instanceof ApiError ? error.message : "Failed to submit report",
        variant: "destructive",
      });
      return false;
    }
  };

  return {
    connectionStatus,
    isBlocked,
    isRestricted,
    isLoading,
    sendConnectionRequest,
    cancelConnectionRequest,
    acceptConnectionRequest,
    removeConnection,
    blockUser,
    unblockUser,
    restrictUser,
    unrestrictUser,
    reportUser,
  };
};
