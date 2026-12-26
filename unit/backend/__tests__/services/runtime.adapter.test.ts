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
