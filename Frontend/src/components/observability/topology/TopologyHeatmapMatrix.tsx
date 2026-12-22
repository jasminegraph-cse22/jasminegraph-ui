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

import React, { useMemo, useState } from "react";
import { Select, Tooltip } from "antd";
import { CloseOutlined } from "@ant-design/icons";
import { INetworkLinkMetric, INodeMetric } from "@/types/observability-types";
import StatusBadge from "../StatusBadge";
import { getNodeGroupKey, NodeGroupByMode } from "./TopologyNodeGroupList";
import {
  EdgeMetricDisplayMode,
  formatBytesRate,
  formatEdgeMetricLabel,
  formatPps,
} from "./topology-utils";

export type HeatmapSortBy = "bandwidth" | "utilization" | "status" | "name";

interface TopologyHeatmapMatrixProps {
  masterNodes: INodeMetric[];
  workerNodes: INodeMetric[];
  links: INetworkLinkMetric[];
  groupBy: NodeGroupByMode;
  edgeMetricMode: EdgeMetricDisplayMode;
  searchQuery: string;
}

const SORT_OPTIONS: { value: HeatmapSortBy; label: string }[] = [
  { value: "bandwidth", label: "Sort: Highest Bandwidth" },
  { value: "utilization", label: "Sort: Highest Utilization" },
  { value: "status", label: "Sort: Degraded / Down First" },
  { value: "name", label: "Sort: Node Name" },
];

function getStatusRank(status?: string): number {
  if (status === "Down") return 0;
  if (status === "Degraded") return 1;
  return 2;
}

function getHeatCellClasses(
  link: INetworkLinkMetric | undefined,
  targetDown: boolean
): { bg: string; border: string; text: string } {
  if (!link) {
    return {
      bg: "bg-slate-50/70",
      border: "border-slate-100",
      text: "text-slate-300",
    };
  }
  if (targetDown) {
    return {
      bg: "bg-slate-100 hover:bg-slate-200/70",
      border: "border-slate-300 border-dashed",
      text: "text-slate-500",
    };
  }
  const util = link.utilizationPercent || 0;
  if (util > 85) {
    return {
      bg: "bg-orange-100 hover:bg-orange-200/80",
      border: "border-orange-300",
      text: "text-orange-900",
    };
  }
  if (util >= 65) {
    return {
      bg: "bg-amber-100 hover:bg-amber-200/80",
      border: "border-amber-300",
      text: "text-amber-900",
    };
  }
  if (link.usedBandwidthMbps > 0 || (link.bytesPerSec ?? 0) > 0) {
    return {
      bg: "bg-emerald-50 hover:bg-emerald-100",
      border: "border-emerald-200",
      text: "text-emerald-800",
    };
  }
  return {
    bg: "bg-slate-50 hover:bg-slate-100",
    border: "border-slate-200",
    text: "text-slate-500",
  };
}

export default function TopologyHeatmapMatrix({
  masterNodes,
  workerNodes,
  links,
  groupBy,
  edgeMetricMode,
  searchQuery,
}: TopologyHeatmapMatrixProps) {
  const [sortBy, setSortBy] = useState<HeatmapSortBy>("bandwidth");
  const [selectedLink, setSelectedLink] = useState<INetworkLinkMetric | null>(null);

  const allNodesMap = useMemo(() => {
    const map = new Map<string, INodeMetric>();
    masterNodes.forEach((n) => map.set(n.nodeId, n));
    workerNodes.forEach((n) => map.set(n.nodeId, n));
    return map;
  }, [masterNodes, workerNodes]);

  // Build quick lookup: sourceId -> targetId -> link (and undirected fallback)
  const linkLookup = useMemo(() => {
    const map = new Map<string, INetworkLinkMetric>();
    links.forEach((l) => {
      map.set(`${l.source}::${l.target}`, l);
      if (!map.has(`${l.target}::${l.source}`)) {
        map.set(`${l.target}::${l.source}`, l);
      }
    });
    return map;
  }, [links]);

  // Columns = master nodes (or unique link sources if no masters discovered)
  const columnNodes = useMemo<INodeMetric[]>(() => {
    if (masterNodes.length > 0) return masterNodes;
    const seen = new Set<string>();
    const derived: INodeMetric[] = [];
    links.forEach((l) => {
      if (!seen.has(l.source)) {
        seen.add(l.source);
        const existing = allNodesMap.get(l.source);
        if (existing) derived.push(existing);
      }
    });
    return derived;
  }, [masterNodes, links, allNodesMap]);

  // Rows = filtered & sorted worker nodes (or all non-column nodes)
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const columnIds = new Set(columnNodes.map((c) => c.nodeId));
    const baseRows =
      workerNodes.length > 0
        ? workerNodes
        : Array.from(allNodesMap.values()).filter((n) => !columnIds.has(n.nodeId));

    const matched = q
      ? baseRows.filter((n) => {
          const groupLabel = groupBy !== "none" ? getNodeGroupKey(n, groupBy).toLowerCase() : "";
          return (
            n.nodeId.toLowerCase().includes(q) ||
            (n.ipAddress || "").toLowerCase().includes(q) ||
            (n.hostName || "").toLowerCase().includes(q) ||
            groupLabel.includes(q)
          );
        })
      : baseRows;

    const getRowPeakLink = (nodeId: string): { bw: number; util: number } => {
      let maxBw = 0;
      let maxUtil = 0;
      columnNodes.forEach((col) => {
        const l = linkLookup.get(`${col.nodeId}::${nodeId}`);
        if (l) {
          if (l.usedBandwidthMbps > maxBw) maxBw = l.usedBandwidthMbps;
          if (l.utilizationPercent > maxUtil) maxUtil = l.utilizationPercent;
        }
      });
      return { bw: maxBw, util: maxUtil };
    };

    return [...matched].sort((a, b) => {
      if (sortBy === "name") {
        return a.nodeId.localeCompare(b.nodeId);
      }
      if (sortBy === "status") {
        const diff = getStatusRank(a.status) - getStatusRank(b.status);
        if (diff !== 0) return diff;
        return a.nodeId.localeCompare(b.nodeId);
      }
      const peakA = getRowPeakLink(a.nodeId);
      const peakB = getRowPeakLink(b.nodeId);
      if (sortBy === "utilization") {
        if (peakB.util !== peakA.util) return peakB.util - peakA.util;
        return peakB.bw - peakA.bw;
      }
      if (peakB.bw !== peakA.bw) return peakB.bw - peakA.bw;
      return a.nodeId.localeCompare(b.nodeId);
    });
  }, [workerNodes, columnNodes, allNodesMap, searchQuery, groupBy, sortBy, linkLookup]);

  // Group rows if groupBy !== "none"
  const groupedSections = useMemo(() => {
    if (groupBy === "none") {
      return [{ groupKey: "All Workers", nodes: filteredRows }];
    }
    const groups = new Map<string, INodeMetric[]>();
    filteredRows.forEach((node) => {
      const key = getNodeGroupKey(node, groupBy);
      const arr = groups.get(key) || [];
      arr.push(node);
      groups.set(key, arr);
    });
    return Array.from(groups.entries()).map(([groupKey, nodes]) => ({ groupKey, nodes }));
  }, [filteredRows, groupBy]);

  // Summary metrics across visible links
  const matrixSummary = useMemo(() => {
    const totalMbps = links.reduce((sum, l) => sum + (l.usedBandwidthMbps || 0), 0);
    const totalBytes = links.reduce((sum, l) => sum + (l.bytesPerSec || 0), 0);
    const peakUtil = links.reduce((max, l) => Math.max(max, l.utilizationPercent || 0), 0);
    return {
      linkCount: links.length,
      totalMbps,
      totalBytes,
      peakUtil,
    };
  }, [links]);

  if (columnNodes.length === 0 || filteredRows.length === 0) {
    return (
      <div className="h-[320px] rounded-lg border border-dashed border-slate-200 bg-slate-50/50 flex flex-col items-center justify-center text-slate-400 text-sm">
        <span>
          {searchQuery.trim()
            ? `No workers matching "${searchQuery}" in the bandwidth matrix.`
            : "No master-to-worker links available to display in the bandwidth matrix."}
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Matrix Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 rounded-md bg-slate-50 border border-slate-200/80 text-xs">
        <div className="flex flex-wrap items-center gap-4 text-slate-600">
          <span>
            <strong className="text-slate-800">{filteredRows.length}</strong> workers ×{" "}
            <strong className="text-slate-800">{columnNodes.length}</strong>{" "}
            {columnNodes.length === 1 ? "master" : "masters"}
          </span>
          <span className="text-slate-300">|</span>
          <span>
            Total Throughput:{" "}
            <strong className="font-mono text-slate-800">
              {matrixSummary.totalMbps.toFixed(2)} Mbps
            </strong>{" "}
            <span className="text-slate-400">({formatBytesRate(matrixSummary.totalBytes)})</span>
          </span>
          <span className="text-slate-300">|</span>
          <span>
            Peak Utilization:{" "}
            <strong className="font-mono text-slate-800">
              {matrixSummary.peakUtil.toFixed(1)}%
            </strong>
          </span>
        </div>

        <Select<HeatmapSortBy>
          size="small"
          value={sortBy}
          onChange={(val) => setSortBy(val)}
          options={SORT_OPTIONS}
          className="w-[196px]"
        />
      </div>

      {/* Scrollable Heatmap Grid */}
      <div className="relative overflow-x-auto max-h-[460px] overflow-y-auto rounded-lg border border-slate-200">
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
            <tr>
              <th className="text-left px-3 py-2.5 font-semibold text-slate-600 min-w-[230px] border-r border-slate-200">
                Worker Node
              </th>
              <th className="text-left px-3 py-2.5 font-semibold text-slate-600 min-w-[96px] border-r border-slate-200">
                Status
              </th>
              <th className="text-left px-3 py-2.5 font-semibold text-slate-600 min-w-[115px] border-r border-slate-200">
                Host
              </th>
              {columnNodes.map((col) => (
                <th
                  key={col.nodeId}
                  className="text-center px-3 py-2.5 font-semibold text-blue-800 min-w-[155px] border-r border-slate-200 last:border-r-0"
                >
                  <div className="font-mono text-[11px] truncate max-w-[180px] mx-auto" title={col.nodeId}>
                    {col.nodeId}
                  </div>
                  <div className="text-[10px] font-normal text-slate-400 font-mono">
                    {col.ipAddress || "Master"}
                  </div>
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {groupedSections.map((section) => (
              <React.Fragment key={section.groupKey}>
                {groupBy !== "none" && (
                  <tr className="bg-slate-100/80 border-y border-slate-200">
                    <td
                      colSpan={3 + columnNodes.length}
                      className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-600"
                    >
                      {section.groupKey}{" "}
                      <span className="font-normal text-slate-400">
                        ({section.nodes.length} {section.nodes.length === 1 ? "node" : "nodes"})
                      </span>
                    </td>
                  </tr>
                )}

                {section.nodes.map((worker) => {
                  const isDown = worker.status === "Down";
                  return (
                    <tr
                      key={worker.nodeId}
                      className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50/40"
                    >
                      <td className="px-3 py-2 border-r border-slate-100">
                        <div className="font-mono font-medium text-slate-800 truncate max-w-[220px]" title={worker.nodeId}>
                          {worker.nodeId}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {worker.ipAddress || "—"} · CPU {Math.round(worker.cpuPercent || 0)}% · MEM{" "}
                          {Math.round(worker.memoryPercent || 0)}%
                        </div>
                      </td>

                      <td className="px-3 py-2 border-r border-slate-100">
                        <StatusBadge status={worker.status} />
                      </td>

                      <td className="px-3 py-2 border-r border-slate-100 font-mono text-[11px] text-slate-500">
                        {worker.hostName || "—"}
                      </td>

                      {columnNodes.map((col) => {
                        const link = linkLookup.get(`${col.nodeId}::${worker.nodeId}`);
                        const style = getHeatCellClasses(link, isDown);
                        const isSelected = selectedLink && link && selectedLink.id === link.id;

                        return (
                          <td
                            key={`${col.nodeId}-${worker.nodeId}`}
                            className="p-1.5 border-r border-slate-100 last:border-r-0 text-center align-middle"
                          >
                            {link ? (
                              <Tooltip
                                title={
                                  <div className="text-[11px] space-y-0.5">
                                    <div className="font-mono font-semibold">
                                      {link.source} → {link.target}
                                    </div>
                                    <div>
                                      Bandwidth: {link.usedBandwidthMbps.toFixed(2)} /{" "}
                                      {link.capacityBandwidthMbps} Mbps ({link.utilizationPercent.toFixed(1)}%)
                                    </div>
                                    <div>
                                      Transfer:{" "}
                                      {link.bytesPerSecFormatted ||
                                        formatBytesRate(link.bytesPerSec || 0)}{" "}
                                      (RX {formatBytesRate(link.rxBytesPerSec || 0)} · TX{" "}
                                      {formatBytesRate(link.txBytesPerSec || 0)})
                                    </div>
                                    <div>
                                      Packets:{" "}
                                      {link.packetsPerSecFormatted || formatPps(link.packetsPerSec)}
                                    </div>
                                  </div>
                                }
                              >
                                <button
                                  type="button"
                                  onClick={() => setSelectedLink(link)}
                                  className={`w-full px-2 py-1.5 rounded border text-center transition-all cursor-pointer ${style.bg} ${style.border} ${style.text} ${
                                    isSelected ? "ring-2 ring-blue-500 ring-offset-1" : ""
                                  }`}
                                >
                                  <div className="font-mono font-semibold text-[11px] leading-tight">
                                    {formatEdgeMetricLabel(link, edgeMetricMode)}
                                  </div>
                                  <div className="text-[10px] opacity-75 font-mono mt-0.5">
                                    {link.utilizationPercent.toFixed(1)}% ·{" "}
                                    {link.packetsPerSecFormatted || formatPps(link.packetsPerSec)}
                                  </div>
                                </button>
                              </Tooltip>
                            ) : (
                              <div
                                className={`w-full px-2 py-2 rounded border ${style.bg} ${style.border} ${style.text} font-mono text-[11px]`}
                              >
                                —
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {/* Selected Link Detail Drawer */}
      {selectedLink && (
        <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
          <div className="space-y-1">
            <div className="font-mono font-semibold text-slate-800">
              {selectedLink.source} ↔ {selectedLink.target}
            </div>
            <div className="flex flex-wrap items-center gap-4 text-slate-600">
              <span>
                Bandwidth:{" "}
                <strong className="font-mono text-slate-900">
                  {selectedLink.usedBandwidthMbps.toFixed(2)} / {selectedLink.capacityBandwidthMbps} Mbps
                </strong>{" "}
                ({selectedLink.utilizationPercent.toFixed(1)}%)
              </span>
              <span>
                Transfer Rate:{" "}
                <strong className="font-mono text-slate-900">
                  {selectedLink.bytesPerSecFormatted ||
                    formatBytesRate(selectedLink.bytesPerSec || 0)}
                </strong>{" "}
                <span className="text-slate-400">
                  (RX {formatBytesRate(selectedLink.rxBytesPerSec || 0)} · TX{" "}
                  {formatBytesRate(selectedLink.txBytesPerSec || 0)})
                </span>
              </span>
              <span>
                Packet Rate:{" "}
                <strong className="font-mono text-slate-900">
                  {selectedLink.packetsPerSecFormatted || formatPps(selectedLink.packetsPerSec)}
                </strong>
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSelectedLink(null)}
            className="text-slate-400 hover:text-slate-700 p-1"
            aria-label="Close link inspector"
          >
            <CloseOutlined />
          </button>
        </div>
      )}
    </div>
  );
}
