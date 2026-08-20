import { useState, useEffect, useCallback } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';

export interface InnovationComment {
  id: string;
  innovation_id: string;
  user_id: string;
  content: string;
  created_at: string;
  updated_at: string;
  profiles?: {
    full_name: string | null;
    avatar_url: string | null;
  };
}

export const useInnovationComments = (innovationId: string) => {
  const [comments, setComments] = useState<InnovationComment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { user } = useAuth();

  const fetchComments = useCallback(async () => {
    if (!innovationId) return;
    try {
      const data: InnovationComment[] = await api.innovations.comments.list(innovationId);
      setComments(data || []);
    } catch (error) {
      console.error('Error fetching comments:', error);
    } finally {
      setIsLoading(false);
    }
  }, [innovationId]);

  useEffect(() => {
    fetchComments();
  }, [fetchComments]);

  const addComment = useCallback(
    async (content: string) => {
      if (!user || !content.trim()) return null;
      setIsSubmitting(true);
      try {
        const data = await api.innovations.comments.create(innovationId, content.trim());
        // The list endpoint nests the author under `profiles`; the create response doesn't,
        // so just refetch to keep shapes consistent rather than hand-rolling the join client-side.
        await fetchComments();
        return data;
      } catch (error) {
        console.error('Error adding comment:', error);
        throw error;
      } finally {
        setIsSubmitting(false);
      }
    },
    [innovationId, user, fetchComments]
  );

  const deleteComment = useCallback(
    async (commentId: string) => {
      try {
        await api.innovations.comments.remove(innovationId, commentId);
        setComments((prev) => prev.filter((c) => c.id !== commentId));
      } catch (error) {
        console.error('Error deleting comment:', error);
        throw error;
      }
    },
    [innovationId]
  );

  return {
    comments,
    isLoading,
    isSubmitting,
    addComment,
    deleteComment,
    refetch: fetchComments,
    count: comments.length,
  };
};
