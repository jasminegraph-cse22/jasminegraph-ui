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

import { ratioToPercent } from '../../../../Backend/src/services/telemetry/prometheus.adapter';

describe('prometheus.adapter ratioToPercent', () => {
  it('converts JasmineGraph 0..1 ratios into percentages', () => {
    expect(ratioToPercent('0.25141')).toBe(25);
    expect(ratioToPercent('0')).toBe(0);
    expect(ratioToPercent('1')).toBe(100);
  });

  it('caps overloaded CPU (load average above core count) at 100', () => {
    expect(ratioToPercent('1.8')).toBe(100);
  });

  it('treats unknown (-1), missing and malformed values as 0', () => {
    expect(ratioToPercent('-1')).toBe(0);
    expect(ratioToPercent(undefined)).toBe(0);
    expect(ratioToPercent('NaN')).toBe(0);
    expect(ratioToPercent('abc')).toBe(0);
  });
});
