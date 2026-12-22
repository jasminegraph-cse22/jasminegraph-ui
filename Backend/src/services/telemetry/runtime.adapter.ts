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

import fs from "fs";
import https from "https";
import os from "os";
import axios from "axios";
import {
  ClusterPlatformType,
  IDeploymentSummary,
  INodeMetric,
  NodeHealthStatus,
} from "../../models/observability.model";

const DOCKER_SOCKET_PATH = process.env.DOCKER_SOCKET_PATH || "/var/run/docker.sock";
const RUNTIME_TIMEOUT_MS = 2500;

// Supporting infra containers that should NOT be treated as JasmineGraph compute nodes
const EXCLUDED_CONTAINER_PREFIXES = [
  "jasminegraph-ui-",
  "jasminegraph-grafana",
  "jasminegraph-loki",
  "jasminegraph-tempo",
  "jasminegraph-alloy",
  "jasminegraph-kafka",
  "jasminegraph-pushgateway",
  "jasminegraph-ollama",
];

export interface IRuntimeDiscoveryResult {
  platform: ClusterPlatformType;
  masterNodes: INodeMetric[];
  workerNodes: INodeMetric[];
  deploymentSummary: IDeploymentSummary;
}

interface IContainerStatsSnapshot {
  cpuPercent: number;
  memoryPercent: number;
  rxBytesPerSec: number;
  txBytesPerSec: number;
  rxPacketsPerSec: number;
  txPacketsPerSec: number;
}

interface IContainerNetSample {
  tsMs: number;
  rxBytes: number;
  txBytes: number;
  rxPackets: number;
  txPackets: number;
}

const ZERO_CONTAINER_STATS: IContainerStatsSnapshot = {
  cpuPercent: 0,
  memoryPercent: 0,
  rxBytesPerSec: 0,
  txBytesPerSec: 0,
  rxPacketsPerSec: 0,
  txPacketsPerSec: 0,
};

const prevContainerNetSamples = new Map<string, IContainerNetSample>();
const DOCKER_HOST_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedDockerHostName: string | null = null;
let cachedDockerHostExpiresAt = 0;

/**
 * Resolves the Docker Engine daemon host name via /info (cached for 5 minutes).
 */
async function fetchDockerHostName(): Promise<string> {
  const now = Date.now();
  if (cachedDockerHostName && now < cachedDockerHostExpiresAt) {
    return cachedDockerHostName;
  }
  let resolvedHost = "docker-host";
  try {
    const res = await axios.get("http://localhost/info", {
      socketPath: DOCKER_SOCKET_PATH,
      timeout: RUNTIME_TIMEOUT_MS,
    });
    const daemonName =
      typeof res.data?.Name === "string" ? res.data.Name.trim() : "";
    resolvedHost = daemonName || os.hostname() || "docker-host";
  } catch {
    resolvedHost = os.hostname() || "docker-host";
  }
  cachedDockerHostName = resolvedHost;
  cachedDockerHostExpiresAt = now + DOCKER_HOST_CACHE_TTL_MS;
  return resolvedHost;
}

/**
 * Formats elapsed milliseconds into compact uptime/age string (e.g. "2d 4h", "3h 12m").
 */
function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0m";
  const totalMin = Math.floor(ms / 60000);
  const days = Math.floor(totalMin / (60 * 24));
  const hours = Math.floor((totalMin % (60 * 24)) / 60);
  const mins = totalMin % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

/**
 * Fetches live CPU %, memory %, and network RX/TX byte & packet rates
 * for a single Docker container via Docker Engine stats API.
 */
async function fetchDockerContainerStats(
  containerId: string
): Promise<IContainerStatsSnapshot> {
  try {
    const res = await axios.get(`http://localhost/containers/${containerId}/stats`, {
      socketPath: DOCKER_SOCKET_PATH,
      params: { stream: false },
      timeout: RUNTIME_TIMEOUT_MS,
    });
    const stats = res.data;
    const cpuDelta =
      (stats?.cpu_stats?.cpu_usage?.total_usage || 0) -
      (stats?.precpu_stats?.cpu_usage?.total_usage || 0);
    const sysDelta =
      (stats?.cpu_stats?.system_cpu_usage || 0) -
      (stats?.precpu_stats?.system_cpu_usage || 0);
    const numCpus =
      stats?.cpu_stats?.online_cpus ||
      stats?.cpu_stats?.cpu_usage?.percpu_usage?.length ||
      1;
    const cpuPercent =
      sysDelta > 0 && cpuDelta > 0
        ? Math.min(100, Math.round((cpuDelta / sysDelta) * numCpus * 100))
        : 0;

    const memUsage = stats?.memory_stats?.usage || 0;
    const memLimit = stats?.memory_stats?.limit || 1;
    const memoryPercent = Math.min(100, Math.round((memUsage / memLimit) * 100));

    // Sum non-loopback network interface counters from stats.networks
    const netMap = stats?.networks;
    let rxBytes = 0;
    let txBytes = 0;
    let rxPackets = 0;
    let txPackets = 0;
    if (netMap && typeof netMap === "object") {
      Object.keys(netMap).forEach((iface) => {
        if (iface === "lo") return;
        const entry = netMap[iface];
        rxBytes += Number(entry?.rx_bytes || 0);
        txBytes += Number(entry?.tx_bytes || 0);
        rxPackets += Number(entry?.rx_packets || 0);
        txPackets += Number(entry?.tx_packets || 0);
      });
    }

    const parsedReadMs = stats?.read ? Date.parse(stats.read) : NaN;
    const tsMs = Number.isFinite(parsedReadMs) ? parsedReadMs : Date.now();
    const prev = prevContainerNetSamples.get(containerId);

    if (prevContainerNetSamples.size > 200) {
      const cutoff = tsMs - 10 * 60 * 1000;
      prevContainerNetSamples.forEach((sample, key) => {
        if (sample.tsMs < cutoff) {
          prevContainerNetSamples.delete(key);
        }
      });
    }

    let rxBytesPerSec = 0;
    let txBytesPerSec = 0;
    let rxPacketsPerSec = 0;
    let txPacketsPerSec = 0;

    if (
      prev &&
      tsMs > prev.tsMs &&
      rxBytes >= prev.rxBytes &&
      txBytes >= prev.txBytes &&
      rxPackets >= prev.rxPackets &&
      txPackets >= prev.txPackets
    ) {
      const elapsedSec = (tsMs - prev.tsMs) / 1000;
      if (elapsedSec >= 0.05) {
        rxBytesPerSec = Math.max(0, Math.round((rxBytes - prev.rxBytes) / elapsedSec));
        txBytesPerSec = Math.max(0, Math.round((txBytes - prev.txBytes) / elapsedSec));
        rxPacketsPerSec = Math.max(0, Math.round((rxPackets - prev.rxPackets) / elapsedSec));
        txPacketsPerSec = Math.max(0, Math.round((txPackets - prev.txPackets) / elapsedSec));
      }
    }

    if (!prev || tsMs > prev.tsMs || rxBytes < prev.rxBytes || txBytes < prev.txBytes) {
      prevContainerNetSamples.set(containerId, {
        tsMs,
        rxBytes,
        txBytes,
        rxPackets,
        txPackets,
      });
    }

    return {
      cpuPercent,
      memoryPercent,
      rxBytesPerSec,
      txBytesPerSec,
      rxPacketsPerSec,
      txPacketsPerSec,
    };
  } catch {
    return ZERO_CONTAINER_STATS;
  }
}

/**
 * Fetches container RestartCount via Docker Engine container inspect API.
 */
async function fetchDockerContainerRestartCount(containerId: string): Promise<number> {
  try {
    const res = await axios.get(`http://localhost/containers/${containerId}/json`, {
      socketPath: DOCKER_SOCKET_PATH,
      timeout: RUNTIME_TIMEOUT_MS,
    });
    const count = Number(res.data?.RestartCount ?? 0);
    return Number.isFinite(count) && count >= 0 ? count : 0;
  } catch {
    return 0;
  }
}

/**
 * Discovers live JasmineGraph engine containers via the local Docker Engine Unix socket.
 */
async function discoverDockerRuntime(
  clusterHost: string
): Promise<IRuntimeDiscoveryResult | null> {
  if (!fs.existsSync(DOCKER_SOCKET_PATH)) return null;

  try {
    const res = await axios.get("http://localhost/containers/json", {
      socketPath: DOCKER_SOCKET_PATH,
      params: { all: 1 },
      timeout: RUNTIME_TIMEOUT_MS,
    });
    const containers: any[] = Array.isArray(res.data) ? res.data : [];

    // Filter to actual JasmineGraph engine containers (master & workers)
    const jgContainers = containers.filter((c) => {
      const name = (c.Names?.[0] || "").replace(/^\//, "").toLowerCase();
      const image = (c.Image || "").toLowerCase();
      if (EXCLUDED_CONTAINER_PREFIXES.some((p) => name.startsWith(p))) {
        return false;
      }
      return image === "jasminegraph" || image.startsWith("jasminegraph:");
    });

    if (jgContainers.length === 0) return null;

    // Only bind these live Docker containers if clusterHost matches one of their IPs
    // or is a Docker-local cluster (prevents overwriting unrelated simulated clusters)
    const allIps = jgContainers.flatMap((c) =>
      Object.values(c.NetworkSettings?.Networks || {}).map((n: any) => n?.IPAddress)
    );
    const hostMatchesContainer =
      allIps.includes(clusterHost) ||
      clusterHost.toLowerCase().includes("docker") ||
      clusterHost.startsWith("172.28.");

    if (!hostMatchesContainer) return null;

    const dockerHostName = await fetchDockerHostName();
    const nowMs = Date.now();
    const nodes: INodeMetric[] = await Promise.all(
      jgContainers.map(async (c, idx) => {
        const cleanName = (c.Names?.[0] || `jg-node-${idx}`).replace(/^\//, "");
        const networks = c.NetworkSettings?.Networks || {};
        const networkName = Object.keys(networks)[0] || "jasminenet";
        const rawIp = Object.values(networks)
          .map((n: any) => (typeof n?.IPAddress === "string" ? n.IPAddress.trim() : ""))
          .find((ip) => ip.length > 0 && ip !== "0.0.0.0");
        const ipAddress = rawIp || "—";
        const isRunning = c.State === "running";
        if (!isRunning) {
          prevContainerNetSamples.delete(c.Id);
        }
        const [stats, restarts] = await Promise.all([
          isRunning
            ? fetchDockerContainerStats(c.Id)
            : Promise.resolve(ZERO_CONTAINER_STATS),
          fetchDockerContainerRestartCount(c.Id),
        ]);

        const status: NodeHealthStatus = !isRunning
          ? "Down"
          : stats.cpuPercent >= 85
          ? "Degraded"
          : "Healthy";

        const isMaster =
          cleanName.includes("master") ||
          cleanName.includes("jasminegraph-jasminegraph") ||
          (ipAddress !== "—" && ipAddress === clusterHost);

        const uptimeMs = c.Created ? nowMs - c.Created * 1000 : 0;
        const containerHostName =
          c.Labels?.["jasminegraph.host"] ||
          c.Labels?.["com.docker.swarm.node.id"] ||
          dockerHostName;

        return {
          nodeId: cleanName,
          role: isMaster ? "Master" : "Worker",
          hostName: containerHostName,
          containerName: cleanName,
          network: networkName,
          ipAddress,
          status,
          cpuPercent: stats.cpuPercent,
          memoryPercent: stats.memoryPercent,
          uptime: isRunning ? formatDuration(uptimeMs) : "exited",
          restarts,
          age: formatDuration(uptimeMs),
          rxBytesPerSec: stats.rxBytesPerSec,
          txBytesPerSec: stats.txBytesPerSec,
          rxPacketsPerSec: stats.rxPacketsPerSec,
          txPacketsPerSec: stats.txPacketsPerSec,
        };
      })
    );

    const masterNodes = nodes.filter((n) => n.role === "Master");
    const workerNodes = nodes.filter((n) => n.role === "Worker");
    // Ensure at least one master node if none matched the master heuristic
    if (masterNodes.length === 0 && workerNodes.length > 0) {
      const promoted = workerNodes.shift()!;
      promoted.role = "Master";
      masterNodes.push(promoted);
    }

    const runningCount = nodes.filter((n) => n.status !== "Down").length;
    const exitedCount = nodes.length - runningCount;
    const firstContainer = jgContainers[0];
    const dockerNetwork =
      Object.keys(firstContainer.NetworkSettings?.Networks || {})[0] || "jasminenet";
    const composeProject =
      firstContainer.Labels?.["com.docker.compose.project"] || "jasminegraph";

    return {
      platform: "Docker",
      masterNodes,
      workerNodes,
      deploymentSummary: {
        platform: "Docker",
        dockerNetwork,
        dockerNetworkType: "bridge network",
        composeProject,
        composeContainersSummary: `${masterNodes.length} master + ${workerNodes.length} worker containers`,
        imageTag: firstContainer.Image || "jasminegraph:latest",
        imageSource: "local Docker daemon",
        unitsReadyText: `${runningCount} / ${nodes.length}`,
        unitsSubText:
          exitedCount > 0 ? `${exitedCount} exited (see below)` : "all containers healthy",
      },
    };
  } catch (err: any) {
    console.warn(`[RuntimeAdapter] Docker discovery unavailable: ${err?.message || err}`);
    return null;
  }
}

/**
 * Discovers live JasmineGraph pods via the in-cluster Kubernetes API (when running inside K8s).
 */
async function discoverKubernetesRuntime(): Promise<IRuntimeDiscoveryResult | null> {
  const k8sHost = process.env.KUBERNETES_SERVICE_HOST;
  const k8sPort = process.env.KUBERNETES_SERVICE_PORT || "443";
  const tokenPath = "/var/run/secrets/kubernetes.io/serviceaccount/token";
  if (!k8sHost || !fs.existsSync(tokenPath)) return null;

  try {
    const token = fs.readFileSync(tokenPath, "utf8").trim();
    const namespace = process.env.KUBERNETES_NAMESPACE || "jasminegraph";
    const caPath = "/var/run/secrets/kubernetes.io/serviceaccount/ca.crt";
    const httpsAgent = new https.Agent({
      ca: fs.existsSync(caPath) ? fs.readFileSync(caPath) : undefined,
      rejectUnauthorized: fs.existsSync(caPath),
    });

    const res = await axios.get(
      `https://${k8sHost}:${k8sPort}/api/v1/namespaces/${namespace}/pods`,
      {
        headers: { Authorization: `Bearer ${token}` },
        httpsAgent,
        timeout: RUNTIME_TIMEOUT_MS,
      }
    );

    const pods: any[] = (res.data?.items || []).filter((p: any) => {
      const name = (p.metadata?.name || "").toLowerCase();
      return name.includes("jasminegraph") && !name.includes("jasminegraph-ui");
    });

    if (pods.length === 0) return null;

    const nowMs = Date.now();
    const nodes: INodeMetric[] = pods.map((p: any) => {
      const podName: string = p.metadata?.name || "jasminegraph-pod";
      const phase: string = p.status?.phase || "Unknown";
      const containerStatus = p.status?.containerStatuses?.[0];
      const ready = Boolean(containerStatus?.ready);
      const restarts = containerStatus?.restartCount || 0;
      const startMs = p.status?.startTime ? Date.parse(p.status.startTime) : nowMs;
      const age = formatDuration(nowMs - startMs);
      const isMaster = podName.toLowerCase().includes("master");

      const status: NodeHealthStatus =
        phase !== "Running" ? "Down" : !ready || restarts > 2 ? "Degraded" : "Healthy";

      const rawPodIp = typeof p.status?.podIP === "string" ? p.status.podIP.trim() : "";
      const k8sNodeHost =
        (typeof p.spec?.nodeName === "string" && p.spec.nodeName.trim()) ||
        (typeof p.status?.hostIP === "string" && p.status.hostIP.trim()) ||
        "k8s-node";

      return {
        nodeId: podName,
        role: isMaster ? "Master" : "Worker",
        hostName: k8sNodeHost,
        podName,
        namespace,
        ipAddress: rawPodIp && rawPodIp !== "0.0.0.0" ? rawPodIp : "—",
        status,
        cpuPercent: 0,
        memoryPercent: 0,
        uptime: age,
        restarts,
        age,
      };
    });

    const masterNodes = nodes.filter((n) => n.role === "Master");
    const workerNodes = nodes.filter((n) => n.role === "Worker");
    const readyCount = nodes.filter((n) => n.status === "Healthy").length;
    const totalRestarts = nodes.reduce((sum, n) => sum + (n.restarts || 0), 0);
    const imageTag =
      pods[0]?.spec?.containers?.[0]?.image || "jasminegraph:latest";

    return {
      platform: "Kubernetes",
      masterNodes,
      workerNodes,
      deploymentSummary: {
        platform: "Kubernetes",
        namespace,
        namespaceDescription: "active Kubernetes namespace",
        workloadKind: "StatefulSet",
        workloadReplicasSummary: `${masterNodes.length} master + ${workerNodes.length} worker replicas`,
        imageTag,
        imageSource: "Kubernetes cluster",
        unitsReadyText: `${readyCount} / ${nodes.length}`,
        unitsSubText: `${totalRestarts} restarts`,
      },
    };
  } catch (err: any) {
    console.warn(`[RuntimeAdapter] Kubernetes discovery unavailable: ${err?.message || err}`);
    return null;
  }
}

/**
 * Discovers live runtime nodes & deployment metadata from Kubernetes or Docker.
 * Returns null if neither orchestrator reports matching JasmineGraph compute units.
 */
export async function discoverClusterRuntime(
  clusterHost: string
): Promise<IRuntimeDiscoveryResult | null> {
  const k8sResult = await discoverKubernetesRuntime();
  if (k8sResult) return k8sResult;
  return discoverDockerRuntime(clusterHost);
}
