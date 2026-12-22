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

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DataSet, Network } from "vis-network/standalone";
import type { NodeOptions, Options } from "vis-network/standalone";
import "vis-network/styles/vis-network.css";
import { CloseOutlined } from "@ant-design/icons";
import { INetworkLinkMetric, INodeMetric } from "@/types/observability-types";
import StatusBadge from "../StatusBadge";
import { getNodeGroupKey, NodeGroupByMode } from "./TopologyNodeGroupList";
import {
  buildGroupMap,
  computeTopologyCoordinates,
  createClusterSvgDataUri,
  createNodeSvgDataUri,
  drawRoundedRect,
  EdgeMetricDisplayMode,
  formatBytesRate,
  formatEdgeMetricLabel,
  formatPps,
  getUtilizationStyle,
  GROUP_PALETTE,
  TopologyLayoutMode,
} from "./topology-utils";

interface IVisNodeItem {
  id: string;
  shape: "image";
  image: string;
  size: number;
  x?: number;
  y?: number;
  fixed?: boolean | { x: boolean; y: boolean };
  level?: number;
  groupKey: string;
  rawNode: INodeMetric;
}

interface IVisEdgeItem {
  id: string;
  from: string;
  to: string;
  label: string;
  width: number;
  dashes: boolean;
  color: { color: string; highlight: string; hover: string };
  font: {
    size: number;
    face: string;
    color: string;
    background: string;
    strokeWidth: number;
    strokeColor: string;
    align: string;
  };
  smooth:
    | { enabled: boolean; type: string; forceDirection?: string; roundness: number }
    | boolean;
  rawLink: INetworkLinkMetric;
}

type InspectorSelection =
  | { kind: "node"; node: INodeMetric }
  | { kind: "link"; link: INetworkLinkMetric }
  | { kind: "cluster"; groupKey: string; count: number };

export interface VisTopologyCanvasProps {
  masterNodes: INodeMetric[];
  workerNodes: INodeMetric[];
  links: INetworkLinkMetric[];
  groupBy: NodeGroupByMode;
  layoutMode?: TopologyLayoutMode;
  edgeMetricMode: EdgeMetricDisplayMode;
  searchQuery: string;
  physicsEnabled: boolean;
  fitTrigger: number;
  zoomPercent?: number;
  onZoomChange?: (zoomPercent: number) => void;
}

export default function VisTopologyCanvas({
  masterNodes,
  workerNodes,
  links,
  groupBy,
  layoutMode = "force",
  edgeMetricMode,
  searchQuery,
  physicsEnabled,
  fitTrigger,
  zoomPercent = 100,
  onZoomChange,
}: VisTopologyCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const networkRef = useRef<Network | null>(null);
  const nodesDSRef = useRef<DataSet<IVisNodeItem> | null>(null);
  const edgesDSRef = useRef<DataSet<IVisEdgeItem> | null>(null);
  const lastSyncedZoomRef = useRef<number>(zoomPercent);
  const onZoomChangeRef = useRef(onZoomChange);
  onZoomChangeRef.current = onZoomChange;

  const [collapsedGroups, setCollapsedGroups] = useState<string[]>([]);
  const [selection, setSelection] = useState<InspectorSelection | null>(null);

  const allNodes = useMemo(
    () => [...masterNodes, ...workerNodes],
    [masterNodes, workerNodes]
  );

  const nodeStatusMap = useMemo(() => {
    const map = new Map<string, INodeMetric>();
    allNodes.forEach((n) => map.set(n.nodeId, n));
    return map;
  }, [allNodes]);

  const { groups: groupMap, palettes: groupPalettes } = useMemo(
    () => buildGroupMap(masterNodes, workerNodes, groupBy),
    [masterNodes, workerNodes, groupBy]
  );

  const collapsibleGroupEntries = useMemo(
    () => Array.from(groupMap.entries()).filter(([k]) => k !== "Master"),
    [groupMap]
  );

  // Structural signature: only rebuild the vis-network instance when topology membership/layout changes
  const topologySignature = useMemo(() => {
    const nIds = allNodes.map((n) => n.nodeId).join(",");
    const lIds = links.map((l) => `${l.id}:${l.source}->${l.target}`).join(",");
    return `${nIds}|${lIds}|${groupBy}|${layoutMode}`;
  }, [allNodes, links, groupBy, layoutMode]);

  const collapsedSetRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    collapsedSetRef.current = new Set(collapsedGroups);
  }, [collapsedGroups]);

  // Reset collapsed groups whenever grouping dimension or layout mode changes
  useEffect(() => {
    setCollapsedGroups([]);
    setSelection(null);
  }, [groupBy, layoutMode]);

  const clusterGroupOnNetwork = useCallback(
    (net: Network, gKey: string) => {
      const gNodes = groupMap.get(gKey);
      if (!gNodes || gNodes.length === 0) return;
      const palette = groupPalettes.get(gKey) || GROUP_PALETTE[0];
      const memberIds = new Set(gNodes.map((n) => n.nodeId));
      const avgCpu = Math.round(
        gNodes.reduce((sum, n) => sum + (n.cpuPercent || 0), 0) / gNodes.length
      );
      const totalMbps = links
        .filter((l) => memberIds.has(l.target) || memberIds.has(l.source))
        .reduce((sum, l) => sum + (l.usedBandwidthMbps || 0), 0);

      const clusterNodeProperties: NodeOptions & {
        id: string;
        allowSingleNodeCluster: boolean;
      } = {
        id: `cluster:${gKey}`,
        shape: "image",
        image: createClusterSvgDataUri(gKey, gNodes.length, avgCpu, totalMbps, palette),
        size: 40,
        allowSingleNodeCluster: true,
      };

      net.cluster({
        joinCondition: (nodeOptions: IVisNodeItem) =>
          nodeOptions.groupKey === gKey && nodeOptions.rawNode?.role !== "Master",
        clusterNodeProperties,
        processProperties: (clusterOptions: Record<string, unknown>, childNodes: unknown[]) => ({
          ...clusterOptions,
          mass: Math.max(1.5, childNodes.length * 0.5),
        }),
      });
    },
    [groupMap, groupPalettes, links]
  );

  const toggleGroupCluster = useCallback(
    (gKey: string) => {
      const net = networkRef.current;
      if (!net || groupBy === "none") return;
      const clusterId = `cluster:${gKey}`;
      setCollapsedGroups((prev) => {
        if (prev.includes(gKey)) {
          if (net.isCluster(clusterId)) {
            net.openCluster(clusterId);
          }
          return prev.filter((k) => k !== gKey);
        }
        clusterGroupOnNetwork(net, gKey);
        return [...prev, gKey];
      });
      setSelection(null);
    },
    [groupBy, clusterGroupOnNetwork]
  );

  const collapseAllGroups = useCallback(() => {
    const net = networkRef.current;
    if (!net || groupBy === "none") return;
    const nextCollapsed: string[] = [];
    collapsibleGroupEntries.forEach(([gKey]) => {
      const cid = `cluster:${gKey}`;
      if (!net.isCluster(cid)) {
        clusterGroupOnNetwork(net, gKey);
      }
      nextCollapsed.push(gKey);
    });
    setCollapsedGroups(nextCollapsed);
    setSelection(null);
  }, [groupBy, collapsibleGroupEntries, clusterGroupOnNetwork]);

  const expandAllGroups = useCallback(() => {
    const net = networkRef.current;
    if (!net) return;
    collapsedGroups.forEach((gKey) => {
      const cid = `cluster:${gKey}`;
      if (net.isCluster(cid)) {
        net.openCluster(cid);
      }
    });
    setCollapsedGroups([]);
    setSelection(null);
  }, [collapsedGroups]);

  // Build / rebuild vis-network when structure, groupBy, or layoutMode changes
  useEffect(() => {
    if (!containerRef.current || allNodes.length === 0) return;

    const coords = computeTopologyCoordinates(
      masterNodes,
      workerNodes,
      groupBy,
      layoutMode
    );
    const q = searchQuery.trim().toLowerCase();
    const isRadialStar = layoutMode === "radial-star";
    const isTree = layoutMode === "hierarchical-tree";

    const visNodes: IVisNodeItem[] = allNodes.map((n, idx) => {
      const shortLabel =
        n.role === "Master"
          ? `M${masterNodes.findIndex((m) => m.nodeId === n.nodeId)}`
          : `W${Math.max(0, workerNodes.findIndex((w) => w.nodeId === n.nodeId))}`;
      const pos = coords.get(n.nodeId) || { x: idx * 80, y: 0 };
      const matched =
        q.length > 0 &&
        (n.nodeId.toLowerCase().includes(q) ||
          (n.hostName || "").toLowerCase().includes(q) ||
          n.ipAddress.toLowerCase().includes(q));

      return {
        id: n.nodeId,
        shape: "image",
        image: createNodeSvgDataUri(n, shortLabel, matched),
        size: n.role === "Master" ? 36 : 31,
        x: pos.x,
        y: pos.y,
        fixed: isRadialStar ? { x: true, y: true } : false,
        level: isTree ? (n.role === "Master" ? 0 : 1) : undefined,
        groupKey: getNodeGroupKey(n, groupBy),
        rawNode: n,
      };
    });

    const visEdges: IVisEdgeItem[] = links.map((link) => {
      const srcDown = nodeStatusMap.get(link.source)?.status === "Down";
      const tgtDown = nodeStatusMap.get(link.target)?.status === "Down";
      const isDown = srcDown || tgtDown;
      const st = getUtilizationStyle(link.utilizationPercent, isDown);

      return {
        id: link.id,
        from: link.source,
        to: link.target,
        label: formatEdgeMetricLabel(link, edgeMetricMode, isDown),
        width: st.width,
        dashes: st.dashes,
        color: { color: st.color, highlight: "#2563eb", hover: "#2563eb" },
        font: {
          size: 10,
          face: "monospace",
          color: st.text,
          background: "#ffffff",
          strokeWidth: 3,
          strokeColor: "#ffffff",
          align: "horizontal",
        },
        smooth: isTree
          ? { enabled: true, type: "cubicBezier", forceDirection: "vertical", roundness: 0.4 }
          : { enabled: true, type: "continuous", roundness: 0.15 },
        rawLink: link,
      };
    });

    const nodesDS = new DataSet<IVisNodeItem>(visNodes);
    const edgesDS = new DataSet<IVisEdgeItem>(visEdges);
    nodesDSRef.current = nodesDS;
    edgesDSRef.current = edgesDS;

    const options: Options = {
      autoResize: true,
      interaction: {
        hover: true,
        tooltipDelay: 120,
        navigationButtons: false,
        keyboard: false,
        zoomView: false,
      },
      layout: isTree
        ? {
            hierarchical: {
              enabled: true,
              direction: "UD",
              sortMethod: "directed",
              levelSeparation: 190,
              nodeSpacing: 165,
            },
          }
        : { improvedLayout: true, hierarchical: false },
      physics:
        isTree || isRadialStar
          ? { enabled: false }
          : {
              enabled: physicsEnabled,
              solver: "forceAtlas2Based",
              forceAtlas2Based: {
                gravitationalConstant: -140,
                centralGravity: 0.008,
                springLength: groupBy === "none" ? 195 : 240,
                springConstant: 0.035,
                damping: 0.55,
                avoidOverlap: 0.95,
              },
              stabilization: { enabled: true, iterations: 160, fit: true },
            },
    };

    const net = new Network(containerRef.current, { nodes: nodesDS, edges: edgesDS }, options);
    networkRef.current = net;

    // Draw labeled compound group bounding boxes behind visible grouped nodes
    net.on("beforeDrawing", (ctx: CanvasRenderingContext2D) => {
      if (groupBy === "none") return;
      groupMap.forEach((gNodes, gKey) => {
        if (collapsedSetRef.current.has(gKey)) return;
        const visibleIds = gNodes
          .map((n) => n.nodeId)
          .filter((id) => Boolean((net as unknown as { body: { nodes: Record<string, unknown> } }).body.nodes[id]));
        if (visibleIds.length === 0) return;

        const positions = net.getPositions(visibleIds);
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        visibleIds.forEach((id) => {
          const p = positions[id];
          if (!p) return;
          minX = Math.min(minX, p.x);
          maxX = Math.max(maxX, p.x);
          minY = Math.min(minY, p.y);
          maxY = Math.max(maxY, p.y);
        });
        if (!Number.isFinite(minX)) return;

        const padX = 88;
        const padTop = 68;
        const padBottom = 58;
        const rx = minX - padX;
        const ry = minY - padTop;
        const rw = maxX - minX + padX * 2;
        const rh = maxY - minY + padTop + padBottom;
        const palette = groupPalettes.get(gKey) || GROUP_PALETTE[0];

        ctx.save();
        ctx.beginPath();
        drawRoundedRect(ctx, rx, ry, rw, rh, 16);
        ctx.fillStyle = palette.bg;
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = palette.border;
        ctx.stroke();
        ctx.setLineDash([]);

        const labelText = `${groupBy.toUpperCase()}: ${gKey} (${visibleIds.length})`;
        ctx.font = "600 12px ui-monospace, SFMono-Regular, Menlo, monospace";
        const textW = ctx.measureText(labelText).width;
        ctx.beginPath();
        drawRoundedRect(ctx, rx + 12, ry + 10, textW + 20, 23, 7);
        ctx.fillStyle = palette.headerBg;
        ctx.fill();
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.fillStyle = palette.accent;
        ctx.fillText(labelText, rx + 22, ry + 25.5);
        ctx.restore();
      });
    });

    net.on("click", (params: { nodes: string[]; edges: string[] }) => {
      if (params.nodes.length > 0) {
        const nodeId = params.nodes[0];
        if (net.isCluster(nodeId)) {
          const gKey = String(nodeId).replace(/^cluster:/, "");
          setSelection({
            kind: "cluster",
            groupKey: gKey,
            count: groupMap.get(gKey)?.length ?? 0,
          });
          return;
        }
        const item = nodesDS.get(nodeId);
        if (item?.rawNode) {
          setSelection({ kind: "node", node: item.rawNode });
        }
      } else if (params.edges.length > 0) {
        const edgeItem = edgesDS.get(params.edges[0]);
        if (edgeItem?.rawLink) {
          setSelection({ kind: "link", link: edgeItem.rawLink });
        }
      } else {
        setSelection(null);
      }
    });

    net.on("doubleClick", (params: { nodes: string[] }) => {
      if (params.nodes.length === 1 && net.isCluster(params.nodes[0])) {
        const gKey = String(params.nodes[0]).replace(/^cluster:/, "");
        toggleGroupCluster(gKey);
      }
    });

    const syncScaleFromNetwork = () => {
      if (networkRef.current !== net) return;
      const rawPct = Math.round(net.getScale() * 100);
      const clamped = Math.min(250, Math.max(20, rawPct));
      lastSyncedZoomRef.current = clamped;
      onZoomChangeRef.current?.(clamped);
    };

    net.on("animationFinished", syncScaleFromNetwork);
    net.on("stabilizationIterationsDone", () => {
      setTimeout(syncScaleFromNetwork, 50);
    });

    const fitTimer = setTimeout(() => {
      if (networkRef.current === net) {
        net.fit({ animation: { duration: 300, easingFunction: "easeInOutQuad" } });
      }
    }, 80);

    return () => {
      clearTimeout(fitTimer);
      net.destroy();
      networkRef.current = null;
      nodesDSRef.current = null;
      edgesDSRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topologySignature]);

  // Smooth in-place telemetry & search highlight updates (preserves node positions on 5s poll)
  useEffect(() => {
    const nodesDS = nodesDSRef.current;
    const edgesDS = edgesDSRef.current;
    if (!nodesDS || !edgesDS) return;

    const q = searchQuery.trim().toLowerCase();
    allNodes.forEach((n) => {
      if (!nodesDS.get(n.nodeId)) return;
      const shortLabel =
        n.role === "Master"
          ? `M${masterNodes.findIndex((m) => m.nodeId === n.nodeId)}`
          : `W${Math.max(0, workerNodes.findIndex((w) => w.nodeId === n.nodeId))}`;
      const matched =
        q.length > 0 &&
        (n.nodeId.toLowerCase().includes(q) ||
          (n.hostName || "").toLowerCase().includes(q) ||
          n.ipAddress.toLowerCase().includes(q));
      nodesDS.update({
        id: n.nodeId,
        image: createNodeSvgDataUri(n, shortLabel, matched),
        rawNode: n,
      });
    });

    links.forEach((link) => {
      if (!edgesDS.get(link.id)) return;
      const srcDown = nodeStatusMap.get(link.source)?.status === "Down";
      const tgtDown = nodeStatusMap.get(link.target)?.status === "Down";
      const isDown = srcDown || tgtDown;
      const st = getUtilizationStyle(link.utilizationPercent, isDown);
      edgesDS.update({
        id: link.id,
        label: formatEdgeMetricLabel(link, edgeMetricMode, isDown),
        width: st.width,
        dashes: st.dashes,
        color: { color: st.color, highlight: "#2563eb", hover: "#2563eb" },
        font: {
          size: 10,
          face: "monospace",
          color: st.text,
          background: "#ffffff",
          strokeWidth: 3,
          strokeColor: "#ffffff",
          align: "horizontal",
        },
        rawLink: link,
      });
    });
  }, [allNodes, masterNodes, workerNodes, links, nodeStatusMap, edgeMetricMode, searchQuery]);

  // Toggle physics without rebuilding graph
  useEffect(() => {
    if (networkRef.current && layoutMode === "force") {
      networkRef.current.setOptions({ physics: { enabled: physicsEnabled } });
    }
  }, [physicsEnabled, layoutMode]);

  // Fit viewport when requested by toolbar button
  useEffect(() => {
    if (fitTrigger > 0 && networkRef.current) {
      networkRef.current.fit({
        animation: { duration: 350, easingFunction: "easeInOutQuad" },
      });
    }
  }, [fitTrigger]);

  // Apply slider zoom scale changes smoothly without capturing page wheel scroll
  useEffect(() => {
    const net = networkRef.current;
    if (!net) return;
    if (Math.abs(zoomPercent - lastSyncedZoomRef.current) < 1) return;
    lastSyncedZoomRef.current = zoomPercent;
    net.moveTo({ scale: zoomPercent / 100 });
  }, [zoomPercent]);

  return (
    <div>
      {/* Compound Group Chips Bar */}
      {groupBy !== "none" && collapsibleGroupEntries.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50/60 border-b border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Groups (click to collapse/expand):
            </span>
            {collapsibleGroupEntries.map(([gKey, gNodes]) => {
              const palette = groupPalettes.get(gKey) || GROUP_PALETTE[0];
              const isCollapsed = collapsedGroups.includes(gKey);
              return (
                <button
                  key={gKey}
                  type="button"
                  onClick={() => toggleGroupCluster(gKey)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs transition-all ${
                    isCollapsed
                      ? "bg-blue-50 border-blue-300 text-blue-700 font-semibold"
                      : "bg-white border-slate-200 text-slate-700 hover:border-blue-300"
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-xs"
                    style={{ backgroundColor: palette.accent }}
                  />
                  <span className="font-mono">{gKey}</span>
                  <span className="text-slate-400">({gNodes.length})</span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600">
                    {isCollapsed ? "Expand +" : "Collapse −"}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={collapseAllGroups}
              className="px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:border-slate-300 text-xs"
            >
              Collapse All
            </button>
            <button
              type="button"
              onClick={expandAllGroups}
              className="px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:border-slate-300 text-xs"
            >
              Expand All
            </button>
          </div>
        </div>
      )}

      {/* Interactive vis-network Canvas Container */}
      <div
        className="relative w-full h-[500px] bg-white"
        style={{
          backgroundImage: "radial-gradient(circle at 1px 1px, #e2e8f0 1px, transparent 0)",
          backgroundSize: "22px 22px",
        }}
      >
        <div ref={containerRef} className="w-full h-full" />

        {/* Floating Inspector Card */}
        {selection && (
          <div className="absolute top-3.5 right-3.5 w-72 bg-white/95 backdrop-blur-xs border border-slate-200 rounded-lg p-3.5 shadow-lg z-20 text-xs">
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
              <span className="font-mono font-semibold text-slate-800 truncate">
                {selection.kind === "node"
                  ? selection.node.nodeId
                  : selection.kind === "link"
                  ? `${selection.link.source} ↔ ${selection.link.target}`
                  : `Group: ${selection.groupKey}`}
              </span>
              <button
                type="button"
                onClick={() => setSelection(null)}
                className="text-slate-400 hover:text-slate-700"
                aria-label="Close inspector"
              >
                <CloseOutlined />
              </button>
            </div>

            {selection.kind === "node" && (
              <div className="space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">Role</span>
                  <span className="font-semibold text-slate-800">{selection.node.role}</span>
                </div>
                {selection.node.hostName && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Host</span>
                    <span className="font-mono text-slate-800">{selection.node.hostName}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">IP Address</span>
                  <span className="font-mono text-slate-800">{selection.node.ipAddress || "—"}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Status</span>
                  <StatusBadge status={selection.node.status} size="small" />
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">CPU / Memory</span>
                  <span className="font-mono text-slate-800">
                    {selection.node.cpuPercent}% / {selection.node.memoryPercent}%
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Restarts / Uptime</span>
                  <span className="font-mono text-slate-800">
                    {selection.node.restarts ?? 0} • {selection.node.uptime}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Node I/O</span>
                  <span className="font-mono text-slate-800">
                    ↓{formatBytesRate(selection.node.rxBytesPerSec)} ↑
                    {formatBytesRate(selection.node.txBytesPerSec)}
                  </span>
                </div>
              </div>
            )}

            {selection.kind === "link" && (
              <div className="space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">Bandwidth</span>
                  <span className="font-mono font-semibold text-slate-800">
                    {selection.link.usedBandwidthMbps} / {selection.link.capacityBandwidthMbps} Mbps
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Utilization</span>
                  <span className="font-mono font-semibold text-slate-800">
                    {selection.link.utilizationPercent}%
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Transfer Rate</span>
                  <span className="font-mono text-slate-800">
                    {selection.link.bytesPerSecFormatted ||
                      formatBytesRate(selection.link.bytesPerSec)}
                  </span>
                </div>
                {(selection.link.rxBytesPerSec !== undefined ||
                  selection.link.txBytesPerSec !== undefined) && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">RX / TX Split</span>
                    <span className="font-mono text-slate-800">
                      ↓{formatBytesRate(selection.link.rxBytesPerSec)} / ↑
                      {formatBytesRate(selection.link.txBytesPerSec)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">Packet Rate</span>
                  <span className="font-mono text-slate-800">
                    {selection.link.packetsPerSecFormatted ||
                      formatPps(selection.link.packetsPerSec)}
                  </span>
                </div>
              </div>
            )}

            {selection.kind === "cluster" && (
              <div className="space-y-2.5">
                <p className="text-slate-600">
                  {selection.count} grouped worker nodes collapsed into a single cluster super-node.
                </p>
                <button
                  type="button"
                  onClick={() => toggleGroupCluster(selection.groupKey)}
                  className="w-full py-1.5 rounded bg-blue-50 border border-blue-200 text-blue-700 font-semibold hover:bg-blue-100 transition-colors"
                >
                  Expand {selection.groupKey} Workers
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
