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

import { getClusterByIdRepo, Cluster } from "../repository/cluster.repository";
import {
  IClusterObservabilityData,
  INodeMetric,
  INetworkLinkMetric,
  IDeploymentResponseData,
  IDeploymentSummary,
  IAggregateResourceMetrics,
  IClusterLogEntry,
  IClusterLogsFilter,
  ClusterPlatformType,
} from "../models/observability.model";
import {
  discoverClusterRuntime,
  IRuntimeDiscoveryResult,
} from "./telemetry/runtime.adapter";
import {
  fetchNodeUsageFromPrometheus,
  fetchNodeNetworkRatesFromPrometheus,
  fetchAggregateMetricsFromPrometheus,
  fetchNetworkLinksFromPrometheus,
  formatBytesPerSec,
  formatPps,
  IPrometheusNodeUsage,
  IPrometheusNodeNetworkRate,
} from "./telemetry/prometheus.adapter";
import { fetchLokiLogs } from "./telemetry/loki.adapter";
import {
  fetchClusterGraphCount,
  fetchClusterServerVersion,
} from "./jasminegraph-telnet.service";

const EMPTY_AGGREGATE_METRICS: IAggregateResourceMetrics = {
  cpuCurrent: 0,
  cpuHistory: [],
  memoryCurrent: 0,
  memoryHistory: [],
};

const NODE_TELEMETRY_CACHE_TTL_MS = 3000;

interface INodeTelemetrySnapshot {
  runtime: IRuntimeDiscoveryResult | null;
  promUsage: Record<string, IPrometheusNodeUsage> | null;
  promNetRates: Record<string, IPrometheusNodeNetworkRate> | null;
}

interface INodeTelemetryCacheEntry {
  expiresAt: number;
  snapshot?: INodeTelemetrySnapshot;
  inFlight?: Promise<INodeTelemetrySnapshot>;
}

const nodeTelemetryCache = new Map<string, INodeTelemetryCacheEntry>();

/**
 * Deduplicates concurrent polls and caches per-node CPU/memory/network telemetry for 3 seconds
 * so 5-second frontend polling does not trigger overlapping Docker `/stats` calls.
 */
async function getCachedNodeTelemetry(clusterHost: string): Promise<INodeTelemetrySnapshot> {
  const key = clusterHost.trim().toLowerCase();
  const now = Date.now();
  const existing = nodeTelemetryCache.get(key);

  if (existing?.snapshot && now < existing.expiresAt) {
    return existing.snapshot;
  }
  if (existing?.inFlight) {
    return existing.inFlight;
  }

  const inFlight = Promise.all([
    discoverClusterRuntime(clusterHost),
    fetchNodeUsageFromPrometheus(),
    fetchNodeNetworkRatesFromPrometheus(),
  ])
    .then(([runtime, promUsage, promNetRates]) => {
      const snapshot: INodeTelemetrySnapshot = { runtime, promUsage, promNetRates };
      if (nodeTelemetryCache.size > 50) {
        const pruneNow = Date.now();
        nodeTelemetryCache.forEach((v, k) => {
          if (!v.inFlight && v.expiresAt <= pruneNow) {
            nodeTelemetryCache.delete(k);
          }
        });
      }
      nodeTelemetryCache.set(key, {
        snapshot,
        expiresAt: Date.now() + NODE_TELEMETRY_CACHE_TTL_MS,
      });
      return snapshot;
    })
    .catch((err) => {
      nodeTelemetryCache.delete(key);
      throw err;
    });

  nodeTelemetryCache.set(key, {
    expiresAt: existing?.expiresAt ?? 0,
    snapshot: existing?.snapshot,
    inFlight,
  });

  return inFlight;
}

/**
 * Infers default platform type from cluster metadata when runtime discovery has no active units.
 */
function detectPlatform(cluster: Cluster): ClusterPlatformType {
  const normalizedHost = cluster.host.toLowerCase();
  const normalizedName = cluster.name.toLowerCase();
  if (
    normalizedHost.includes("docker") ||
    normalizedName.includes("docker") ||
    normalizedHost.startsWith("172.28.")
  ) {
    return "Docker";
  }
  return "Kubernetes";
}

/**
 * Returns an empty deployment summary when no live runtime units are discovered.
 */
function buildEmptyDeploymentSummary(platform: ClusterPlatformType): IDeploymentSummary {
  if (platform === "Docker") {
    return {
      platform: "Docker",
      dockerNetwork: "—",
      dockerNetworkType: "Docker network",
      composeProject: "—",
      composeContainersSummary: "0 active containers",
      imageTag: "—",
      imageSource: "Unavailable",
      unitsReadyText: "0 / 0",
      unitsSubText: "No live containers detected",
    };
  }
  return {
    platform: "Kubernetes",
    namespace: "—",
    namespaceDescription: "Kubernetes namespace",
    workloadKind: "—",
    workloadReplicasSummary: "0 active replicas",
    imageTag: "—",
    imageSource: "Unavailable",
    unitsReadyText: "0 / 0",
    unitsSubText: "No live pods detected",
  };
}

/**
 * Overlays live Prometheus / Pushgateway CPU, memory, and cAdvisor network rates
 * onto discovered runtime nodes (preserving Docker `stats.networks` rates when Prometheus is absent).
 */
function mergePrometheusUsage(
  nodes: INodeMetric[],
  usageMap: Record<string, IPrometheusNodeUsage> | null,
  netRateMap?: Record<string, IPrometheusNodeNetworkRate> | null
): INodeMetric[] {
  if (!usageMap && !netRateMap) return nodes;
  return nodes.map((node) => {
    const validIp =
      node.ipAddress && node.ipAddress !== "—" && node.ipAddress !== "0.0.0.0"
        ? node.ipAddress
        : "";
    const liveUsage = usageMap
      ? usageMap[node.podName || ""] ||
        usageMap[node.containerName || ""] ||
        usageMap[node.nodeId] ||
        (validIp ? usageMap[validIp] : undefined)
      : undefined;
    const liveNet = netRateMap
      ? netRateMap[node.podName || ""] ||
        netRateMap[node.containerName || ""] ||
        netRateMap[node.nodeId] ||
        (validIp ? netRateMap[validIp] : undefined)
      : undefined;

    if (!liveUsage && !liveNet) return node;

    const cpuPercent = liveUsage ? liveUsage.cpuPercent : node.cpuPercent;
    const memoryPercent = liveUsage ? liveUsage.memoryPercent : node.memoryPercent;

    return {
      ...node,
      cpuPercent,
      memoryPercent,
      rxBytesPerSec: liveNet ? liveNet.rxBytesPerSec : node.rxBytesPerSec,
      txBytesPerSec: liveNet ? liveNet.txBytesPerSec : node.txBytesPerSec,
      rxPacketsPerSec: liveNet ? liveNet.rxPacketsPerSec : node.rxPacketsPerSec,
      txPacketsPerSec: liveNet ? liveNet.txPacketsPerSec : node.txPacketsPerSec,
      status:
        node.status === "Down"
          ? "Down"
          : cpuPercent >= 85
          ? "Degraded"
          : "Healthy",
    };
  });
}

/**
 * Builds `Master ↔ Worker` (and multi-master) network links from measured container/cAdvisor
 * interface throughput whenever custom pairwise Prometheus link metrics are not exported.
 */
function resolveClusterNetworkLinks(
  masterNodes: INodeMetric[],
  workerNodes: INodeMetric[],
  promLinks: INetworkLinkMetric[] | null
): INetworkLinkMetric[] {
  if (promLinks && promLinks.length > 0) {
    return promLinks;
  }
  if (masterNodes.length === 0) {
    return [];
  }

  const primaryMaster =
    masterNodes.find((m) => m.status !== "Down") || masterNodes[0];
  const capacityMbps = Number(process.env.CLUSTER_LINK_CAPACITY_MBPS || 1000);
  const links: INetworkLinkMetric[] = [];

  const buildNodeLink = (sourceNode: INodeMetric, targetNode: INodeMetric): INetworkLinkMetric => {
    const isDown = sourceNode.status === "Down" || targetNode.status === "Down";
    const rxBytesPerSec = isDown ? 0 : Math.max(0, targetNode.rxBytesPerSec ?? 0);
    const txBytesPerSec = isDown ? 0 : Math.max(0, targetNode.txBytesPerSec ?? 0);
    const bytesPerSec = rxBytesPerSec + txBytesPerSec;
    const packetsPerSec = isDown
      ? 0
      : Math.max(
          0,
          Math.round((targetNode.rxPacketsPerSec ?? 0) + (targetNode.txPacketsPerSec ?? 0))
        );
    const rawMbps = (bytesPerSec * 8) / 1_000_000;
    const usedBandwidthMbps = Number(rawMbps.toFixed(2));
    const rawUtil = capacityMbps > 0 ? (usedBandwidthMbps / capacityMbps) * 100 : 0;
    const utilizationPercent =
      bytesPerSec <= 0 ? 0 : Math.min(100, Number(rawUtil.toFixed(1)));

    return {
      id: `link-${sourceNode.nodeId}-${targetNode.nodeId}`,
      source: sourceNode.nodeId,
      target: targetNode.nodeId,
      bytesPerSec,
      bytesPerSecFormatted: formatBytesPerSec(bytesPerSec),
      rxBytesPerSec,
      txBytesPerSec,
      packetsPerSec,
      packetsPerSecFormatted: formatPps(packetsPerSec),
      usedBandwidthMbps,
      capacityBandwidthMbps: capacityMbps,
      utilizationPercent,
    };
  };

  for (let i = 1; i < masterNodes.length; i++) {
    if (masterNodes[i].nodeId !== primaryMaster.nodeId) {
      links.push(buildNodeLink(primaryMaster, masterNodes[i]));
    }
  }

  for (let i = 0; i < workerNodes.length; i++) {
    links.push(buildNodeLink(primaryMaster, workerNodes[i]));
  }

  return links;
}

/**
 * Service API: Returns full cluster overview for Page 1 (Cluster Details).
 */
export async function getClusterOverviewService(
  clusterId: number
): Promise<IClusterObservabilityData | null> {
  const cluster = await getClusterByIdRepo(clusterId);
  if (!cluster) return null;

  const connection = { host: cluster.host, port: cluster.port };
  const [nodeTelemetry, promLinks, promAggregate, graphCount, liveServerVersion] =
    await Promise.all([
      getCachedNodeTelemetry(cluster.host),
      fetchNetworkLinksFromPrometheus(),
      fetchAggregateMetricsFromPrometheus(),
      fetchClusterGraphCount(connection),
      fetchClusterServerVersion(connection),
    ]);
  const { runtime, promUsage, promNetRates } = nodeTelemetry;

  const platform = runtime?.platform ?? detectPlatform(cluster);
  const masterNodes = mergePrometheusUsage(
    runtime?.masterNodes ?? [],
    promUsage,
    promNetRates
  );
  const workerNodes = mergePrometheusUsage(
    runtime?.workerNodes ?? [],
    promUsage,
    promNetRates
  );
  const networkLinks = resolveClusterNetworkLinks(masterNodes, workerNodes, promLinks);
  const deploymentSummary =
    runtime?.deploymentSummary ?? buildEmptyDeploymentSummary(platform);
  const aggregateMetrics = promAggregate ?? EMPTY_AGGREGATE_METRICS;

  const imageTagVersion =
    deploymentSummary.imageTag && deploymentSummary.imageTag !== "—"
      ? deploymentSummary.imageTag.includes(":")
        ? deploymentSummary.imageTag.split(":")[1]
        : deploymentSummary.imageTag
      : null;
  const resolvedVersion = liveServerVersion || imageTagVersion || "—";

  return {
    clusterId: cluster.id,
    clusterName: cluster.name,
    description: cluster.description || "Distributed graph analytics cluster.",
    host: cluster.host,
    version: resolvedVersion,
    platform,
    workerCount: workerNodes.length,
    partitionCount: 0,
    graphCount,
    masterNodes,
    workerNodes,
    networkLinks,
    deploymentSummary,
    aggregateMetrics,
  };
}

/**
 * Service API: Returns compute node metrics for Page 2 (Instance Node Details).
 */
export async function getNodeMetricsService(
  clusterId: number
): Promise<{ masterNodes: INodeMetric[]; workerNodes: INodeMetric[] } | null> {
  const cluster = await getClusterByIdRepo(clusterId);
  if (!cluster) return null;

  const { runtime, promUsage, promNetRates } = await getCachedNodeTelemetry(cluster.host);

  return {
    masterNodes: mergePrometheusUsage(runtime?.masterNodes ?? [], promUsage, promNetRates),
    workerNodes: mergePrometheusUsage(runtime?.workerNodes ?? [], promUsage, promNetRates),
  };
}

/**
 * Service API: Returns network topology links for Page 3 (Network Connectivity).
 */
export async function getNetworkTopologyService(
  clusterId: number
): Promise<INetworkLinkMetric[] | null> {
  const cluster = await getClusterByIdRepo(clusterId);
  if (!cluster) return null;

  const [nodeTelemetry, promLinks] = await Promise.all([
    getCachedNodeTelemetry(cluster.host),
    fetchNetworkLinksFromPrometheus(),
  ]);
  const { runtime, promUsage, promNetRates } = nodeTelemetry;
  const masterNodes = mergePrometheusUsage(
    runtime?.masterNodes ?? [],
    promUsage,
    promNetRates
  );
  const workerNodes = mergePrometheusUsage(
    runtime?.workerNodes ?? [],
    promUsage,
    promNetRates
  );

  return resolveClusterNetworkLinks(masterNodes, workerNodes, promLinks);
}

/**
 * Service API: Returns deployment information for Page 4 & 5 (Deployment).
 */
export async function getDeploymentMetricsService(
  clusterId: number
): Promise<IDeploymentResponseData | null> {
  const cluster = await getClusterByIdRepo(clusterId);
  if (!cluster) return null;

  const [nodeTelemetry, promAggregate] = await Promise.all([
    getCachedNodeTelemetry(cluster.host),
    fetchAggregateMetricsFromPrometheus(),
  ]);
  const { runtime, promUsage, promNetRates } = nodeTelemetry;

  const platform = runtime?.platform ?? detectPlatform(cluster);
  const masterNodes = mergePrometheusUsage(
    runtime?.masterNodes ?? [],
    promUsage,
    promNetRates
  );
  const workerNodes = mergePrometheusUsage(
    runtime?.workerNodes ?? [],
    promUsage,
    promNetRates
  );

  return {
    clusterId: cluster.id,
    platform,
    summary: runtime?.deploymentSummary ?? buildEmptyDeploymentSummary(platform),
    aggregateMetrics: promAggregate ?? EMPTY_AGGREGATE_METRICS,
    nodes: [...masterNodes, ...workerNodes],
  };
}

/**
 * Service API: Returns live cluster logs from Grafana Loki.
 */
export async function getClusterLogsService(
  clusterId: number,
  filters?: IClusterLogsFilter
): Promise<IClusterLogEntry[] | null> {
  const cluster = await getClusterByIdRepo(clusterId);
  if (!cluster) return null;

  const liveLogs = await fetchLokiLogs(cluster.name, filters);
  return liveLogs ?? [];
}
