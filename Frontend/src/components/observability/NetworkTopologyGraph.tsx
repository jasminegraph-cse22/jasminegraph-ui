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
import { Input, Select, Slider } from "antd";
import {
  ApartmentOutlined,
  CompressOutlined,
  DeploymentUnitOutlined,
  PauseCircleOutlined,
  PlayCircleOutlined,
  SearchOutlined,
  TableOutlined,
  ZoomInOutlined,
  ZoomOutOutlined,
} from "@ant-design/icons";
import { INetworkLinkMetric, INodeMetric } from "@/types/observability-types";
import { NodeGroupByMode } from "./topology/TopologyNodeGroupList";
import TopologyHeatmapMatrix from "./topology/TopologyHeatmapMatrix";
import VisTopologyCanvas from "./topology/VisTopologyCanvas";
import { EdgeMetricDisplayMode, TopologyLayoutMode } from "./topology/topology-utils";

type TopologyViewMode = "force" | "hierarchical" | "matrix";
type HierarchicalSubMode = "radial-star" | "hierarchical-tree";

const MIN_ZOOM_PERCENT = 20;
const MAX_ZOOM_PERCENT = 250;
const ZOOM_STEP_PERCENT = 15;

interface NetworkTopologyGraphProps {
  masterNodes: INodeMetric[];
  workerNodes: INodeMetric[];
  links: INetworkLinkMetric[];
  groupBy?: NodeGroupByMode;
  hiddenDownWorkerCount?: number;
}

const EDGE_METRIC_OPTIONS: { value: EdgeMetricDisplayMode; label: string }[] = [
  { value: "combined", label: "Mbps + MB/s" },
  { value: "mbps", label: "Bandwidth (Mbps)" },
  { value: "bytes", label: "Transfer Rate (MB/s)" },
  { value: "pps", label: "Packet Rate (pkt/s)" },
];

const VIEW_MODE_OPTIONS: {
  value: TopologyViewMode;
  label: string;
  icon: React.ReactNode;
}[] = [
  { value: "force", label: "Force-Directed", icon: <DeploymentUnitOutlined /> },
  { value: "hierarchical", label: "Hierarchical / Radial", icon: <ApartmentOutlined /> },
  { value: "matrix", label: "Bandwidth Matrix", icon: <TableOutlined /> },
];

export default function NetworkTopologyGraph({
  masterNodes,
  workerNodes,
  links,
  groupBy = "none",
  hiddenDownWorkerCount = 0,
}: NetworkTopologyGraphProps) {
  const [viewMode, setViewMode] = useState<TopologyViewMode>("force");
  const [hierarchicalSubMode, setHierarchicalSubMode] =
    useState<HierarchicalSubMode>("radial-star");
  const [edgeMetricMode, setEdgeMetricMode] = useState<EdgeMetricDisplayMode>("combined");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [physicsEnabled, setPhysicsEnabled] = useState<boolean>(true);
  const [fitTrigger, setFitTrigger] = useState<number>(0);
  const [zoomPercent, setZoomPercent] = useState<number>(100);

  const hasNodes = masterNodes.length > 0 || workerNodes.length > 0;
  const isForceView = viewMode === "force";
  const isGraphView = viewMode !== "matrix";
  const activeLayoutMode: TopologyLayoutMode =
    viewMode === "force" ? "force" : hierarchicalSubMode;

  const stepZoom = (delta: number) => {
    setZoomPercent((prev) =>
      Math.min(MAX_ZOOM_PERCENT, Math.max(MIN_ZOOM_PERCENT, prev + delta))
    );
  };

  return (
    <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-xs space-y-4">
      {/* Visualization Mode Switcher Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="inline-flex items-center bg-slate-50 p-0.5 rounded-md border border-slate-200">
          {VIEW_MODE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setViewMode(opt.value)}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-xs font-medium transition-all ${
                viewMode === opt.value
                  ? "bg-white text-slate-900 font-semibold shadow-xs border border-slate-200"
                  : "text-slate-500 hover:text-slate-800 border border-transparent"
              }`}
            >
              {opt.icon}
              <span>{opt.label}</span>
            </button>
          ))}
        </div>

        {viewMode === "hierarchical" && (
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Layout
            </span>
            <div className="inline-flex items-center bg-slate-50 p-0.5 rounded-md border border-slate-200">
              <button
                type="button"
                onClick={() => setHierarchicalSubMode("radial-star")}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-all ${
                  hierarchicalSubMode === "radial-star"
                    ? "bg-white text-slate-900 font-semibold shadow-xs border border-slate-200"
                    : "text-slate-500 hover:text-slate-800 border border-transparent"
                }`}
              >
                Radial Star
              </button>
              <button
                type="button"
                onClick={() => setHierarchicalSubMode("hierarchical-tree")}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-all ${
                  hierarchicalSubMode === "hierarchical-tree"
                    ? "bg-white text-slate-900 font-semibold shadow-xs border border-slate-200"
                    : "text-slate-500 hover:text-slate-800 border border-transparent"
                }`}
              >
                Top-Down Tree
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Topology Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              {isGraphView ? "Edge Label" : "Cell Metric"}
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

        {isGraphView && (
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Smooth Zoom Slider Control (replaces wheel-scroll zoom) */}
            <div
              className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-slate-50 border border-slate-200"
              aria-label="Topology zoom control"
            >
              <button
                type="button"
                onClick={() => stepZoom(-ZOOM_STEP_PERCENT)}
                disabled={!hasNodes || zoomPercent <= MIN_ZOOM_PERCENT}
                className="text-slate-500 hover:text-slate-800 disabled:opacity-35 text-xs flex items-center"
                aria-label="Zoom out"
                title="Zoom out"
              >
                <ZoomOutOutlined />
              </button>
              <div className="w-24">
                <Slider
                  min={MIN_ZOOM_PERCENT}
                  max={MAX_ZOOM_PERCENT}
                  step={1}
                  value={zoomPercent}
                  disabled={!hasNodes}
                  onChange={(val) => setZoomPercent(val)}
                  tooltip={{ formatter: (val) => `${val}%` }}
                  className="m-0"
                />
              </div>
              <button
                type="button"
                onClick={() => stepZoom(ZOOM_STEP_PERCENT)}
                disabled={!hasNodes || zoomPercent >= MAX_ZOOM_PERCENT}
                className="text-slate-500 hover:text-slate-800 disabled:opacity-35 text-xs flex items-center"
                aria-label="Zoom in"
                title="Zoom in"
              >
                <ZoomInOutlined />
              </button>
              <span className="font-mono text-[11px] text-slate-600 w-9 text-right select-none">
                {zoomPercent}%
              </span>
            </div>

            {isForceView && (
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
        )}
      </div>

      {/* Main Visualization Viewport */}
      {!hasNodes ? (
        <div className="h-[320px] rounded-lg border border-dashed border-slate-200 bg-slate-50/50 flex flex-col items-center justify-center text-slate-400 text-sm">
          <span>
            {hiddenDownWorkerCount > 0
              ? `All ${hiddenDownWorkerCount} discovered worker nodes are down and currently hidden.`
              : "No master or worker nodes discovered for this cluster yet."}
          </span>
        </div>
      ) : viewMode === "matrix" ? (
        <TopologyHeatmapMatrix
          masterNodes={masterNodes}
          workerNodes={workerNodes}
          links={links}
          groupBy={groupBy}
          edgeMetricMode={edgeMetricMode}
          searchQuery={searchQuery}
        />
      ) : (
        <VisTopologyCanvas
          masterNodes={masterNodes}
          workerNodes={workerNodes}
          links={links}
          groupBy={groupBy}
          layoutMode={activeLayoutMode}
          edgeMetricMode={edgeMetricMode}
          searchQuery={searchQuery}
          physicsEnabled={physicsEnabled}
          fitTrigger={fitTrigger}
          zoomPercent={zoomPercent}
          onZoomChange={setZoomPercent}
        />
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
            <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
            <span>0 Mbps / node down</span>
          </div>
        </div>

        <div className="text-slate-400 italic font-normal">
          {isGraphView
            ? "Drag to pan · Use slider to zoom · Click node/link to inspect · Line width ∝ bandwidth"
            : "Click any cell to inspect full RX/TX transfer rate and bandwidth details"}
        </div>
      </div>
    </div>
  );
}
