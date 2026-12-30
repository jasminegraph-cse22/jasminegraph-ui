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

import axios from "axios";
import {
  IAggregateResourceMetrics,
  INetworkLinkMetric,
  ITimeSeriesPoint,
} from "../../models/observability.model";

const PROMETHEUS_URL = process.env.PROMETHEUS_URL || "";
const PUSHGATEWAY_URL =
  process.env.PUSHGATEWAY_URL || "http://jasminegraph-pushgateway-1:9091";
const PROM_TIMEOUT_MS = 2500;

export interface IPrometheusNodeUsage {
  cpuPercent: number;
  memoryPercent: number;
}

interface IPromQueryResponse {
  status: string;
  data?: {
    resultType: string;
    result: Array<{
      metric: Record<string, string>;
      value?: [number, string];
      values?: [number, string][];
    }>;
  };
}

/**
 * Formats a unix timestamp into a relative time label (e.g., "25m ago", "now").
 */
function formatRelativeLabel(unixSec: number, nowSec: number): string {
  const diffMin = Math.round((nowSec - unixSec) / 60);
  if (diffMin <= 1) return "now";
  return `${diffMin}m ago`;
}

/**
 * Clamps a numeric metric into a 0..100 percentage integer.
 */
function clampPercent(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100, Math.round(val)));
}

/**
 * Formats packets/sec for display (e.g., 1320 -> "1.3k pkt/s").
 */
function formatPps(pps: number): string {
  if (pps >= 1000) return `${(pps / 1000).toFixed(1)}k pkt/s`;
  return `${Math.round(pps)} pkt/s`;
}

/**
 * Queries Prometheus instant API for a PromQL expression.
 */
async function promInstantQuery(query: string): Promise<IPromQueryResponse["data"] | null> {
  if (!PROMETHEUS_URL) return null;
  try {
    const res = await axios.get<IPromQueryResponse>(
      `${PROMETHEUS_URL}/api/v1/query`,
      { params: { query }, timeout: PROM_TIMEOUT_MS }
    );
    if (res.data?.status === "success" && res.data.data?.result?.length) {
      return res.data.data;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Queries Prometheus range API (last 30 minutes, 5-minute step).
 */
async function promRangeQuery(query: string): Promise<ITimeSeriesPoint[] | null> {
  if (!PROMETHEUS_URL) return null;
  try {
    const nowSec = Math.floor(Date.now() / 1000);
    const THIRTY_MINUTES_IN_SECONDS = 30 * 60;
    const startSec = nowSec - THIRTY_MINUTES_IN_SECONDS;
    const res = await axios.get<IPromQueryResponse>(
      `${PROMETHEUS_URL}/api/v1/query_range`,
      {
        params: { query, start: startSec, end: nowSec, step: "300s" },
        timeout: PROM_TIMEOUT_MS,
      }
    );
    const firstSeries = res.data?.data?.result?.[0];
    if (!firstSeries?.values?.length) return null;

    return firstSeries.values.map(([ts, rawVal]) => ({
      timeLabel: formatRelativeLabel(ts, nowSec),
      value: clampPercent(parseFloat(rawVal)),
    }));
  } catch {
    return null;
  }
}

/**
 * Queries Pushgateway JSON API (/api/v1/metrics) for pushed JasmineGraph node metrics.
 */
async function fetchPushgatewayNodeUsage(): Promise<Record<string, IPrometheusNodeUsage> | null> {
  if (!PUSHGATEWAY_URL) return null;
  try {
    const res = await axios.get(`${PUSHGATEWAY_URL}/api/v1/metrics`, {
      timeout: PROM_TIMEOUT_MS,
    });
    const groups = res.data?.data;
    if (!Array.isArray(groups) || groups.length === 0) return null;

    const usageMap: Record<string, IPrometheusNodeUsage> = {};
    for (const group of groups) {
      const labels = group.labels || {};
      const nodeKey = labels.instance || labels.node || labels.job;
      if (!nodeKey) continue;

      const cpuMetric =
        group.jasminegraph_cpu_usage_percent?.metrics?.[0]?.value ??
        group.cpu_usage_percent?.metrics?.[0]?.value;
      const memMetric =
        group.jasminegraph_memory_usage_percent?.metrics?.[0]?.value ??
        group.memory_usage_percent?.metrics?.[0]?.value;

      if (cpuMetric !== undefined || memMetric !== undefined) {
        usageMap[nodeKey] = {
          cpuPercent: clampPercent(parseFloat(cpuMetric ?? "0")),
          memoryPercent: clampPercent(parseFloat(memMetric ?? "0")),
        };
      }
    }

    return Object.keys(usageMap).length > 0 ? usageMap : null;
  } catch {
    return null;
  }
}

/**
 * Fetches per-node CPU and memory percentages from Prometheus or Pushgateway.
 * Returns null if no live telemetry data is available.
 */
export async function fetchNodeUsageFromPrometheus(): Promise<
  Record<string, IPrometheusNodeUsage> | null
> {
  if (PROMETHEUS_URL) {
    const [cpuData, memData] = await Promise.all([
      promInstantQuery(
        'avg by (pod, container, instance) (rate(container_cpu_usage_seconds_total{container=~".*jasminegraph.*"}[5m])) * 100'
      ),
      promInstantQuery(
        'avg by (pod, container, instance) (container_memory_working_set_bytes{container=~".*jasminegraph.*"} / container_spec_memory_limit_bytes{container=~".*jasminegraph.*"}) * 100'
      ),
    ]);

    if (cpuData || memData) {
      const usageMap: Record<string, IPrometheusNodeUsage> = {};
      for (const item of cpuData?.result || []) {
        const key = item.metric.pod || item.metric.container || item.metric.instance;
        if (!key || !item.value) continue;
        usageMap[key] = {
          cpuPercent: clampPercent(parseFloat(item.value[1])),
          memoryPercent: usageMap[key]?.memoryPercent ?? 0,
        };
      }
      for (const item of memData?.result || []) {
        const key = item.metric.pod || item.metric.container || item.metric.instance;
        if (!key || !item.value) continue;
        usageMap[key] = {
          cpuPercent: usageMap[key]?.cpuPercent ?? 0,
          memoryPercent: clampPercent(parseFloat(item.value[1])),
        };
      }
      if (Object.keys(usageMap).length > 0) return usageMap;
    }
  }

  return fetchPushgatewayNodeUsage();
}

/**
 * Fetches 30-minute aggregate CPU and memory history from Prometheus.
 * Returns null if Prometheus is not configured or has no data.
 */
export async function fetchAggregateMetricsFromPrometheus(): Promise<IAggregateResourceMetrics | null> {
  if (!PROMETHEUS_URL) return null;

  const [cpuHistory, memoryHistory] = await Promise.all([
    promRangeQuery(
      'avg(rate(container_cpu_usage_seconds_total{container=~".*jasminegraph.*"}[5m])) * 100'
    ),
    promRangeQuery(
      'avg(container_memory_working_set_bytes{container=~".*jasminegraph.*"} / container_spec_memory_limit_bytes{container=~".*jasminegraph.*"}) * 100'
    ),
  ]);

  if (!cpuHistory?.length && !memoryHistory?.length) return null;

  const safeCpu = cpuHistory || [];
  const safeMem = memoryHistory || [];
  return {
    cpuCurrent: safeCpu[safeCpu.length - 1]?.value ?? 0,
    cpuHistory: safeCpu,
    memoryCurrent: safeMem[safeMem.length - 1]?.value ?? 0,
    memoryHistory: safeMem,
  };
}

/**
 * Fetches inter-node network traffic links from Prometheus (if custom JasmineGraph
 * link metrics are exported). Returns null when unavailable.
 */
export async function fetchNetworkLinksFromPrometheus(): Promise<INetworkLinkMetric[] | null> {
  if (!PROMETHEUS_URL) return null;

  const [ppsData, bwData] = await Promise.all([
    promInstantQuery("jasminegraph_link_packets_per_sec"),
    promInstantQuery("jasminegraph_link_bandwidth_mbps"),
  ]);

  if (!ppsData?.result?.length) return null;

  const bwByLink = new Map<string, number>();
  for (const item of bwData?.result || []) {
    const key = `${item.metric.source}->${item.metric.target}`;
    if (item.value) bwByLink.set(key, parseFloat(item.value[1]));
  }

  const capacityMbps = Number(process.env.CLUSTER_LINK_CAPACITY_MBPS || 1000);
  return ppsData.result.map((item, idx) => {
    const source = item.metric.source || "master-0";
    const target = item.metric.target || `worker-${idx}`;
    const pps = Math.round(parseFloat(item.value?.[1] || "0"));
    const usedMbps = Math.round(bwByLink.get(`${source}->${target}`) ?? 0);
    return {
      id: `link-${source}-${target}`,
      source,
      target,
      packetsPerSec: pps,
      packetsPerSecFormatted: formatPps(pps),
      usedBandwidthMbps: usedMbps,
      capacityBandwidthMbps: capacityMbps,
      utilizationPercent: clampPercent((usedMbps / capacityMbps) * 100),
    };
  });
}
