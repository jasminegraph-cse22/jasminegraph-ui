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

import {
  formatDuration,
  isFromPreviousRun,
  isMasterContainer,
  namespaceFromHost,
  selectClusterContainers,
  parseCpuCores,
  parseMemoryBytes,
} from '../../../../Backend/src/services/telemetry/runtime.adapter';

describe('runtime.adapter helpers', () => {
  it('parses Kubernetes CPU quantities into cores', () => {
    expect(parseCpuCores('250m')).toBeCloseTo(0.25);
    expect(parseCpuCores('2')).toBe(2);
    expect(parseCpuCores('500000000n')).toBeCloseTo(0.5);
    expect(parseCpuCores(undefined)).toBeNull();
    expect(parseCpuCores('abc')).toBeNull();
  });

  it('parses Kubernetes memory quantities into bytes', () => {
    expect(parseMemoryBytes('1Ki')).toBe(1024);
    expect(parseMemoryBytes('256Mi')).toBe(256 * 1024 * 1024);
    expect(parseMemoryBytes('1G')).toBe(1e9);
    expect(parseMemoryBytes('128974848')).toBe(128974848);
    expect(parseMemoryBytes('xx')).toBeNull();
  });

  it('formats durations compactly', () => {
    expect(formatDuration(0)).toBe('0m');
    expect(formatDuration(10 * 60000)).toBe('10m');
    expect(formatDuration(130 * 60000)).toBe('2h 10m');
    expect(formatDuration((14 * 24 * 60 + 6 * 60) * 60000)).toBe('14d 6h');
  });
});

type TestContainer = Parameters<typeof selectClusterContainers>[0][number];

const container = (
  name: string,
  network: string,
  ip: string,
  extra: Partial<TestContainer> = {}
): TestContainer => ({
  Id: name,
  Names: [`/${name}`],
  Image: 'jasminegraph:latest',
  State: 'running',
  NetworkSettings: { Networks: { [network]: { IPAddress: ip } } },
  ...extra,
});

describe('selectClusterContainers', () => {
  const masterA = container('a-master', 'netA', '172.28.5.7', { Ports: [{ PrivatePort: 7776, PublicPort: 7776 }] });
  const workerA = container('sad_carver', 'netA', '172.28.5.2');
  const masterB = container('b-master', 'netB', '172.30.0.7', { Ports: [{ PrivatePort: 7776, PublicPort: 7780 }] });
  const workerB = container('keen_perlman', 'netB', '172.30.0.2');
  const all = [masterA, workerA, masterB, workerB];

  it('detects masters by port or name', () => {
    expect(isMasterContainer(masterA)).toBe(true);
    expect(isMasterContainer(workerA)).toBe(false);
  });

  it('matches the cluster master by container IP and keeps only its network', () => {
    expect(selectClusterContainers(all, '172.30.0.7', 7776)).toEqual([masterB, workerB]);
  });

  it('matches by published port', () => {
    expect(selectClusterContainers(all, 'server.example.com', 7780)).toEqual([masterB, workerB]);
  });

  it('returns nothing instead of guessing when several masters exist and none match', () => {
    expect(selectClusterContainers(all, '10.9.9.9', 9999)).toEqual([]);
  });

  it('uses a lone master when the address is only an alias', () => {
    expect(selectClusterContainers([masterA, workerA], 'localhost', 1234)).toEqual([masterA, workerA]);
  });
});

describe('namespaceFromHost', () => {
  it('reads the namespace from a service DNS name', () => {
    expect(namespaceFromHost('jasminegraph-master-service.prod')).toBe('prod');
    expect(namespaceFromHost('jasminegraph-master-service.prod.svc.cluster.local')).toBe('prod');
  });
  it('ignores IPs and bare names', () => {
    expect(namespaceFromHost('10.42.0.14')).toBeNull();
    expect(namespaceFromHost('jasminegraph-master-service')).toBeNull();
  });
});

describe('isFromPreviousRun', () => {
  const masterStart = Date.parse('2026-12-29T10:00:00Z');
  const sec = (iso: string) => Date.parse(iso) / 1000;

  it('hides stopped workers created before the current master started', () => {
    const old = container('sad_carver', 'jasminenet', '', { State: 'exited', Created: sec('2026-12-29T09:30:00Z') });
    expect(isFromPreviousRun(old, masterStart)).toBe(true);
  });

  it('keeps a worker of the current run that crashed', () => {
    const crashed = container('modest_tu', 'jasminenet', '', { State: 'exited', Created: sec('2026-12-29T10:01:00Z') });
    expect(isFromPreviousRun(crashed, masterStart)).toBe(false);
  });

  it('never hides running containers or works without a master start time', () => {
    const running = container('elegant_galileo', 'jasminenet', '', { Created: sec('2026-12-29T09:00:00Z') });
    expect(isFromPreviousRun(running, masterStart)).toBe(false);
    expect(isFromPreviousRun(container('x', 'n', '', { State: 'exited', Created: 1 }), NaN)).toBe(false);
  });
});
