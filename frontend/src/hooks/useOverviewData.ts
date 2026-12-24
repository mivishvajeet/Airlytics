import { useCallback, useEffect, useRef, useState } from "react";
import { getAircraftList, getOverview } from "../services/api";
import type { AircraftRecord, OverviewResponse } from "../types/airlytics";

interface OverviewDataState {
  overview: OverviewResponse | null;
  aircraft: AircraftRecord[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  reload: (force?: boolean) => void;
}

export function useOverviewData(autoRefreshMs: number | null = null): OverviewDataState {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [aircraft, setAircraft] = useState<AircraftRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const load = useCallback(async (force = false, silent = false) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const ov = await getOverview(force, controller.signal);
      const ac = await getAircraftList({ page: 1, page_size: 500 }, controller.signal);
      if (controller.signal.aborted) return;
      setOverview(ov);
      setAircraft(ac.items);
    } catch (err) {
      if (controller.signal.aborted) return;
      const msg = err instanceof Error ? err.message : "Unable to reach Airlytics API.";
      setError(msg);
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void load(false, false);
    return () => {
      abortRef.current?.abort();
    };
  }, [load]);

  useEffect(() => {
    if (!autoRefreshMs) return;
    const timer = window.setInterval(() => {
      void load(true, true);
    }, autoRefreshMs);
    return () => window.clearInterval(timer);
  }, [autoRefreshMs, load]);

  const reload = useCallback((force = true) => {
    void load(force, overview !== null);
  }, [load, overview]);

  return { overview, aircraft, loading, refreshing, error, reload };
}
