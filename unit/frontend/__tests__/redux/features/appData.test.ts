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

import appDataReducer, {
  set_side_bar_active_key,
  set_version_info,
} from '@/redux/features/appData';

describe('appData slice', () => {
  it('returns initial state', () => {
    const state = appDataReducer(undefined, { type: 'unknown' });
    expect(state.sideBarActiveKey).toBe('1');
    expect(state.versionInfo.loaded).toBe(false);
    expect(state.versionInfo.uiVersion).toBeDefined();
  });

  it('sets sideBarActiveKey', () => {
    const initial = appDataReducer(undefined, { type: 'unknown' });
    const result = appDataReducer(initial, set_side_bar_active_key('2'));

    expect(result.sideBarActiveKey).toBe('2');
  });

  it('sets versionInfo and marks loaded true', () => {
    const initial = appDataReducer(undefined, { type: 'unknown' });
    const result = appDataReducer(
      initial,
      set_version_info({
        serverVersion: 'v0.2.1',
        serverReleaseVersion: 'v0.2.1',
        clusterServerVersion: 'v0.2.1',
        uiVersion: 'v0.1.0',
        releaseRepo: 'miyurud/jasminegraph',
      })
    );

    expect(result.versionInfo.loaded).toBe(true);
    expect(result.versionInfo.serverVersion).toBe('v0.2.1');
    expect(result.versionInfo.uiVersion).toBe('v0.1.0');
  });
});
