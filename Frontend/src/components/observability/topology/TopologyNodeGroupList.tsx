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
import { DownOutlined, RightOutlined } from "@ant-design/icons";
import { INodeMetric } from "@/types/observability-types";
import NodeCard from "../NodeCard";

export type NodeGroupByMode = "none" | "host" | "status" | "role";

export function getNodeGroupKey(node: INodeMetric, groupBy: NodeGroupByMode): string {
  if (groupBy === "host") return node.hostName || "Unassigned Host";
  if (groupBy === "status") return node.status;
  if (groupBy === "role") return node.role;
  return "";
}

const GROUP_ACCENTS = [
  "bg-blue-600",
  "bg-violet-600",
  "bg-teal-600",
  "bg-amber-600",
  "bg-rose-600",
];

interface TopologyNodeGroupListProps {
  nodes: INodeMetric[];
  groupBy: NodeGroupByMode;
  hiddenDownWorkerCount?: number;
}

export default function TopologyNodeGroupList({
  nodes,
  groupBy,
  hiddenDownWorkerCount = 0,
}: TopologyNodeGroupListProps) {
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const groupedSections = useMemo(() => {
    if (groupBy === "none") return [];
    const map = new Map<string, INodeMetric[]>();
    nodes.forEach((node) => {
      const key = getNodeGroupKey(node, groupBy);
      const list = map.get(key) || [];
      list.push(node);
      map.set(key, list);
    });
    return Array.from(map.entries()).map(([groupKey, groupNodes]) => {
      const healthyCount = groupNodes.filter((n) => n.status === "Healthy").length;
      const avgCpu = Math.round(
        groupNodes.reduce((sum, n) => sum + (n.cpuPercent || 0), 0) / groupNodes.length
      );
      const avgMem = Math.round(
        groupNodes.reduce((sum, n) => sum + (n.memoryPercent || 0), 0) / groupNodes.length
      );
      return {
        groupKey,
        nodes: groupNodes,
        healthyCount,
        avgCpu,
        avgMem,
      };
    });
  }, [nodes, groupBy]);

  if (nodes.length === 0) {
    return (
      <div className="bg-slate-50 border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-500">
        {hiddenDownWorkerCount > 0
          ? `All ${hiddenDownWorkerCount} discovered worker nodes are down and currently hidden.`
          : "No live compute nodes detected for this cluster."}
      </div>
    );
  }

  if (groupBy === "none") {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {nodes.map((node) => (
          <NodeCard key={node.nodeId} node={node} />
        ))}
      </div>
    );
  }

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-4">
      {groupedSections.map((section, idx) => {
        const isCollapsed = Boolean(collapsedGroups[section.groupKey]);
        const accentClass = GROUP_ACCENTS[idx % GROUP_ACCENTS.length];

        return (
          <div
            key={section.groupKey}
            className="border border-slate-200 rounded-lg overflow-hidden bg-white shadow-xs"
          >
            <button
              type="button"
              onClick={() => toggleGroup(section.groupKey)}
              className="w-full flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-slate-50 hover:bg-slate-100/80 transition-colors border-b border-slate-200 text-left"
            >
              <div className="flex items-center gap-2.5">
                {isCollapsed ? (
                  <RightOutlined className="text-xs text-slate-400" />
                ) : (
                  <DownOutlined className="text-xs text-slate-400" />
                )}
                <span className={`w-2.5 h-2.5 rounded-sm ${accentClass}`} />
                <span className="font-mono text-xs font-semibold text-slate-800 uppercase">
                  {groupBy}: {section.groupKey}
                </span>
                <span className="text-xs text-slate-500 font-medium">
                  ({section.nodes.length} {section.nodes.length === 1 ? "node" : "nodes"})
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 font-medium">
                  {section.healthyCount}/{section.nodes.length} Healthy
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 font-mono">
                  Avg CPU {section.avgCpu}%
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 font-mono">
                  Avg MEM {section.avgMem}%
                </span>
              </div>
            </button>

            {!isCollapsed && (
              <div className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {section.nodes.map((node) => (
                  <NodeCard key={node.nodeId} node={node} />
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
