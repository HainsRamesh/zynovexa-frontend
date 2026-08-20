import { useState, useEffect, useCallback, useRef } from 'react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';

export const useInnovationBookmark = (innovationId: string) => {
  const [isBookmarked, setIsBookmarked] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const { user } = useAuth();
  const bookmarkIdRef = useRef<string | null>(null);

  useEffect(() => {
    const checkBookmark = async () => {
      if (!user || !innovationId) {
        setIsLoading(false);
        return;
      }
      try {
        const bookmarks: any[] = await api.bookmarks.list();
        const match = bookmarks.find((b) => b.innovation_id === innovationId);
        setIsBookmarked(!!match);
        bookmarkIdRef.current = match?.id ?? null;
      } catch (error) {
        console.error('Error checking bookmark:', error);
      } finally {
        setIsLoading(false);
      }
    };

    checkBookmark();
  }, [innovationId, user]);

  const toggleBookmark = useCallback(async () => {
    if (!user) {
      toast.error('Please sign in to save innovations');
      return;
    }

    const wasBookmarked = isBookmarked;
    setIsBookmarked(!isBookmarked);

    try {
      if (wasBookmarked) {
        if (bookmarkIdRef.current) {
          await api.bookmarks.remove(bookmarkIdRef.current);
          bookmarkIdRef.current = null;
        }
        toast.success('Innovation removed from saved');
      } else {
        const created: any = await api.bookmarks.create({ innovation_id: innovationId });
        bookmarkIdRef.current = created.id;
        toast.success('Innovation saved!');
      }
    } catch (error) {
      console.error('Error toggling bookmark:', error);
      setIsBookmarked(wasBookmarked);
      toast.error(error instanceof ApiError ? error.message : 'Failed to update bookmark');
    }
  }, [innovationId, user, isBookmarked]);

  return { isBookmarked, isLoading, toggleBookmark };
};
