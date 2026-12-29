/**
 * Copyright 2026 JasmineGraph Team
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

"use client";

import React from "react";
import { Spin } from "antd";
import useClusterObservability from "@/hooks/useClusterObservability";
import { INodeMetric } from "@/types/observability-types";
import NodeCard from "@/components/observability/NodeCard";
import ClusterHealthSummary from "@/components/observability/ClusterHealthSummary";
import { NO_RUNTIME_DATA_MESSAGE, sortBySeverity } from "@/utils/observability";

export default function InstancePage({ params }: { params: { id: string } }) {
  const { overview: data, status, lastUpdated } = useClusterObservability(params.id);
  const loading = status === "idle" || status === "loading";

  const allNodes: INodeMetric[] = [
    ...(data?.masterNodes || []),
    ...sortBySeverity(data?.workerNodes || []),
  ];

  if (loading && !data) {
    return (
      <div className="flex justify-center items-center py-24">
        <Spin size="large" />
      </div>
    );
  }

  const clusterName = data?.clusterName || `cluster-${params.id}`;

  return (
    <div className="space-y-6">
      {status === "error" && !data && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-lg p-3">
          Observability data is currently unavailable. Retrying automatically.
        </div>
      )}
      {/* Title & Subtitle */}
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight mb-1">
          Node Details
        </h1>
        <p className="text-sm text-slate-500 font-normal">
          Every compute unit backing {clusterName}, at a glance.
        </p>
      </div>

      <ClusterHealthSummary nodes={allNodes} lastUpdated={lastUpdated} />

      {/* Node cards grid */}
      {allNodes.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {allNodes.map((node) => (
              <NodeCard key={node.nodeId} node={node} />
            ))}
          </div>
        ) : (
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-500">
            {NO_RUNTIME_DATA_MESSAGE}
          </div>
        )}
    </div>
  );
}
