"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ApiError } from "@/lib/api";
import {
  DEFAULT_EFFECTIVE_FEATURE_ACCESS,
  type EffectiveFeatureAccess,
} from "./feature-access";
import { getEffectiveFeatureAccess } from "./feature-access-api";

type FeatureAccessContextValue = {
  features: EffectiveFeatureAccess;
  loading: boolean;
  refresh: () => Promise<void>;
};

const FeatureAccessContext = createContext<FeatureAccessContextValue | null>(null);

export function FeatureAccessProvider({ children }: { children: React.ReactNode }) {
  const [features, setFeatures] = useState<EffectiveFeatureAccess>(DEFAULT_EFFECTIVE_FEATURE_ACCESS);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const next = await getEffectiveFeatureAccess();
      setFeatures({ ...DEFAULT_EFFECTIVE_FEATURE_ACCESS, ...next });
    } catch (err) {
      // Keep last/default flags on failure so nav does not blank out.
      if (!(err instanceof ApiError)) {
        // Network / parse errors leave defaults in place.
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({ features, loading, refresh }),
    [features, loading, refresh],
  );

  return <FeatureAccessContext.Provider value={value}>{children}</FeatureAccessContext.Provider>;
}

export function useFeatureAccess() {
  const context = useContext(FeatureAccessContext);
  if (!context) {
    throw new Error("useFeatureAccess must be used within FeatureAccessProvider");
  }
  return context;
}
