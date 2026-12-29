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
import axios from "axios";
import {
  ClusterPlatformType,
  IDeploymentSummary,
  INodeMetric,
  NodeHealthStatus,
} from "../../models/observability.model";

const DOCKER_SOCKET_PATH = process.env.DOCKER_SOCKET_PATH || "/var/run/docker.sock";
const RUNTIME_TIMEOUT_MS = 2500;
const K8S_SA_DIR = "/var/run/secrets/kubernetes.io/serviceaccount";
const MASTER_FRONTEND_PORT = 7776;
const RESTART_DEGRADED_THRESHOLD = 2;
const CPU_DEGRADED_THRESHOLD = 85;
// Exited containers older than this are hidden so past runs don't clutter the list
const STOPPED_VISIBLE_MS = Number(process.env.STOPPED_CONTAINER_WINDOW_MIN || 60) * 60000;

// Supporting infra containers/pods that should NOT be treated as JasmineGraph compute nodes
const EXCLUDED_NAME_PREFIXES = [
  "jasminegraph-ui-",
  "jasminegraph-grafana",
  "jasminegraph-loki",
  "jasminegraph-tempo",
  "jasminegraph-alloy",
  "jasminegraph-kafka",
  "jasminegraph-pushgateway",
  "jasminegraph-ollama",
];
const EXCLUDED_POD_KEYWORDS = ["-ui-", "pushgateway", "prometheus", "grafana", "loki", "alloy", "kafka"];

export interface IRuntimeDiscoveryResult {
  platform: ClusterPlatformType;
  masterNodes: INodeMetric[];
  workerNodes: INodeMetric[];
  deploymentSummary: IDeploymentSummary;
}

interface IDockerContainer {
  Id: string;
  Names?: string[];
  Image?: string;
  State?: string;
  Created?: number;
  Labels?: Record<string, string>;
  Ports?: Array<{ PrivatePort?: number; PublicPort?: number; IP?: string }>;
  NetworkSettings?: { Networks?: Record<string, { IPAddress?: string }> };
}

interface IDockerStats {
  cpu_stats?: {
    cpu_usage?: { total_usage?: number; percpu_usage?: number[] };
    system_cpu_usage?: number;
    online_cpus?: number;
  };
  precpu_stats?: { cpu_usage?: { total_usage?: number }; system_cpu_usage?: number };
  memory_stats?: { usage?: number; limit?: number };
}

interface IDockerInspect {
  RestartCount?: number;
  State?: { StartedAt?: string; FinishedAt?: string };
}

interface IK8sPod {
  metadata?: {
    name?: string;
    ownerReferences?: Array<{ kind?: string }>;
  };
  spec?: {
    containers?: Array<{
      image?: string;
      resources?: { limits?: Record<string, string>; requests?: Record<string, string> };
    }>;
  };
  status?: {
    phase?: string;
    podIP?: string;
    startTime?: string;
    containerStatuses?: Array<{ ready?: boolean; restartCount?: number }>;
  };
}

interface IK8sPodMetrics {
  metadata?: { name?: string };
  containers?: Array<{ usage?: { cpu?: string; memory?: string } }>;
}

interface IDockerSample {
  cpuPercent: number;
  memoryPercent: number;
}

/**
 * Formats elapsed milliseconds into compact uptime/age string (e.g. "2d 4h", "3h 12m").
 */
export function formatDuration(ms: number): string {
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
 * Parses a Kubernetes CPU quantity ("250m", "1234567n", "2") into cores.
 */
export function parseCpuCores(q?: string): number | null {
  if (!q) return null;
  const m = /^([0-9.]+)(n|u|m)?$/.exec(q.trim());
  if (!m) return null;
  const v = parseFloat(m[1]);
  const scale = m[2] === "n" ? 1e-9 : m[2] === "u" ? 1e-6 : m[2] === "m" ? 1e-3 : 1;
  return v * scale;
}

/**
 * Parses a Kubernetes memory quantity ("128974848", "123Ki", "1Gi", "1G") into bytes.
 */
export function parseMemoryBytes(q?: string): number | null {
  if (!q) return null;
  const m = /^([0-9.]+)(Ki|Mi|Gi|Ti|k|M|G|T)?$/.exec(q.trim());
  if (!m) return null;
  const units: Record<string, number> = {
    Ki: 1024,
    Mi: 1024 ** 2,
    Gi: 1024 ** 3,
    Ti: 1024 ** 4,
    k: 1e3,
    M: 1e6,
    G: 1e9,
    T: 1e12,
  };
  return parseFloat(m[1]) * (m[2] ? units[m[2]] : 1);
}

function clampPercent(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 0;
}

function dockerGet<T>(path: string, params?: Record<string, string | number>): Promise<T> {
  return axios
    .get<T>(`http://localhost${path}`, {
      socketPath: DOCKER_SOCKET_PATH,
      params,
      timeout: RUNTIME_TIMEOUT_MS,
    })
    .then((res) => res.data);
}

/**
 * Fetches live CPU % and memory % for one container (Docker Engine stats API).
 */
async function fetchDockerContainerStats(containerId: string): Promise<IDockerSample> {
  const empty: IDockerSample = {
    cpuPercent: 0,
    memoryPercent: 0,
  };
  try {
    const stats = await dockerGet<IDockerStats>(`/containers/${containerId}/stats`, {
      stream: "false",
    });
    const cpuDelta =
      (stats.cpu_stats?.cpu_usage?.total_usage || 0) -
      (stats.precpu_stats?.cpu_usage?.total_usage || 0);
    const sysDelta =
      (stats.cpu_stats?.system_cpu_usage || 0) - (stats.precpu_stats?.system_cpu_usage || 0);
    const numCpus =
      stats.cpu_stats?.online_cpus || stats.cpu_stats?.cpu_usage?.percpu_usage?.length || 1;
    const cpuPercent = sysDelta > 0 && cpuDelta > 0 ? clampPercent((cpuDelta / sysDelta) * numCpus * 100) : 0;
    const memLimit = stats.memory_stats?.limit || 1;
    return {
      cpuPercent,
      memoryPercent: clampPercent(((stats.memory_stats?.usage || 0) / memLimit) * 100),
    };
  } catch {
    return empty;
  }
}

/**
 * Restart count and real start time for a container (not included in the list API).
 */
async function fetchDockerInspect(containerId: string): Promise<IDockerInspect> {
  try {
    return await dockerGet<IDockerInspect>(`/containers/${containerId}/json`);
  } catch {
    return {};
  }
}

function isInfraContainer(name: string): boolean {
  return EXCLUDED_NAME_PREFIXES.some((p) => name.startsWith(p));
}

const containerName = (c: IDockerContainer): string => (c.Names?.[0] || "").replace(/^\//, "");

const containerNetworks = (c: IDockerContainer): string[] => Object.keys(c.NetworkSettings?.Networks || {});

/** A JasmineGraph master exposes the UI frontend port (7776) or is named like one. */
export function isMasterContainer(c: IDockerContainer): boolean {
  const name = containerName(c).toLowerCase();
  return (
    Boolean(c.Ports?.some((p) => p.PrivatePort === MASTER_FRONTEND_PORT)) ||
    name.includes("master") ||
    name.includes("jasminegraph-jasminegraph")
  );
}

/** Exact address match: container IP, container name or compose service name. */
function matchesClusterHost(c: IDockerContainer, host: string): boolean {
  const h = host.trim().toLowerCase();
  const ips = Object.values(c.NetworkSettings?.Networks || {}).map((n) => n.IPAddress);
  const service = (c.Labels?.["com.docker.compose.service"] || "").toLowerCase();
  return ips.includes(host) || containerName(c).toLowerCase() === h || (Boolean(service) && service === h);
}

/** Weaker match: the cluster port is published on the Docker host (host is then the Docker host's own address). */
function matchesClusterPort(c: IDockerContainer, port: number): boolean {
  return Boolean(c.Ports?.some((p) => p.PublicPort === port));
}

/**
 * A stopped container created before the current master started belongs to an earlier run
 * (the master spawns fresh, randomly named workers on every start), so it is not part of the cluster now.
 */
export function isFromPreviousRun(c: IDockerContainer, masterStartMs: number): boolean {
  if (c.State === "running" || !Number.isFinite(masterStartMs) || masterStartMs <= 0) return false;
  return Boolean(c.Created) && (c.Created as number) * 1000 < masterStartMs;
}

/**
 * Restricts the host's JasmineGraph containers to the ones that belong to one cluster:
 * its master (matched by the cluster's host/port) plus the workers sharing a Docker network with it.
 * Returns an empty list when no master can be attributed to the cluster, instead of guessing.
 */
export function selectClusterContainers(
  all: IDockerContainer[],
  host: string,
  port: number
): IDockerContainer[] {
  const masters = all.filter(isMasterContainer);
  // An exact host match beats a published-port match, which can be shared between clusters
  const byHost = masters.filter((c) => matchesClusterHost(c, host));
  const byPort = masters.filter((c) => matchesClusterPort(c, port));
  // Single-cluster hosts: an unambiguous lone master is safe to use even if the address is an alias
  const master = byHost[0] ?? byPort[0] ?? (masters.length === 1 ? masters[0] : undefined);
  if (!master) return [];
  const networks = new Set(containerNetworks(master));
  return all.filter(
    (c) =>
      c === master ||
      (!isMasterContainer(c) && containerNetworks(c).some((n) => networks.has(n)))
  );
}

/**
 * Discovers live JasmineGraph engine containers via the local Docker Engine Unix socket.
 */
async function discoverDockerRuntime(
  clusterHost: string,
  clusterPort: number
): Promise<IRuntimeDiscoveryResult | null> {
  if (!fs.existsSync(DOCKER_SOCKET_PATH)) return null;

  try {
    const containers = await dockerGet<IDockerContainer[]>("/containers/json", { all: 1 });
    const engineContainers = (Array.isArray(containers) ? containers : []).filter((c) => {
      const name = containerName(c).toLowerCase();
      const image = (c.Image || "").toLowerCase();
      return !isInfraContainer(name) && (image === "jasminegraph" || image.startsWith("jasminegraph:"));
    });
    const jgContainers = selectClusterContainers(engineContainers, clusterHost, clusterPort);
    if (jgContainers.length === 0) return null;

    const nowMs = Date.now();
    const masterContainer = jgContainers.find(isMasterContainer) ?? jgContainers[0];
    const masterInspect = await fetchDockerInspect(masterContainer.Id);
    const masterStartMs = masterInspect.State?.StartedAt ? Date.parse(masterInspect.State.StartedAt) : NaN;
    const current = jgContainers.filter((c) => c === masterContainer || !isFromPreviousRun(c, masterStartMs));

    const discovered = await Promise.all(
      current.map(async (c, idx): Promise<INodeMetric | null> => {
        const cleanName = (c.Names?.[0] || `jg-node-${idx}`).replace(/^\//, "");
        const networks = c.NetworkSettings?.Networks || {};
        const networkName = Object.keys(networks)[0] || "jasminenet";
        const ipAddress = networks[networkName]?.IPAddress || "0.0.0.0";
        const isRunning = c.State === "running";
        const [stats, inspect] = await Promise.all([
          isRunning ? fetchDockerContainerStats(c.Id) : Promise.resolve(null),
          fetchDockerInspect(c.Id),
        ]);
        // Hide containers that stopped long ago (leftovers from earlier runs)
        const finishedMs = inspect.State?.FinishedAt ? Date.parse(inspect.State.FinishedAt) : NaN;
        if (!isRunning && Number.isFinite(finishedMs) && finishedMs > 0 && nowMs - finishedMs > STOPPED_VISIBLE_MS) {
          return null;
        }
        const restarts = inspect.RestartCount ?? 0;
        const cpuPercent = stats?.cpuPercent ?? 0;

        const status: NodeHealthStatus = !isRunning
          ? "Down"
          : cpuPercent >= CPU_DEGRADED_THRESHOLD || restarts > RESTART_DEGRADED_THRESHOLD
          ? "Degraded"
          : "Healthy";

        const isMaster = isMasterContainer(c) || ipAddress === clusterHost;

        const startMs = inspect.State?.StartedAt ? Date.parse(inspect.State.StartedAt) : NaN;
        const uptimeMs = Number.isFinite(startMs) && startMs > 0 ? nowMs - startMs : c.Created ? nowMs - c.Created * 1000 : 0;
        const age = formatDuration(c.Created ? nowMs - c.Created * 1000 : uptimeMs);

        return {
          nodeId: cleanName,
          role: isMaster ? "Master" : "Worker",
          containerName: cleanName,
          network: networkName,
          ipAddress,
          status,
          cpuPercent,
          memoryPercent: stats?.memoryPercent ?? 0,
          uptime: isRunning ? formatDuration(uptimeMs) : "—",
          restarts,
          age,
        } as INodeMetric;
      })
    );
    const nodes = discovered.filter((n): n is INodeMetric => n !== null);
    if (nodes.length === 0) return null;

    const masterNodes = nodes.filter((n) => n.role === "Master");
    const workerNodes = nodes.filter((n) => n.role === "Worker");

    const runningCount = nodes.filter((n) => n.status !== "Down").length;
    const exitedCount = nodes.length - runningCount;
    const first = jgContainers.find(isMasterContainer) ?? jgContainers[0];
    const imageTag = first.Image || "jasminegraph:latest";

    return {
      platform: "Docker",
      masterNodes,
      workerNodes,
      deploymentSummary: {
        platform: "Docker",
        dockerNetwork: Object.keys(first.NetworkSettings?.Networks || {})[0] || "jasminenet",
        dockerNetworkType: "bridge network",
        composeProject: first.Labels?.["com.docker.compose.project"] || "jasminegraph",
        composeContainersSummary: `${masterNodes.length} master + ${workerNodes.length} worker containers`,
        imageTag,
        imageSource: "local Docker daemon",
        unitsReadyText: `${runningCount} / ${nodes.length}`,
        unitsSubText: exitedCount > 0 ? `${exitedCount} exited (see below)` : "all containers up",
      },
    };
  } catch (err) {
    console.warn(`[RuntimeAdapter] Docker discovery unavailable: ${err instanceof Error ? err.message : err}`);
    return null;
  }
}

/**
 * Extracts the namespace from a service DNS name such as "jasminegraph-master-service.prod[.svc.cluster.local]".
 * Returns null for IPs and bare service names.
 */
export function namespaceFromHost(host: string): string | null {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null;
  const m = /^[a-z0-9-]+\.([a-z0-9-]+)(\.svc(\..*)?)?$/i.exec(host.trim());
  return m ? m[1] : null;
}

function resolveK8sNamespace(clusterHost: string): string {
  const fromHost = namespaceFromHost(clusterHost);
  if (fromHost) return fromHost;
  if (process.env.KUBERNETES_NAMESPACE) return process.env.KUBERNETES_NAMESPACE;
  const nsFile = `${K8S_SA_DIR}/namespace`;
  try {
    if (fs.existsSync(nsFile)) return fs.readFileSync(nsFile, "utf8").trim() || "default";
  } catch {
    /* fall through */
  }
  return "default";
}

/**
 * CPU/memory % per pod from metrics-server, relative to the pod's limits (or requests).
 * Returns an empty map when metrics-server is unavailable; callers fall back to Prometheus.
 */
async function fetchK8sPodUsage(
  base: string,
  namespace: string,
  headers: Record<string, string>,
  httpsAgent: https.Agent,
  pods: IK8sPod[]
): Promise<Map<string, { cpuPercent: number; memoryPercent: number }>> {
  const usage = new Map<string, { cpuPercent: number; memoryPercent: number }>();
  try {
    const res = await axios.get<{ items?: IK8sPodMetrics[] }>(
      `${base}/apis/metrics.k8s.io/v1beta1/namespaces/${namespace}/pods`,
      { headers, httpsAgent, timeout: RUNTIME_TIMEOUT_MS }
    );
    for (const m of res.data?.items || []) {
      const name = m.metadata?.name;
      const pod = pods.find((p) => p.metadata?.name === name);
      if (!name || !pod) continue;
      const cpuUsed = (m.containers || []).reduce((s, c) => s + (parseCpuCores(c.usage?.cpu) || 0), 0);
      const memUsed = (m.containers || []).reduce((s, c) => s + (parseMemoryBytes(c.usage?.memory) || 0), 0);
      const res0 = pod.spec?.containers?.[0]?.resources;
      const cpuCap = parseCpuCores(res0?.limits?.cpu) || parseCpuCores(res0?.requests?.cpu);
      const memCap = parseMemoryBytes(res0?.limits?.memory) || parseMemoryBytes(res0?.requests?.memory);
      usage.set(name, {
        cpuPercent: cpuCap ? clampPercent((cpuUsed / cpuCap) * 100) : 0,
        memoryPercent: memCap ? clampPercent((memUsed / memCap) * 100) : 0,
      });
    }
  } catch {
    /* metrics-server not installed or not permitted */
  }
  return usage;
}

/**
 * Maps a pod's owner reference to the workload kind (Pod -> ReplicaSet means Deployment).
 */
function resolveWorkloadKind(pods: IK8sPod[]): string {
  const owner = pods.map((p) => p.metadata?.ownerReferences?.[0]?.kind).find(Boolean);
  if (!owner) return "Pod";
  return owner === "ReplicaSet" ? "Deployment" : owner;
}

/**
 * Discovers live JasmineGraph pods via the in-cluster Kubernetes API (when running inside K8s).
 */
async function discoverKubernetesRuntime(clusterHost: string): Promise<IRuntimeDiscoveryResult | null> {
  const k8sHost = process.env.KUBERNETES_SERVICE_HOST;
  const k8sPort = process.env.KUBERNETES_SERVICE_PORT || "443";
  const tokenPath = `${K8S_SA_DIR}/token`;
  if (!k8sHost || !fs.existsSync(tokenPath)) return null;

  try {
    const token = fs.readFileSync(tokenPath, "utf8").trim();
    const namespace = resolveK8sNamespace(clusterHost);
    const caPath = `${K8S_SA_DIR}/ca.crt`;
    const httpsAgent = new https.Agent({
      ca: fs.existsSync(caPath) ? fs.readFileSync(caPath) : undefined,
      rejectUnauthorized: fs.existsSync(caPath),
    });
    const base = `https://${k8sHost}:${k8sPort}`;
    const headers = { Authorization: `Bearer ${token}` };

    const res = await axios.get<{ items?: IK8sPod[] }>(`${base}/api/v1/namespaces/${namespace}/pods`, {
      headers,
      httpsAgent,
      timeout: RUNTIME_TIMEOUT_MS,
    });

    const pods = (res.data?.items || []).filter((p) => {
      const name = (p.metadata?.name || "").toLowerCase();
      return name.includes("jasminegraph") && !EXCLUDED_POD_KEYWORDS.some((k) => name.includes(k));
    });
    if (pods.length === 0) return null;

    const usage = await fetchK8sPodUsage(base, namespace, headers, httpsAgent, pods);
    const nowMs = Date.now();
    const nodes: INodeMetric[] = pods.map((p) => {
      const podName = p.metadata?.name || "jasminegraph-pod";
      const phase = p.status?.phase || "Unknown";
      const cs = p.status?.containerStatuses?.[0];
      const restarts = cs?.restartCount || 0;
      const startMs = p.status?.startTime ? Date.parse(p.status.startTime) : nowMs;
      const age = formatDuration(nowMs - startMs);
      const live = usage.get(podName);
      const status: NodeHealthStatus =
        phase !== "Running"
          ? "Down"
          : !cs?.ready || restarts > RESTART_DEGRADED_THRESHOLD || (live?.cpuPercent ?? 0) >= CPU_DEGRADED_THRESHOLD
          ? "Degraded"
          : "Healthy";
      return {
        nodeId: podName,
        role: podName.toLowerCase().includes("master") ? "Master" : "Worker",
        podName,
        namespace,
        ipAddress: p.status?.podIP || "0.0.0.0",
        status,
        cpuPercent: live?.cpuPercent ?? 0,
        memoryPercent: live?.memoryPercent ?? 0,
        uptime: phase === "Running" ? age : "—",
        restarts,
        age,
      } as INodeMetric;
    });

    const masterNodes = nodes.filter((n) => n.role === "Master");
    const workerNodes = nodes.filter((n) => n.role === "Worker");
    const readyCount = nodes.filter((n) => n.status === "Healthy").length;
    const totalRestarts = nodes.reduce((sum, n) => sum + (n.restarts || 0), 0);

    return {
      platform: "Kubernetes",
      masterNodes,
      workerNodes,
      deploymentSummary: {
        platform: "Kubernetes",
        namespace,
        namespaceDescription: "active Kubernetes namespace",
        workloadKind: resolveWorkloadKind(pods),
        workloadReplicasSummary: `${masterNodes.length} master + ${workerNodes.length} worker replicas`,
        imageTag: pods[0]?.spec?.containers?.[0]?.image || "jasminegraph:latest",
        imageSource: "Kubernetes cluster",
        unitsReadyText: `${readyCount} / ${nodes.length}`,
        unitsSubText: `${totalRestarts} restarts`,
      },
    };
  } catch (err) {
    console.warn(`[RuntimeAdapter] Kubernetes discovery unavailable: ${err instanceof Error ? err.message : err}`);
    return null;
  }
}

/**
 * Discovers live runtime nodes & deployment metadata from Kubernetes (when the backend runs
 * in-cluster) or Docker. Returns null if neither reports matching JasmineGraph compute units.
 */
export async function discoverClusterRuntime(
  clusterHost: string,
  clusterPort: number
): Promise<IRuntimeDiscoveryResult | null> {
  const k8sResult = await discoverKubernetesRuntime(clusterHost);
  if (k8sResult) return k8sResult;
  return discoverDockerRuntime(clusterHost, clusterPort);
}
