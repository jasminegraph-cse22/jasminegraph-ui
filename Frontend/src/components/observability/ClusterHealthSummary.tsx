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

import React, { useEffect, useState } from "react";
import { INodeMetric } from "@/types/observability-types";
import { countHealth } from "@/utils/observability";

interface ClusterHealthSummaryProps {
  nodes: INodeMetric[];
  lastUpdated: number | null;
}

function formatAgo(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s ago` : `${Math.round(s / 60)}m ago`;
}

export default function ClusterHealthSummary({ nodes, lastUpdated }: ClusterHealthSummaryProps) {
  const [now, setNow] = useState<number>(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  if (nodes.length === 0) return null;
  const c = countHealth(nodes);
  const tone =
    c.down > 0
      ? "bg-red-50 border-red-200 text-red-800"
      : c.degraded > 0
      ? "bg-amber-50 border-amber-200 text-amber-800"
      : "bg-green-50 border-green-200 text-green-800";

  return (
    <div className={`flex flex-wrap items-center justify-between gap-2 border rounded-lg px-4 py-2.5 text-sm ${tone}`}>
      <span className="font-medium">
        {c.healthy} of {c.total} nodes healthy
        {c.degraded > 0 && ` · ${c.degraded} degraded`}
        {c.down > 0 && ` · ${c.down} down`}
      </span>
      {lastUpdated && <span className="text-xs opacity-75">Updated {formatAgo(now - lastUpdated)}</span>}
    </div>
  );
}
