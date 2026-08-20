import { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';

interface UseFormAutosaveOptions {
  formType: string;
  entityId?: string;
  debounceMs?: number;
}

export const useFormAutosave = <T extends Record<string, unknown>>({
  formType,
  entityId,
  debounceMs = 2000,
}: UseFormAutosaveOptions) => {
  const { user } = useAuth();
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [draftData, setDraftData] = useState<T | null>(null);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    const loadDraft = async () => {
      if (!user) {
        setIsLoading(false);
        return;
      }
      try {
        const data: any = await api.formDrafts.get(formType, entityId);
        if (data) {
          setDraftData(data.form_data as T);
          setLastSavedAt(new Date(data.last_saved_at));
        }
      } catch (error) {
        console.error('Error loading draft:', error);
      } finally {
        setIsLoading(false);
      }
    };
    loadDraft();
  }, [user, formType, entityId]);

  const saveDraft = useCallback(
    async (data: T) => {
      if (!user) return;
      setIsSaving(true);
      try {
        await api.formDrafts.save(formType, data, entityId);
        setLastSavedAt(new Date());
      } catch (error) {
        console.error('Error saving draft:', error);
      } finally {
        setIsSaving(false);
      }
    },
    [user, formType, entityId]
  );

  const debouncedSave = useCallback(
    (data: T) => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = setTimeout(() => {
        saveDraft(data);
      }, debounceMs);
    },
    [saveDraft, debounceMs]
  );

  const clearDraft = useCallback(async () => {
    if (!user) return;
    try {
      await api.formDrafts.clear(formType, entityId);
      setDraftData(null);
      setLastSavedAt(null);
    } catch (error) {
      console.error('Error clearing draft:', error);
    }
  }, [user, formType, entityId]);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  return {
    draftData,
    lastSavedAt,
    isSaving,
    isLoading,
    saveDraft: debouncedSave,
    clearDraft,
    saveImmediately: saveDraft,
  };
};
