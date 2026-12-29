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

import { INodeMetric, NodeHealthStatus } from "@/types/observability-types";

const SEVERITY: Record<NodeHealthStatus, number> = { Down: 0, Degraded: 1, Healthy: 2 };

/** Orders nodes worst-first (Down, Degraded, Healthy), then by id, without mutating the input. */
export function sortBySeverity(nodes: INodeMetric[]): INodeMetric[] {
  return [...nodes].sort(
    (a, b) => SEVERITY[a.status] - SEVERITY[b.status] || a.nodeId.localeCompare(b.nodeId)
  );
}

export interface IHealthCounts {
  total: number;
  healthy: number;
  degraded: number;
  down: number;
}

export function countHealth(nodes: INodeMetric[]): IHealthCounts {
  return {
    total: nodes.length,
    healthy: nodes.filter((n) => n.status === "Healthy").length,
    degraded: nodes.filter((n) => n.status === "Degraded").length,
    down: nodes.filter((n) => n.status === "Down").length,
  };
}

export const NO_RUNTIME_DATA_MESSAGE =
  "No runtime data found for this cluster. Its master was not found on this host's Docker or Kubernetes runtime.";
