import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { Bookmark } from '@/types';

export const useBookmarks = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const fetchBookmarks = useCallback(async () => {
    if (!user) {
      setBookmarks([]);
      setIsLoading(false);
      return;
    }
    try {
      const data = await api.bookmarks.list();
      setBookmarks((data as Bookmark[]) || []);
    } catch (error) {
      console.error('Error fetching bookmarks:', error);
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchBookmarks();
  }, [fetchBookmarks]);

  const isBookmarked = useCallback(
    (problemId?: string, solutionId?: string, innovationId?: string) => {
      return bookmarks.some(
        (b) =>
          (problemId && b.problem_id === problemId) ||
          (solutionId && b.solution_id === solutionId) ||
          (innovationId && b.innovation_id === innovationId)
      );
    },
    [bookmarks]
  );

  const toggleBookmark = useCallback(
    async (problemId?: string, solutionId?: string, innovationId?: string) => {
      if (!user) {
        toast.error('Sign in required', { description: 'Please sign in to bookmark items' });
        return;
      }

      if (!problemId && !solutionId && !innovationId) {
        console.error('toggleBookmark called without any entity ID');
        toast.error('Error', { description: 'No item specified to bookmark' });
        return;
      }

      const existingBookmark = bookmarks.find(
        (b) =>
          (problemId && b.problem_id === problemId) ||
          (solutionId && b.solution_id === solutionId) ||
          (innovationId && b.innovation_id === innovationId)
      );

      try {
        if (existingBookmark) {
          await api.bookmarks.remove(existingBookmark.id);
          setBookmarks((prev) => prev.filter((b) => b.id !== existingBookmark.id));
          toast.success('Bookmark removed', {
            description: 'Item removed from your bookmarks',
            duration: 3000,
          });
        } else {
          const created = await api.bookmarks.create({
            problem_id: problemId,
            solution_id: solutionId,
            innovation_id: innovationId,
          });

          setBookmarks((prev) => [...prev, created as Bookmark]);
          toast.success('Bookmarked', {
            description: 'Item added to your bookmarks',
            duration: 4000,
            action: {
              label: 'View Bookmarks',
              onClick: () => navigate('/dashboard/bookmarks'),
            },
          });
        }
      } catch (error) {
        console.error('Error toggling bookmark:', error);
        if (error instanceof ApiError && error.status === 409) {
          toast.info('Already bookmarked', { description: 'This item is already in your bookmarks' });
          fetchBookmarks();
          return;
        }
        const errorMessage = error instanceof ApiError ? error.message : 'Failed to update bookmark';
        toast.error('Bookmark Error', { description: errorMessage });
      }
    },
    [user, bookmarks, navigate, fetchBookmarks]
  );

  return {
    bookmarks,
    isLoading,
    isBookmarked,
    toggleBookmark,
    refetch: fetchBookmarks,
  };
};
