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

import { createSlice, PayloadAction } from "@reduxjs/toolkit";

export interface ISystemVersionState {
  serverVersion: string;
  serverReleaseVersion: string | null;
  clusterServerVersion: string | null;
  uiVersion: string;
  releaseRepo: string;
  loaded: boolean;
}

interface IAppData {
  sideBarActiveKey: string;
  versionInfo: ISystemVersionState;
}

const initialData: IAppData = {
  sideBarActiveKey: "1",
  versionInfo: {
    serverVersion: process.env.NEXT_PUBLIC_JASMINEGRAPH_VERSION || "",
    serverReleaseVersion: process.env.NEXT_PUBLIC_JASMINEGRAPH_VERSION || null,
    clusterServerVersion: null,
    uiVersion: process.env.NEXT_PUBLIC_UI_VERSION || "0.1.0",
    releaseRepo: "miyurud/jasminegraph",
    loaded: false,
  },
};

export const appDataSlice = createSlice({
  name: "appData",
  initialState: initialData,
  reducers: {
    set_side_bar_active_key: (state, { payload }: { payload: string }) => {
      state.sideBarActiveKey = payload;
    },
    set_version_info: (
      state,
      { payload }: PayloadAction<Omit<ISystemVersionState, "loaded">>
    ) => {
      state.versionInfo = {
        ...payload,
        loaded: true,
      };
    },
  },
});

export const {
  set_side_bar_active_key,
  set_version_info,
} = appDataSlice.actions;

export default appDataSlice.reducer;
