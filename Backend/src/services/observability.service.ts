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
import { discoverClusterRuntime } from "./telemetry/runtime.adapter";
import {
  fetchNodeUsageFromPrometheus,
  fetchAggregateMetricsFromPrometheus,
  fetchNetworkLinksFromPrometheus,
  IPrometheusNodeUsage,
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
 * Overlays live Prometheus / Pushgateway CPU & memory percentages onto discovered nodes.
 */
function mergePrometheusUsage(
  nodes: INodeMetric[],
  usageMap: Record<string, IPrometheusNodeUsage> | null
): INodeMetric[] {
  if (!usageMap) return nodes;
  return nodes.map((node) => {
    const validIp =
      node.ipAddress && node.ipAddress !== "—" && node.ipAddress !== "0.0.0.0"
        ? node.ipAddress
        : "";
    const live =
      usageMap[node.podName || ""] ||
      usageMap[node.containerName || ""] ||
      usageMap[node.nodeId] ||
      (validIp ? usageMap[validIp] : undefined);
    if (!live) return node;
    return {
      ...node,
      cpuPercent: live.cpuPercent,
      memoryPercent: live.memoryPercent,
      status:
        node.status === "Down"
          ? "Down"
          : live.cpuPercent >= 85
          ? "Degraded"
          : "Healthy",
    };
  });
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
  const [runtime, promUsage, promLinks, promAggregate, graphCount, liveServerVersion] =
    await Promise.all([
      discoverClusterRuntime(cluster.host),
      fetchNodeUsageFromPrometheus(),
      fetchNetworkLinksFromPrometheus(),
      fetchAggregateMetricsFromPrometheus(),
      fetchClusterGraphCount(connection),
      fetchClusterServerVersion(connection),
    ]);

  const platform = runtime?.platform ?? detectPlatform(cluster);
  const masterNodes = mergePrometheusUsage(runtime?.masterNodes ?? [], promUsage);
  const workerNodes = mergePrometheusUsage(runtime?.workerNodes ?? [], promUsage);
  const networkLinks = promLinks ?? [];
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

  const [runtime, promUsage] = await Promise.all([
    discoverClusterRuntime(cluster.host),
    fetchNodeUsageFromPrometheus(),
  ]);

  return {
    masterNodes: mergePrometheusUsage(runtime?.masterNodes ?? [], promUsage),
    workerNodes: mergePrometheusUsage(runtime?.workerNodes ?? [], promUsage),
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

  const promLinks = await fetchNetworkLinksFromPrometheus();
  return promLinks ?? [];
}

/**
 * Service API: Returns deployment information for Page 4 & 5 (Deployment).
 */
export async function getDeploymentMetricsService(
  clusterId: number
): Promise<IDeploymentResponseData | null> {
  const cluster = await getClusterByIdRepo(clusterId);
  if (!cluster) return null;

  const [runtime, promUsage, promAggregate] = await Promise.all([
    discoverClusterRuntime(cluster.host),
    fetchNodeUsageFromPrometheus(),
    fetchAggregateMetricsFromPrometheus(),
  ]);

  const platform = runtime?.platform ?? detectPlatform(cluster);
  const masterNodes = mergePrometheusUsage(runtime?.masterNodes ?? [], promUsage);
  const workerNodes = mergePrometheusUsage(runtime?.workerNodes ?? [], promUsage);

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
