import { useCallback } from 'react';
import { api } from '@/lib/api';

export const useDemoPlayTracker = (innovationId: string) => {
  const trackDemoPlay = useCallback(async () => {
    if (!innovationId) return;
    try {
      await api.innovations.trackView(innovationId);
    } catch (error) {
      console.error('Error tracking demo play:', error);
    }
  }, [innovationId]);

  return { trackDemoPlay };
};
