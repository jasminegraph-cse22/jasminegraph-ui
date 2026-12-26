/**
Copyright 2024 JasmineGraph Team
Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at
    http://www.apache.org/licenses/LICENSE-2.0
Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
 */

"use client";

import { useCallback, useEffect, useRef } from "react";
import { useAppDispatch, useAppSelector } from "@/redux/hook";
import {
  IClusterObservabilityState,
  set_Observability_Error,
  set_Observability_Loading,
  set_Observability_Overview,
} from "@/redux/features/observabilityData";
import { getClusterObservabilityMetrics } from "@/services/observability-service";
import { getClusterProperties } from "@/services/cluster-service";
import { IClusterProperties } from "@/types/cluster-types";
import { SELECTED_CLUSTER } from "@/hooks/useCluster";
import useAccessToken from "@/hooks/useAccessToken";

export const OBSERVABILITY_POLL_MS = 10000;

const EMPTY_STATE: IClusterObservabilityState = { overview: null, status: "idle", lastUpdated: null };

/**
 * Loads a cluster's observability overview into Redux and keeps it fresh while the tab is visible.
 * All cluster tabs (Details / Instance / Deployment) share this single source of truth.
 */
export default function useClusterObservability(clusterId: string): IClusterObservabilityState {
  const dispatch = useAppDispatch();
  const { getSrvAccessToken } = useAccessToken();
  const state = useAppSelector((s) => s.observabilityData.byCluster[clusterId]) ?? EMPTY_STATE;

  const propsRef = useRef<IClusterProperties | null>(null);

  const load = useCallback(async () => {
    dispatch(set_Observability_Loading(clusterId));
    const overview = await getClusterObservabilityMetrics(clusterId, getSrvAccessToken());
    if (!overview) {
      dispatch(set_Observability_Error(clusterId));
      return;
    }
    // Version / partitions / workers come from the JasmineGraph master (properties command)
    try {
      if (!propsRef.current) {
        localStorage.setItem(SELECTED_CLUSTER, clusterId);
        propsRef.current = (await getClusterProperties(clusterId)).data;
      }
      const props = propsRef.current;
      overview.version = props.version && props.version !== "unknown" ? props.version : overview.version;
      overview.partitionCount = props.partitionCount || overview.partitionCount;
      overview.workerCount = overview.workerCount || props.workersCount || 0;
    } catch {
      /* master unreachable: keep runtime-derived values */
    }
    dispatch(set_Observability_Overview({ clusterId, overview }));
  }, [clusterId, dispatch, getSrvAccessToken]);

  useEffect(() => {
    propsRef.current = null;
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, OBSERVABILITY_POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  return state;
}
