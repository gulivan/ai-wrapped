import { useCallback, useEffect, useMemo, useState } from "react";
import type { SharePayload } from "@shared/shareData";
import { rangeOptions as buildRangeOptions, type WrappedRange } from "@shared/buildPayload";
import { fetchPayload, rescan } from "../api";

export type DashboardDateRange = WrappedRange;

/** Loads the wrapped for the selected range from the local server. */
export const useDashboardData = () => {
  const [selectedRange, setSelectedRange] = useState<DashboardDateRange>("last365");
  const rangeOptions = useMemo(() => buildRangeOptions(), []);
  const [payload, setPayload] = useState<SharePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setPayload(await fetchPayload(selectedRange));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load your stats");
    } finally {
      setLoading(false);
    }
  }, [selectedRange]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Read new sessions from disk, then reload. */
  const refresh = useCallback(async () => {
    setIsScanning(true);
    try {
      await rescan();
    } catch {
      // Show what we have.
    } finally {
      setIsScanning(false);
    }
    await load();
  }, [load]);

  return { payload, loading, error, refresh, isScanning, selectedRange, setSelectedRange, rangeOptions };
};
