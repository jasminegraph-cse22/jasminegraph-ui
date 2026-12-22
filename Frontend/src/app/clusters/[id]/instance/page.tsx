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

import React, { useEffect, useState } from "react";
import { Switch, Table, Spin } from "antd";
import type { TableProps } from "antd";
import { AppstoreOutlined, PartitionOutlined } from "@ant-design/icons";
import {
  getClusterObservabilityMetrics,
  getNetworkTopologyMetrics,
  getNodeMetrics,
} from "@/services/observability-service";
import {
  IClusterObservabilityData,
  INetworkLinkMetric,
  INodeMetric,
} from "@/types/observability-types";
import TopologyNodeGroupList, {
  NodeGroupByMode,
} from "@/components/observability/topology/TopologyNodeGroupList";
import NetworkTopologyGraph from "@/components/observability/NetworkTopologyGraph";
import ObservabilityProgressBar from "@/components/observability/ObservabilityProgressBar";
import useAccessToken from "@/hooks/useAccessToken";

type SubViewType = "nodes" | "network";

const MIN_LINK_PAGINATION_ROWS = 5;

const GROUP_BY_OPTIONS: Array<{ value: NodeGroupByMode; label: string }> = [
  { value: "none", label: "None" },
  { value: "host", label: "Host" },
  { value: "status", label: "Status" },
  { value: "role", label: "Role" },
];

function formatBytesRate(bps?: number): string {
  if (!bps || !Number.isFinite(bps) || bps <= 0) return "0 B/s";
  if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
  if (bps >= 1024) return `${(bps / 1024).toFixed(1)} KB/s`;
  return `${Math.round(bps)} B/s`;
}

export default function InstancePage({ params }: { params: { id: string } }) {
  const [activeSubView, setActiveSubView] = useState<SubViewType>("nodes");
  const [groupBy, setGroupBy] = useState<NodeGroupByMode>("none");
  const [hideDownWorkers, setHideDownWorkers] = useState<boolean>(false);
  const [linkPage, setLinkPage] = useState<number>(1);
  const [linkPageSize, setLinkPageSize] = useState<number>(10);
  const [loading, setLoading] = useState<boolean>(true);
  const [data, setData] = useState<IClusterObservabilityData | null>(null);
  const { getSrvAccessToken } = useAccessToken();

  useEffect(() => {
    let isMounted = true;
    async function fetchData() {
      setLoading(true);
      try {
        const token = getSrvAccessToken();
        const result = await getClusterObservabilityMetrics(params.id, token);
        if (isMounted) setData(result);
      } catch (err) {
        console.error("Failed to load instance metrics: ", err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    fetchData();

    let pollInFlight = false;
    const pollInterval = setInterval(async () => {
      if (!isMounted || pollInFlight) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      pollInFlight = true;
      try {
        const token = getSrvAccessToken();
        const [latestNodes, latestLinks] = await Promise.all([
          getNodeMetrics(params.id, token),
          getNetworkTopologyMetrics(params.id, token),
        ]);
        if (isMounted) {
          setData((prev) => {
            if (!prev) return prev;
            const hasNodes =
              latestNodes.masterNodes.length > 0 || latestNodes.workerNodes.length > 0;
            return {
              ...prev,
              ...(hasNodes
                ? {
                    workerCount: latestNodes.workerNodes.length,
                    masterNodes: latestNodes.masterNodes,
                    workerNodes: latestNodes.workerNodes,
                  }
                : {}),
              networkLinks: latestLinks.length > 0 ? latestLinks : prev.networkLinks,
            };
          });
        }
      } catch {
        // Keep previous snapshot on transient errors
      } finally {
        pollInFlight = false;
      }
    }, 5000);

    return () => {
      isMounted = false;
      clearInterval(pollInterval);
    };
  }, [params.id]);

  const rawMasterNodes = data?.masterNodes || [];
  const rawWorkerNodes = data?.workerNodes || [];
  const downWorkerIds = new Set(
    rawWorkerNodes.filter((w) => w.status === "Down").map((w) => w.nodeId)
  );
  const downWorkerCount = downWorkerIds.size;
  const visibleWorkerNodes = hideDownWorkers
    ? rawWorkerNodes.filter((w) => w.status !== "Down")
    : rawWorkerNodes;
  const allNodes: INodeMetric[] = [...rawMasterNodes, ...visibleWorkerNodes];
  const visibleNetworkLinks: INetworkLinkMetric[] = hideDownWorkers
    ? (data?.networkLinks || []).filter(
        (l) => !downWorkerIds.has(l.source) && !downWorkerIds.has(l.target)
      )
    : data?.networkLinks || [];

  // Table columns for Network Links (Page 3)
  const linkColumns: TableProps<INetworkLinkMetric>["columns"] = [
    {
      title: "Link",
      key: "link",
      render: (_, record: INetworkLinkMetric) => (
        <span className="font-mono text-xs font-medium text-slate-800">
          {record.source} <span className="text-slate-400 mx-1">↔</span> {record.target}
        </span>
      ),
    },
    {
      title: "Transfer Rate",
      key: "transferRate",
      render: (_, record: INetworkLinkMetric) => {
        const totalLabel =
          record.bytesPerSecFormatted || formatBytesRate(record.bytesPerSec);
        const hasSplit =
          record.rxBytesPerSec !== undefined || record.txBytesPerSec !== undefined;
        return (
          <div className="font-mono text-xs">
            <span className="font-semibold text-slate-800">{totalLabel}</span>
            {hasSplit && (
              <span className="text-slate-400 text-[11px] ml-1.5">
                (↓{formatBytesRate(record.rxBytesPerSec)} ↑{formatBytesRate(record.txBytesPerSec)})
              </span>
            )}
          </div>
        );
      },
    },
    {
      title: "Packets / sec",
      dataIndex: "packetsPerSec",
      key: "packetsPerSec",
      render: (val: number) => (
        <span className="font-mono text-xs text-slate-700">
          {val.toLocaleString()}
        </span>
      ),
    },
    {
      title: "Bandwidth (used / capacity)",
      key: "bandwidth",
      render: (_, record: INetworkLinkMetric) => (
        <span className="font-mono text-xs text-slate-700">
          {record.usedBandwidthMbps} <span className="text-slate-400">/</span> {record.capacityBandwidthMbps} Mbps
        </span>
      ),
    },
    {
      title: "Utilization",
      dataIndex: "utilizationPercent",
      key: "utilization",
      width: 200,
      render: (val: number) => (
        <ObservabilityProgressBar value={val} height={6} barWidth={110} />
      ),
    },
  ];

  if (loading && !data) {
    return (
      <div className="flex justify-center items-center py-24">
        <Spin size="large" />
      </div>
    );
  }

  const clusterName = data?.clusterName || `prod-graph-${params.id}`;

  return (
    <div className="space-y-6">
      {/* Title & Subtitle */}
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight mb-1">
          Node Details
        </h1>
        <p className="text-sm text-slate-500 font-normal">
          Every compute unit backing {clusterName}, at a glance.
        </p>
      </div>

      {/* Sub-navigation Segmented Control / Pills + Grouping Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveSubView("nodes")}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-all ${
              activeSubView === "nodes"
                ? "bg-slate-100 text-slate-900 font-semibold shadow-xs border border-slate-200"
                : "text-slate-500 hover:text-slate-800 hover:bg-slate-50 border border-transparent"
            }`}
          >
            <AppstoreOutlined className="text-sm" />
            <span>Node Details</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubView("network")}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-all ${
              activeSubView === "network"
                ? "bg-slate-100 text-slate-900 font-semibold shadow-xs border border-slate-200"
                : "text-slate-500 hover:text-slate-800 hover:bg-slate-50 border border-transparent"
            }`}
          >
            <PartitionOutlined className="text-sm" />
            <span>Network Connectivity</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
            <Switch
              size="small"
              checked={hideDownWorkers}
              onChange={(checked) => {
                setHideDownWorkers(checked);
                setLinkPage(1);
              }}
              aria-label="Hide down workers"
            />
            <span className="font-medium">Hide down workers</span>
            {downWorkerCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-slate-100 text-slate-600 border border-slate-200">
                {downWorkerCount}
              </span>
            )}
          </label>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              Group by
            </span>
            <div className="inline-flex items-center bg-slate-50 p-0.5 rounded-md border border-slate-200">
              {GROUP_BY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setGroupBy(opt.value)}
                  className={`px-2.5 py-1 rounded text-xs font-medium transition-all ${
                    groupBy === opt.value
                      ? "bg-white text-slate-900 font-semibold shadow-xs border border-slate-200"
                      : "text-slate-500 hover:text-slate-800 border border-transparent"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Sub-view 1: Node Cards Grid (Page 2) */}
      {activeSubView === "nodes" && (
        <TopologyNodeGroupList
          nodes={allNodes}
          groupBy={groupBy}
          hiddenDownWorkerCount={hideDownWorkers ? downWorkerCount : 0}
        />
      )}

      {/* Sub-view 2: Network Connectivity (Page 3) */}
      {activeSubView === "network" && (
        <div className="space-y-6">
          {/* Topology Diagram */}
          <NetworkTopologyGraph
            masterNodes={rawMasterNodes}
            workerNodes={visibleWorkerNodes}
            links={visibleNetworkLinks}
            groupBy={groupBy}
            hiddenDownWorkerCount={hideDownWorkers ? downWorkerCount : 0}
          />

          {/* Links Table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs">
            <Table
              columns={linkColumns}
              dataSource={visibleNetworkLinks}
              rowKey="id"
              pagination={
                visibleNetworkLinks.length >= MIN_LINK_PAGINATION_ROWS
                  ? {
                      current: linkPage,
                      pageSize: linkPageSize,
                      showSizeChanger: true,
                      pageSizeOptions: ["5", "10", "20", "50"],
                      showTotal: (total, range) => `${range[0]}-${range[1]} of ${total} links`,
                      onChange: (page, pageSize) => {
                        setLinkPage(page);
                        setLinkPageSize(pageSize);
                      },
                    }
                  : false
              }
              size="middle"
            />
          </div>
        </div>
      )}
    </div>
  );
}
