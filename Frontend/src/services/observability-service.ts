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

import {
  IClusterObservabilityData,
  INodeMetric,
  INetworkLinkMetric,
  IDeploymentSummary,
  IAggregateResourceMetrics,
  ILogEntry,
} from "@/types/observability-types";
import { authApi } from "./axios";

/**
 * Service to fetch live cluster observability metrics and logs
 * from /backend/clusters/:id/observability endpoints.
 */

export async function getClusterObservabilityMetrics(
  clusterId: string | number,
  token?: string | null
): Promise<IClusterObservabilityData | null> {
  try {
    const config: any = {};
    if (token) {
      config.headers = { Authorization: `Bearer ${token}` };
    }
    const res = await authApi.get(`/backend/clusters/${clusterId}/observability`, config);
    return res?.data?.data ?? null;
  } catch (err) {
    console.error(`[Observability] Failed to fetch overview for cluster ${clusterId}:`, err);
    return null;
  }
}

export async function getNodeMetrics(
  clusterId: string | number,
  token?: string | null
): Promise<{ masterNodes: INodeMetric[]; workerNodes: INodeMetric[] }> {
  try {
    const config: any = {};
    if (token) {
      config.headers = { Authorization: `Bearer ${token}` };
    }
    const res = await authApi.get(`/backend/clusters/${clusterId}/observability/nodes`, config);
    if (res?.data?.data) {
      return res.data.data;
    }
  } catch (err) {
    console.error(`[Observability] Failed to fetch nodes for cluster ${clusterId}:`, err);
  }
  return { masterNodes: [], workerNodes: [] };
}

export async function getNetworkTopologyMetrics(
  clusterId: string | number,
  token?: string | null
): Promise<INetworkLinkMetric[]> {
  try {
    const config: any = {};
    if (token) {
      config.headers = { Authorization: `Bearer ${token}` };
    }
    const res = await authApi.get(`/backend/clusters/${clusterId}/observability/network`, config);
    if (res?.data?.data?.links) {
      return res.data.data.links;
    }
  } catch (err) {
    console.error(`[Observability] Failed to fetch network links for cluster ${clusterId}:`, err);
  }
  return [];
}

export async function getDeploymentMetrics(
  clusterId: string | number,
  token?: string | null
): Promise<{
  summary: IDeploymentSummary | null;
  aggregate: IAggregateResourceMetrics;
  nodes: INodeMetric[];
}> {
  try {
    const config: any = {};
    if (token) {
      config.headers = { Authorization: `Bearer ${token}` };
    }
    const res = await authApi.get(`/backend/clusters/${clusterId}/observability/deployment`, config);
    if (res?.data?.data) {
      return {
        summary: res.data.data.summary ?? null,
        aggregate: res.data.data.aggregateMetrics ?? {
          cpuCurrent: 0,
          cpuHistory: [],
          memoryCurrent: 0,
          memoryHistory: [],
        },
        nodes: res.data.data.nodes ?? [],
      };
    }
  } catch (err) {
    console.error(`[Observability] Failed to fetch deployment for cluster ${clusterId}:`, err);
  }
  return {
    summary: null,
    aggregate: { cpuCurrent: 0, cpuHistory: [], memoryCurrent: 0, memoryHistory: [] },
    nodes: [],
  };
}

export async function getClusterLogs(
  clusterId: string | number,
  token?: string | null,
  node?: string,
  level?: string
): Promise<ILogEntry[]> {
  try {
    const config: any = { params: {} };
    if (token) {
      config.headers = { Authorization: `Bearer ${token}` };
    }
    if (node && node !== "all") config.params.node = node;
    if (level && level !== "all") config.params.level = level;

    const res = await authApi.get(`/backend/clusters/${clusterId}/observability/logs`, config);
    if (res?.data?.data?.logs) {
      return res.data.data.logs;
    }
  } catch (err) {
    console.error(`[Observability] Failed to fetch logs for cluster ${clusterId}:`, err);
  }
  return [];
}

export interface ISystemVersionPayload {
  serverVersion: string;
  serverReleaseVersion: string | null;
  clusterServerVersion: string | null;
  uiVersion: string;
  releaseRepo: string;
}

export async function getSystemVersionInfo(
  clusterId?: string | number | null,
  token?: string | null
): Promise<ISystemVersionPayload | null> {
  try {
    const config: Record<string, unknown> = { params: {} };
    if (clusterId) {
      (config.params as Record<string, unknown>).clusterId = clusterId;
    }
    if (token) {
      config.headers = { Authorization: `Bearer ${token}` };
    }
    const res = await authApi.get("/backend/clusters/version", config);
    return res?.data?.data ?? null;
  } catch (err) {
    console.error("[Observability] Failed to fetch version metadata:", err);
    return null;
  }
}
