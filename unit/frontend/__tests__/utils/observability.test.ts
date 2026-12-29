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

import { countHealth, sortBySeverity } from '@/utils/observability';
import { INodeMetric } from '@/types/observability-types';

const n = (nodeId: string, status: INodeMetric['status']) =>
  ({ nodeId, status, role: 'Worker', ipAddress: '', cpuPercent: 0, memoryPercent: 0, uptime: '' }) as INodeMetric;

describe('observability utils', () => {
  const nodes = [n('b', 'Healthy'), n('a', 'Healthy'), n('c', 'Down'), n('d', 'Degraded')];

  it('sorts worst-first then by id without mutating the input', () => {
    expect(sortBySeverity(nodes).map((x) => x.nodeId)).toEqual(['c', 'd', 'a', 'b']);
    expect(nodes.map((x) => x.nodeId)).toEqual(['b', 'a', 'c', 'd']);
  });

  it('counts nodes by health', () => {
    expect(countHealth(nodes)).toEqual({ total: 4, healthy: 2, degraded: 1, down: 1 });
  });
});
