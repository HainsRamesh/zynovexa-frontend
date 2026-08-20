import { useState, useEffect, useCallback } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import { toast } from "sonner";

const getSessionId = (): string => {
  const key = 'problem_session_id';
  let sessionId = localStorage.getItem(key);
  if (!sessionId) {
    sessionId = crypto.randomUUID();
    localStorage.setItem(key, sessionId);
  }
  return sessionId;
};

export const useProblemInterest = (problemId: string, initialInterestCount: number = 0) => {
  const { user } = useAuth();
  const [isInterested, setIsInterested] = useState(false);
  const [interestCount, setInterestCount] = useState(initialInterestCount);
  const [isLoading, setIsLoading] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const sessionId = getSessionId();

  useEffect(() => {
    const checkIfInterested = async () => {
      try {
        const { interested } = await api.problems.interestStatus(problemId, sessionId);
        setIsInterested(interested);
      } catch (error) {
        console.error('Error checking problem interest status:', error);
      }
    };

    checkIfInterested();
  }, [problemId, sessionId, user?.id]);

  useEffect(() => {
    setInterestCount(initialInterestCount);
  }, [initialInterestCount]);

  const toggleInterest = useCallback(
    async (e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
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
          await api.problems.uninterest(problemId, sessionId);
          toast.success("Removed from your interests");
        } else {
          await api.problems.interest(problemId, sessionId);
          toast.success("Added to your interests");
        }
      } catch (error) {
        setIsInterested(previousIsInterested);
        setInterestCount(previousCount);
        console.error('Error toggling problem interest:', error);
        toast.error("Failed to update interest");
      } finally {
        setIsLoading(false);
      }
    },
    [problemId, sessionId, isInterested, interestCount, isLoading]
  );

  return { isInterested, interestCount, toggleInterest, isLoading, isAnimating };
};
