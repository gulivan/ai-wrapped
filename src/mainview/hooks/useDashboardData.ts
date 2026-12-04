import { useCallback, useEffect, useMemo, useState } from "react";
import { SESSION_SOURCES } from "@shared/schema";
import type { SharePayload } from "@shared/shareData";
import {
  buildSharePayload,
  modelKeys,
  rangeOptions as buildRangeOptions,
  resolveDateRange,
  type WrappedRange,
} from "@shared/buildPayload";
import { rpcRequest, useRPC } from "./useRPC";

export type DashboardDateRange = WrappedRange;

/** Loads everything the wrapped needs over RPC and builds the payload. */
export const useDashboardData = () => {
  const rpc = useRPC();
  const [selectedRange, setSelectedRange] = useState<DashboardDateRange>("last365");
  const rangeOptions = useMemo(() => buildRangeOptions(), []);
  const { dateFrom, dateTo } = useMemo(() => resolveDateRange(selectedRange), [selectedRange]);
  const [payload, setPayload] = useState<SharePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summary, timeline, ...bySource] = await Promise.all([
        rpcRequest("getDashboardSummary", { dateFrom, dateTo }),
        rpcRequest("getDailyTimeline", { dateFrom, dateTo }),
        ...SESSION_SOURCES.map((source) => rpcRequest("getDailyTimeline", { dateFrom, dateTo, source })),
      ]);
      const models = modelKeys(summary.byModel);
      const byModel = await Promise.all(models.map((model) => rpcRequest("getDailyTimeline", { dateFrom, dateTo, model })));
      setPayload(
        buildSharePayload({
          range: selectedRange,
          dateFrom,
          dateTo,
          summary,
          timeline,
          timelineBySource: bySource.map((rows, i) => ({ source: SESSION_SOURCES[i], rows })),
          timelineByModel: byModel.map((rows, i) => ({ model: models[i], rows })),
        }),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load your stats");
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, selectedRange]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const onStart = () => setIsScanning(true);
    const onDone = () => {
      setIsScanning(false);
      void refresh();
    };
    rpc.addMessageListener("scanStarted", onStart);
    rpc.addMessageListener("sessionsUpdated", onDone);
    rpc.addMessageListener("scanCompleted", onDone);
    return () => {
      rpc.removeMessageListener("scanStarted", onStart);
      rpc.removeMessageListener("sessionsUpdated", onDone);
      rpc.removeMessageListener("scanCompleted", onDone);
    };
  }, [refresh, rpc]);

  return { payload, loading, error, refresh, isScanning, selectedRange, setSelectedRange, rangeOptions };
};
