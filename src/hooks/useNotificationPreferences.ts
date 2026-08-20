import { useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";

export interface NotificationPreferences {
  likes_enabled: boolean;
  comments_enabled: boolean;
  mentions_enabled: boolean;
  messages_enabled: boolean;
  solutions_enabled: boolean;
  system_enabled: boolean;
  investor_interest_enabled: boolean;
}

const DEFAULT_PREFERENCES: NotificationPreferences = {
  likes_enabled: true,
  comments_enabled: true,
  mentions_enabled: true,
  messages_enabled: true,
  solutions_enabled: true,
  system_enabled: true,
  investor_interest_enabled: true,
};

export const useNotificationPreferences = () => {
  const { user } = useAuth();
  const [preferences, setPreferences] = useState<NotificationPreferences>(DEFAULT_PREFERENCES);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const fetchPreferences = useCallback(async () => {
    if (!user?.id) {
      setIsLoading(false);
      return;
    }
    try {
      const data: any = await api.notifications.preferences.get();
      if (data) {
        setPreferences({
          likes_enabled: data.likes_enabled ?? true,
          comments_enabled: data.comments_enabled ?? true,
          mentions_enabled: data.mentions_enabled ?? true,
          messages_enabled: data.messages_enabled ?? true,
          solutions_enabled: data.solutions_enabled ?? true,
          system_enabled: data.system_enabled ?? true,
          investor_interest_enabled: data.investor_interest_enabled ?? true,
        });
      }
    } catch (error) {
      console.error("Error fetching notification preferences:", error);
    } finally {
      setIsLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    fetchPreferences();
  }, [fetchPreferences]);

  const updatePreference = async (key: keyof NotificationPreferences, value: boolean) => {
    if (!user?.id) return;

    const newPrefs = { ...preferences, [key]: value };
    setPreferences(newPrefs);

    setIsSaving(true);
    try {
      await api.notifications.preferences.update(newPrefs);
      toast({ title: "Preferences updated" });
    } catch (error) {
      console.error("Error updating preferences:", error);
      setPreferences(preferences);
      toast({ title: "Error", description: "Failed to update preferences.", variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  };

  return { preferences, isLoading, isSaving, updatePreference };
};
