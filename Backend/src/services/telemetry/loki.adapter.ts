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
import { IClusterLogEntry, IClusterLogsFilter } from "../../models/observability.model";

const LOKI_URL = process.env.LOKI_URL || "http://jasminegraph-loki-1:3100";
const LOKI_TIMEOUT_MS = 2500;
const LOKI_LOOKBACK_HOURS = Number(process.env.LOKI_LOOKBACK_HOURS || 24);

interface ILokiStreamResult {
  stream: Record<string, string>;
  values: [string, string][];
}

interface ILokiQueryRangeResponse {
  status: string;
  data?: {
    resultType: string;
    result: ILokiStreamResult[];
  };
}

/**
 * Escapes special characters for safe LogQL string literal interpolation.
 */
function escapeLogQLString(input: string): string {
  return input.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * Escapes RE2 regex metacharacters and quotes for safe LogQL regex matcher (=~) interpolation.
 */
function escapeLogQLRegex(input: string): string {
  const regexEscaped = input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return escapeLogQLString(regexEscaped);
}

/**
 * Infers log severity level from a raw log line or stream metadata.
 */
function detectLogLevel(line: string, streamLevel?: string): "INFO" | "WARN" | "ERROR" {
  const candidate = `${streamLevel || ""} ${line}`.toUpperCase();
  if (/\b(ERROR|ERR|FATAL|CRITICAL|EXCEPTION)\b/.test(candidate)) {
    return "ERROR";
  }
  if (/\b(WARN|WARNING)\b/.test(candidate)) {
    return "WARN";
  }
  return "INFO";
}

/**
 * Converts a Loki nanosecond timestamp string to an ISO-8601 string.
 */
function nanoToIso(nanoTs: string): string {
  const ms = Number(BigInt(nanoTs) / BigInt(1_000_000));
  return new Date(ms).toISOString();
}

/**
 * Queries Grafana Loki for live cluster/container logs.
 * Returns null if Loki is unreachable or has no matching log entries,
 * allowing the observability service to fall back gracefully.
 */
export async function fetchLokiLogs(
  clusterName: string,
  filters?: IClusterLogsFilter
): Promise<IClusterLogEntry[] | null> {
  if (!LOKI_URL) return null;

  try {
    const endNs = BigInt(Date.now()) * BigInt(1_000_000);
    const startNs = endNs - BigInt(LOKI_LOOKBACK_HOURS * 3600 * 1000) * BigInt(1_000_000);
    const limit = Math.min(Math.max(filters?.limit || 100, 1), 500);

    // Match JasmineGraph engine containers/pods (excluding observability/UI infra containers)
    let selector =
      '{container=~".*jasminegraph.*", container!~"jasminegraph-(ui|grafana|loki|tempo|alloy|kafka|pushgateway|ollama).*"}';
    if (filters?.node && filters.node !== "all") {
      const safeNode = escapeLogQLRegex(filters.node);
      selector = `{container=~".*${safeNode}.*"}`;
    }

    let query = selector;
    // Apply the level filter inside LogQL so `limit` counts only matching lines
    if (filters?.level === "ERROR") {
      query = `${query} |~ "(?i)\\\\b(error|err|fatal|critical|exception)\\\\b"`;
    } else if (filters?.level === "WARN") {
      query = `${query} |~ "(?i)\\\\b(warn|warning)\\\\b"`;
    }
    if (filters?.search && filters.search.trim().length > 0) {
      const safeSearch = escapeLogQLString(filters.search.trim());
      query = `${query} |= "${safeSearch}"`;
    }

    const res = await axios.get<ILokiQueryRangeResponse>(
      `${LOKI_URL}/loki/api/v1/query_range`,
      {
        params: {
          query,
          start: startNs.toString(),
          end: endNs.toString(),
          limit,
          direction: "backward",
        },
        timeout: LOKI_TIMEOUT_MS,
      }
    );

    const streams = res.data?.data?.result;
    if (!streams || streams.length === 0) {
      return null;
    }

    const entries: IClusterLogEntry[] = [];
    for (const s of streams) {
      const nodeLabel =
        s.stream.pod || s.stream.container || s.stream.service_name || clusterName;
      for (const [ts, line] of s.values) {
        const level = detectLogLevel(line, s.stream.level);
        if (filters?.level && filters.level !== "all" && level !== filters.level) {
          continue;
        }
        entries.push({
          timestamp: nanoToIso(ts),
          level,
          node: nodeLabel,
          msg: line.trim(),
        });
      }
    }

    if (entries.length === 0) {
      return null;
    }

    // Sort newest first
    entries.sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));
    return entries.slice(0, limit);
  } catch (err: any) {
    console.warn(`[LokiAdapter] Unable to query Loki at ${LOKI_URL}: ${err?.message || err}`);
    return null;
  }
}
