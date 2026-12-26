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

import { IClusterObservabilityData } from "@/types/observability-types";
import { createSlice, PayloadAction } from "@reduxjs/toolkit";

export type ObservabilityStatus = "idle" | "loading" | "ready" | "error";

export interface IClusterObservabilityState {
  overview: IClusterObservabilityData | null;
  status: ObservabilityStatus;
  lastUpdated: number | null;
}

interface IObservabilityData {
  byCluster: Record<string, IClusterObservabilityState>;
}

const initialData: IObservabilityData = { byCluster: {} };

const entry = (state: IObservabilityData, id: string): IClusterObservabilityState => {
  if (!state.byCluster[id]) {
    state.byCluster[id] = { overview: null, status: "idle", lastUpdated: null };
  }
  return state.byCluster[id];
};

export const observabilityDataSlice = createSlice({
  name: "observabilityData",
  initialState: initialData,
  reducers: {
    set_Observability_Loading: (state, action: PayloadAction<string>) => {
      const e = entry(state, action.payload);
      // Keep showing the previous data while refreshing
      if (e.status !== "ready") e.status = "loading";
    },
    set_Observability_Overview: (
      state,
      action: PayloadAction<{ clusterId: string; overview: IClusterObservabilityData }>
    ) => {
      const e = entry(state, action.payload.clusterId);
      e.overview = action.payload.overview;
      e.status = "ready";
      e.lastUpdated = Date.now();
    },
    set_Observability_Error: (state, action: PayloadAction<string>) => {
      const e = entry(state, action.payload);
      // A failed refresh keeps the last good data visible
      if (!e.overview) e.status = "error";
    },
  },
});

export const { set_Observability_Loading, set_Observability_Overview, set_Observability_Error } =
  observabilityDataSlice.actions;

export default observabilityDataSlice.reducer;
