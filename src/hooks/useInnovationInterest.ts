import { useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";
import { toast } from "sonner";

const getSessionId = (): string => {
  const key = 'innovation_session_id';
  let sessionId = localStorage.getItem(key);
  if (!sessionId) {
    sessionId = crypto.randomUUID();
    localStorage.setItem(key, sessionId);
  }
  return sessionId;
};

export const useInnovationInterest = (innovationId: string, initialInterestCount: number = 0) => {
  const [isInterested, setIsInterested] = useState(false);
  const [interestCount, setInterestCount] = useState(initialInterestCount);
  const [isLoading, setIsLoading] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const sessionId = getSessionId();

  useEffect(() => {
    const checkIfInterested = async () => {
      try {
        const { liked } = await api.innovations.likeStatus(innovationId, sessionId);
        setIsInterested(liked);
      } catch (error) {
        console.error('Error checking interest status:', error);
      }
    };

    checkIfInterested();
  }, [innovationId, sessionId]);

  useEffect(() => {
    setInterestCount(initialInterestCount);
  }, [initialInterestCount]);

  const toggleInterest = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation();
      if (isLoading) return;

      setIsLoading(true);
      const previousIsInterested = isInterested;
      const previousCount = interestCount;

      setIsInterested(!isInterested);
      setInterestCount(isInterested ? interestCount - 1 : interestCount + 1);

      setIsAnimating(true);
      setTimeout(() => setIsAnimating(false), 300);

      try {
        if (previousIsInterested) {
          await api.innovations.unlike(innovationId, sessionId);
          toast.success("Removed from your interests");
        } else {
          await api.innovations.like(innovationId, sessionId);
          toast.success("Added to your interests");
        }
      } catch (error) {
        setIsInterested(previousIsInterested);
        setInterestCount(previousCount);
        console.error('Error toggling interest:', error);
        toast.error("Failed to update interest");
      } finally {
        setIsLoading(false);
      }
    },
    [innovationId, sessionId, isInterested, interestCount, isLoading]
  );

  return { isInterested, interestCount, toggleInterest, isLoading, isAnimating };
};
