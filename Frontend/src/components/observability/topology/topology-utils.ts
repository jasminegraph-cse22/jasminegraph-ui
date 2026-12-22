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

import { INetworkLinkMetric, INodeMetric } from "@/types/observability-types";
import { getNodeGroupKey, NodeGroupByMode } from "./TopologyNodeGroupList";

export type EdgeMetricDisplayMode = "combined" | "mbps" | "bytes" | "pps";
export type TopologyLayoutMode = "force" | "radial-star" | "hierarchical-tree";

export interface IGroupPalette {
  bg: string;
  border: string;
  accent: string;
  headerBg: string;
}

export const GROUP_PALETTE: IGroupPalette[] = [
  {
    bg: "rgba(37, 99, 235, 0.06)",
    border: "rgba(37, 99, 235, 0.38)",
    accent: "#2563eb",
    headerBg: "#eff6ff",
  },
  {
    bg: "rgba(124, 58, 237, 0.06)",
    border: "rgba(124, 58, 237, 0.38)",
    accent: "#7c3aed",
    headerBg: "#f5f3ff",
  },
  {
    bg: "rgba(13, 148, 136, 0.06)",
    border: "rgba(13, 148, 136, 0.38)",
    accent: "#0d9488",
    headerBg: "#f0fdfa",
  },
  {
    bg: "rgba(217, 119, 6, 0.06)",
    border: "rgba(217, 119, 6, 0.38)",
    accent: "#d97706",
    headerBg: "#fffbeb",
  },
  {
    bg: "rgba(225, 29, 72, 0.06)",
    border: "rgba(225, 29, 72, 0.38)",
    accent: "#e11d48",
    headerBg: "#fff1f2",
  },
];

export interface ILinkUtilizationStyle {
  color: string;
  bg: string;
  text: string;
  border: string;
  width: number;
  dashes: boolean;
}

export function formatBytesRate(bps?: number): string {
  if (!bps || !Number.isFinite(bps) || bps <= 0) return "0 B/s";
  if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
  if (bps >= 1024) return `${(bps / 1024).toFixed(1)} KB/s`;
  return `${Math.round(bps)} B/s`;
}

export function formatPps(pps?: number): string {
  if (!pps || !Number.isFinite(pps) || pps <= 0) return "0 pkt/s";
  if (pps >= 1000) return `${(pps / 1000).toFixed(1)}k pkt/s`;
  return `${Math.round(pps)} pkt/s`;
}

export function formatEdgeMetricLabel(
  link: INetworkLinkMetric,
  mode: EdgeMetricDisplayMode,
  isDown = false
): string {
  if (isDown) return "DOWN • 0 Mbps";
  const bytesLabel = link.bytesPerSecFormatted || formatBytesRate(link.bytesPerSec);
  const ppsLabel = link.packetsPerSecFormatted || formatPps(link.packetsPerSec);
  if (mode === "mbps") return `${link.usedBandwidthMbps} Mbps`;
  if (mode === "bytes") return bytesLabel;
  if (mode === "pps") return ppsLabel;
  return `${link.usedBandwidthMbps} Mbps • ${bytesLabel}`;
}

export function getUtilizationStyle(
  utilizationPercent: number,
  isDown = false
): ILinkUtilizationStyle {
  if (isDown || utilizationPercent <= 0) {
    return {
      color: "#94a3b8",
      bg: "#f1f5f9",
      text: "#475569",
      border: "#cbd5e1",
      width: 1.8,
      dashes: true,
    };
  }
  if (utilizationPercent > 85) {
    return {
      color: "#ea580c",
      bg: "#fff7ed",
      text: "#c2410c",
      border: "#fdba74",
      width: 4.5,
      dashes: false,
    };
  }
  if (utilizationPercent >= 65) {
    return {
      color: "#eab308",
      bg: "#fefce8",
      text: "#a16207",
      border: "#fde047",
      width: 3.2,
      dashes: false,
    };
  }
  return {
    color: "#22c55e",
    bg: "#f0fdf4",
    text: "#15803d",
    border: "#86efac",
    width: 2.2,
    dashes: false,
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function createNodeSvgDataUri(
  node: INodeMetric,
  shortLabel: string,
  highlighted: boolean
): string {
  const isMaster = node.role === "Master";
  const isDown = node.status === "Down";
  const ringColor = highlighted
    ? "#1d4ed8"
    : isDown
    ? "#94a3b8"
    : node.status === "Degraded"
    ? "#d97706"
    : isMaster
    ? "#2563eb"
    : "#475569";
  const fillBg = isMaster ? "#eff6ff" : isDown ? "#f1f5f9" : "#ffffff";
  const statusDot =
    isDown ? "#94a3b8" : node.status === "Degraded" ? "#f59e0b" : "#22c55e";
  const titleColor = isDown ? "#64748b" : "#0f172a";
  const idColor = isDown ? "#64748b" : "#334155";
  const displayId =
    node.nodeId.length > 18 ? `${node.nodeId.slice(0, 16)}..` : node.nodeId;
  const cpuBarW = Math.round((Math.min(100, Math.max(0, node.cpuPercent)) / 100) * 46);
  const memBarW = Math.round((Math.min(100, Math.max(0, node.memoryPercent)) / 100) * 46);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="132" height="74" viewBox="0 0 132 74">
    <rect x="3" y="3" width="126" height="68" rx="12" fill="${fillBg}" stroke="${ringColor}" stroke-width="${isMaster || highlighted ? 2.8 : 2}" ${isDown ? 'stroke-dasharray="5 3"' : ""} />
    <circle cx="17" cy="18" r="4.5" fill="${statusDot}" />
    <text x="27" y="22" font-family="monospace" font-size="13" font-weight="700" fill="${titleColor}">${escapeXml(shortLabel)}</text>
    <text x="118" y="21" text-anchor="end" font-family="sans-serif" font-size="9.5" font-weight="600" fill="${isMaster ? "#1d4ed8" : "#64748b"}">${node.role.toUpperCase()}</text>
    <text x="13" y="39" font-family="monospace" font-size="9.5" fill="${idColor}">${escapeXml(displayId)}</text>
    <rect x="13" y="48" width="46" height="5" rx="2.5" fill="#e2e8f0" />
    <rect x="13" y="48" width="${cpuBarW}" height="5" rx="2.5" fill="${node.cpuPercent >= 85 ? "#ea580c" : "#2563eb"}" />
    <rect x="70" y="48" width="46" height="5" rx="2.5" fill="#e2e8f0" />
    <rect x="70" y="48" width="${memBarW}" height="5" rx="2.5" fill="#7c3aed" />
    <text x="13" y="64" font-family="sans-serif" font-size="8.5" fill="#64748b">CPU ${node.cpuPercent}%</text>
    <text x="70" y="64" font-family="sans-serif" font-size="8.5" fill="#64748b">MEM ${node.memoryPercent}%</text>
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function createClusterSvgDataUri(
  groupLabel: string,
  count: number,
  avgCpu: number,
  totalMbps: number,
  palette: IGroupPalette
): string {
  const safeLabel =
    groupLabel.length > 18 ? `${groupLabel.slice(0, 16)}..` : groupLabel;
  const mbpsDisplay = Number(totalMbps.toFixed(1));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="172" height="86" viewBox="0 0 172 86">
    <rect x="7" y="7" width="158" height="72" rx="14" fill="#ffffff" stroke="${palette.accent}" stroke-width="2" opacity="0.45" />
    <rect x="3" y="3" width="158" height="72" rx="14" fill="${palette.headerBg}" stroke="${palette.accent}" stroke-width="2.6" />
    <text x="15" y="24" font-family="monospace" font-size="12" font-weight="700" fill="#0f172a">${escapeXml(safeLabel)}</text>
    <text x="15" y="42" font-family="sans-serif" font-size="11" font-weight="600" fill="${palette.accent}">${count} Grouped Nodes</text>
    <text x="15" y="60" font-family="monospace" font-size="10" fill="#475569">Avg CPU ${avgCpu}% • ${mbpsDisplay} Mbps</text>
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function buildGroupMap(
  masterNodes: INodeMetric[],
  workerNodes: INodeMetric[],
  groupBy: NodeGroupByMode
): { groups: Map<string, INodeMetric[]>; palettes: Map<string, IGroupPalette> } {
  const groups = new Map<string, INodeMetric[]>();
  const palettes = new Map<string, IGroupPalette>();
  if (groupBy === "none") return { groups, palettes };

  const targetNodes = groupBy === "role" ? [...masterNodes, ...workerNodes] : workerNodes;
  targetNodes.forEach((n) => {
    const key = getNodeGroupKey(n, groupBy);
    if (!key) return;
    const list = groups.get(key) || [];
    list.push(n);
    groups.set(key, list);
  });

  Array.from(groups.keys()).forEach((k, idx) => {
    palettes.set(k, GROUP_PALETTE[idx % GROUP_PALETTE.length]);
  });

  return { groups, palettes };
}

export function computeTopologyCoordinates(
  masterNodes: INodeMetric[],
  workerNodes: INodeMetric[],
  groupBy: NodeGroupByMode,
  layoutMode: TopologyLayoutMode
): Map<string, { x: number; y: number }> {
  const coords = new Map<string, { x: number; y: number }>();

  masterNodes.forEach((m, idx) => {
    const offset =
      masterNodes.length === 1 ? 0 : (idx - (masterNodes.length - 1) / 2) * 185;
    coords.set(m.nodeId, { x: offset, y: 0 });
  });

  const { groups } = buildGroupMap(masterNodes, workerNodes, groupBy);
  if (groupBy !== "none" && groups.size > 0) {
    const entries = Array.from(groups.entries()).filter(([k]) => k !== "Master");
    const totalGroups = Math.max(1, entries.length);
    const groupRadius = workerNodes.length > 14 ? 420 : 300;

    entries.forEach(([, gNodes], gIdx) => {
      const angle = (2 * Math.PI * gIdx) / totalGroups - Math.PI / 2;
      const cx = Math.cos(angle) * groupRadius;
      const cy = Math.sin(angle) * groupRadius;
      const cols = Math.ceil(Math.sqrt(gNodes.length));

      gNodes.forEach((n, nIdx) => {
        if (layoutMode === "radial-star") {
          const spread = Math.min(0.95, (Math.PI * 1.45) / totalGroups);
          const subAngle =
            gNodes.length === 1
              ? angle
              : angle - spread / 2 + (spread * nIdx) / (gNodes.length - 1);
          const ringR =
            gNodes.length > 5 && nIdx % 2 === 1 ? groupRadius + 105 : groupRadius;
          coords.set(n.nodeId, {
            x: Math.cos(subAngle) * ringR,
            y: Math.sin(subAngle) * ringR,
          });
        } else {
          const row = Math.floor(nIdx / cols);
          const col = nIdx % cols;
          coords.set(n.nodeId, {
            x: cx + (col - (cols - 1) / 2) * 150,
            y: cy + (row - (Math.ceil(gNodes.length / cols) - 1) / 2) * 105,
          });
        }
      });
    });
  } else {
    const radius = workerNodes.length > 14 ? 380 : 275;
    workerNodes.forEach((w, idx) => {
      const angle = (2 * Math.PI * idx) / Math.max(1, workerNodes.length) - Math.PI / 2;
      const ringR = workerNodes.length > 12 && idx % 2 === 1 ? radius + 100 : radius;
      coords.set(w.nodeId, {
        x: Math.cos(angle) * ringR,
        y: Math.sin(angle) * ringR,
      });
    });
  }

  return coords;
}

export function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
