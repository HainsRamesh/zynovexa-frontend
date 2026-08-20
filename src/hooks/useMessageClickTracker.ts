import { useCallback } from "react";
import { api } from "@/lib/api";

const getSessionId = (): string => {
  const key = 'innovation_message_session_id';
  let sessionId = localStorage.getItem(key);
  if (!sessionId) {
    sessionId = crypto.randomUUID();
    localStorage.setItem(key, sessionId);
  }
  return sessionId;
};

export const useMessageClickTracker = (innovationId: string) => {
  const sessionId = getSessionId();

  const trackMessageClick = useCallback(async () => {
    if (!innovationId) return;
    try {
      await api.innovations.trackMessageClick(innovationId, sessionId);
    } catch (error) {
      console.error('Error tracking message click:', error);
    }
  }, [innovationId, sessionId]);

  return { trackMessageClick };
};
