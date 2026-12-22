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

import React, { useState } from "react";
import { Input, Select } from "antd";
import {
  CompressOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import { INetworkLinkMetric, INodeMetric } from "@/types/observability-types";
import { NodeGroupByMode } from "./topology/TopologyNodeGroupList";
import VisTopologyCanvas from "./topology/VisTopologyCanvas";
import { EdgeMetricDisplayMode, TopologyLayoutMode } from "./topology/topology-utils";

interface NetworkTopologyGraphProps {
  masterNodes: INodeMetric[];
  workerNodes: INodeMetric[];
  links: INetworkLinkMetric[];
  groupBy?: NodeGroupByMode;
  layoutMode?: TopologyLayoutMode;
}

const EDGE_METRIC_OPTIONS: { value: EdgeMetricDisplayMode; label: string }[] = [
  { value: "combined", label: "Mbps + MB/s" },
  { value: "mbps", label: "Bandwidth (Mbps)" },
  { value: "bytes", label: "Transfer Rate (MB/s)" },
  { value: "pps", label: "Packet Rate (pkt/s)" },
];

export default function NetworkTopologyGraph({
  masterNodes,
  workerNodes,
  links,
  groupBy = "none",
  layoutMode = "force",
}: NetworkTopologyGraphProps) {
  const [edgeMetricMode, setEdgeMetricMode] = useState<EdgeMetricDisplayMode>("combined");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [physicsEnabled, setPhysicsEnabled] = useState<boolean>(true);
  const [fitTrigger, setFitTrigger] = useState<number>(0);

  const hasNodes = masterNodes.length > 0 || workerNodes.length > 0;
  const isForceLayout = layoutMode === "force";

  return (
    <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-xs space-y-4">
      {/* Topology Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Edge Label
            </span>
            <Select<EdgeMetricDisplayMode>
              size="small"
              value={edgeMetricMode}
              onChange={(val) => setEdgeMetricMode(val)}
              options={EDGE_METRIC_OPTIONS}
              className="w-[168px]"
            />
          </div>

          <Input
            size="small"
            allowClear
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            prefix={<SearchOutlined className="text-slate-400" />}
            placeholder="Find node, IP, or host..."
            className="w-[210px]"
          />
        </div>

        <div className="flex items-center gap-2">
          {isForceLayout && (
            <button
              type="button"
              onClick={() => setPhysicsEnabled((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                physicsEnabled
                  ? "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  : "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100"
              }`}
              title={physicsEnabled ? "Freeze force simulation" : "Resume force simulation"}
            >
              {physicsEnabled ? (
                <>
                  <PauseCircleOutlined />
                  <span>Freeze Layout</span>
                </>
              ) : (
                <>
                  <PlayCircleOutlined />
                  <span>Resume Physics</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setFitTrigger((prev) => prev + 1)}
            disabled={!hasNodes}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 disabled:opacity-40 transition-colors"
            title="Fit all nodes to canvas"
          >
            <CompressOutlined />
            <span>Fit View</span>
          </button>
        </div>
      </div>

      {/* Interactive vis-network Canvas */}
      {hasNodes ? (
        <VisTopologyCanvas
          masterNodes={masterNodes}
          workerNodes={workerNodes}
          links={links}
          groupBy={groupBy}
          layoutMode={layoutMode}
          edgeMetricMode={edgeMetricMode}
          searchQuery={searchQuery}
          physicsEnabled={physicsEnabled}
          fitTrigger={fitTrigger}
        />
      ) : (
        <div className="h-[320px] rounded-lg border border-dashed border-slate-200 bg-slate-50/50 flex flex-col items-center justify-center text-slate-400 text-sm">
          <span>No master or worker nodes discovered for this cluster yet.</span>
        </div>
      )}

      {/* Legend & Interaction Note Footer */}
      <div className="flex flex-wrap items-center justify-between pt-3 border-t border-slate-100 text-xs text-slate-500 gap-2">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            <span>&lt;65% normal</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
            <span>65–85% elevated</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-orange-600" />
            <span>&gt;85% saturated</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
            <span>0 Mbps / node down</span>
          </div>
        </div>

        <div className="text-slate-400 italic font-normal">
          Drag to pan · Scroll to zoom · Click node/link to inspect · Line width ∝ bandwidth
        </div>
      </div>
    </div>
  );
}
