/**
Copyright 2026 JasmineGraph Team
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

import reducer, {
  set_Observability_Error,
  set_Observability_Loading,
  set_Observability_Overview,
} from '@/redux/features/observabilityData';
import { IClusterObservabilityData } from '@/types/observability-types';

const overview = { clusterId: 1, clusterName: 'c', platform: 'Docker' } as IClusterObservabilityData;

describe('observabilityData slice', () => {
  it('tracks loading then ready per cluster', () => {
    let state = reducer(undefined, set_Observability_Loading('1'));
    expect(state.byCluster['1'].status).toBe('loading');
    state = reducer(state, set_Observability_Overview({ clusterId: '1', overview }));
    expect(state.byCluster['1'].status).toBe('ready');
    expect(state.byCluster['1'].overview?.platform).toBe('Docker');
    expect(state.byCluster['1'].lastUpdated).not.toBeNull();
  });

  it('keeps last good data when a refresh fails', () => {
    let state = reducer(undefined, set_Observability_Overview({ clusterId: '1', overview }));
    state = reducer(state, set_Observability_Error('1'));
    expect(state.byCluster['1'].status).toBe('ready');
    expect(state.byCluster['1'].overview).not.toBeNull();
  });

  it('reports error when no data was ever loaded and isolates clusters', () => {
    const state = reducer(undefined, set_Observability_Error('2'));
    expect(state.byCluster['2'].status).toBe('error');
    expect(state.byCluster['1']).toBeUndefined();
  });
});
