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

import net from "net";
import {
  GRAPH_DATA_COMMAND,
  LIST_COMMAND,
  PROPERTIES_COMMAND,
} from "../constants/frontend.server.constants";
import { UTF8_FORMAT } from "../constants/constants";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { TelnetSocket } = require("telnet-stream");

export interface ITelnetConnection {
  host: string;
  port: number;
}

export interface IGraphPartitionItem {
  idpartition: number;
  vertexcount: number;
  edgecount: number;
  central_vertexcount: number;
  central_edgecount: number;
  central_edgecount_with_dups: number;
}

export interface INormalizedGraphItem {
  idgraph: number;
  name: string;
  upload_path: string;
  status: string;
  vertexcount: number;
  edgecount: number;
  centralpartitioncount: number;
  partitions: IGraphPartitionItem[];
  id_algorithm?: number | string;
  is_directed?: string | boolean | number;
}

// Per-host mutex: only one telnet command runs at a time per JasmineGraph instance.
// Shared across graph and observability services to prevent "server is busy" collisions.
const telnetLocks = new Map<string, boolean>();
const telnetWaiters = new Map<string, Array<() => void>>();

export const acquireTelnetLock = (key: string): Promise<void> => {
  if (!telnetLocks.get(key)) {
    telnetLocks.set(key, true);
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    if (!telnetWaiters.has(key)) telnetWaiters.set(key, []);
    telnetWaiters.get(key)!.push(resolve);
  });
};

export const releaseTelnetLock = (key: string): void => {
  const waiters = telnetWaiters.get(key);
  if (waiters && waiters.length > 0) {
    const next = waiters.shift()!;
    if (waiters.length === 0) {
      telnetWaiters.delete(key);
    }
    next();
    return;
  }
  telnetWaiters.delete(key);
  telnetLocks.delete(key);
};

const executeTelnetCommandRaw = (
  connection: ITelnetConnection,
  command: string,
  timeoutMs: number
): Promise<string> => {
  return new Promise((resolve, reject) => {
    const localSocket = net.createConnection(connection.port, connection.host);
    const localTelnetSocket = new TelnetSocket(localSocket);
    let commandOutput = "";
    let settled = false;

    const finalize = (error: Error | null, output: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutRef);
      if (localTelnetSocket?.removeListener) {
        localTelnetSocket.removeListener("data", onData);
        localTelnetSocket.removeListener("error", onError);
      } else if (localTelnetSocket?.off) {
        localTelnetSocket.off("data", onData);
        localTelnetSocket.off("error", onError);
      }
      localSocket.removeListener("error", onError);
      localSocket.removeListener("connect", onConnect);
      localSocket.end();
      if (error) {
        reject(error);
      } else {
        resolve(output);
      }
    };

    const onData = (buffer: Buffer) => {
      commandOutput += buffer.toString(UTF8_FORMAT);
    };

    const onError = (error: Error) => {
      if ((error as NodeJS.ErrnoException).code === "ECONNRESET" && commandOutput.trim()) {
        finalize(null, commandOutput);
      } else {
        finalize(error, commandOutput);
      }
    };

    const onClose = () => {
      finalize(null, commandOutput);
    };

    const onConnect = () => {
      localTelnetSocket.on("do", (option: number) => {
        localTelnetSocket.writeWont(option);
      });
      localTelnetSocket.on("will", (option: number) => {
        localTelnetSocket.writeDont(option);
      });
      localTelnetSocket.on("data", onData);
      localTelnetSocket.on("error", onError);
      localSocket.on("close", onClose);
      localSocket.on("end", onClose);

      localTelnetSocket.write(command + "\n", UTF8_FORMAT);
    };

    const timeoutRef = setTimeout(() => {
      finalize(null, commandOutput);
    }, timeoutMs);

    localSocket.on("connect", onConnect);
    localSocket.on("error", onError);
  });
};

export const executeTelnetCommand = async (
  connection: ITelnetConnection,
  command: string,
  timeoutMs: number
): Promise<string> => {
  const key = `${connection.host}:${connection.port}`;
  await acquireTelnetLock(key);
  try {
    return await executeTelnetCommandRaw(connection, command, timeoutMs);
  } finally {
    releaseTelnetLock(key);
  }
};

export const extractFirstJsonPayload = (rawResponse: string): string | null => {
  const trimmed = rawResponse.trim();
  if (!trimmed) return null;

  const jsonObjectStart = trimmed.indexOf("{");
  const jsonArrayStart = trimmed.indexOf("[");
  const arrayFirst =
    jsonArrayStart !== -1 && (jsonObjectStart === -1 || jsonArrayStart < jsonObjectStart);

  if (arrayFirst) {
    const jsonArrayEnd = trimmed.lastIndexOf("]");
    if (jsonArrayEnd > jsonArrayStart) {
      return trimmed.substring(jsonArrayStart, jsonArrayEnd + 1);
    }
  }

  const jsonObjectEnd = trimmed.lastIndexOf("}");
  if (jsonObjectStart !== -1 && jsonObjectEnd > jsonObjectStart) {
    return trimmed.substring(jsonObjectStart, jsonObjectEnd + 1);
  }

  return null;
};

/**
 * Normalizes JasmineGraph operational status codes across `lst` ("op"/"nop"),
 * `graphv`, and SQLite `graph_status_idstatus` representations.
 */
export const normalizeGraphStatus = (
  rawStatus: unknown,
  rawStatusId?: unknown
): string => {
  if (rawStatus !== undefined && rawStatus !== null && String(rawStatus).trim() !== "") {
    const normalized = String(rawStatus).trim().toLowerCase();
    if (
      normalized === "op" ||
      normalized === "operational" ||
      normalized === "active" ||
      normalized === "ready"
    ) {
      return "op";
    }
    if (
      normalized === "loading" ||
      normalized === "running" ||
      normalized === "streaming" ||
      normalized === "constructing"
    ) {
      return "loading";
    }
    if (
      normalized === "nop" ||
      normalized === "nonoperational" ||
      normalized === "non-operational" ||
      normalized === "inactive" ||
      normalized === "deleted"
    ) {
      return "nop";
    }
  }

  // Fallback to numeric graph_status_idstatus when `status` string is absent
  // In JasmineGraph metadb: 1 = LOADING, 2 = OPERATIONAL, 3 = DELETED / NONOPERATIONAL
  const numericCode =
    rawStatusId !== undefined && rawStatusId !== null
      ? Number(rawStatusId)
      : rawStatus !== undefined && rawStatus !== null
      ? Number(rawStatus)
      : NaN;

  if (!Number.isNaN(numericCode)) {
    if (numericCode === 2) return "op";
    if (numericCode === 1) return "loading";
    return "nop";
  }

  return "op";
};

export const normalizeGraphRecord = (raw: Record<string, unknown>): INormalizedGraphItem => {
  const partitionsRaw = Array.isArray(raw.partitions) ? raw.partitions : [];
  const partitions: IGraphPartitionItem[] = partitionsRaw.map((p: Record<string, unknown>) => ({
    idpartition: Number(p.idpartition ?? 0),
    vertexcount: Number(p.vertexcount ?? p.vertexCount ?? 0),
    edgecount: Number(p.edgecount ?? p.edgeCount ?? 0),
    central_vertexcount: Number(p.central_vertexcount ?? 0),
    central_edgecount: Number(p.central_edgecount ?? 0),
    central_edgecount_with_dups: Number(p.central_edgecount_with_dups ?? 0),
  }));

  const partitionVertexSum = partitions.reduce((sum, p) => sum + (p.vertexcount || 0), 0);
  const partitionEdgeSum = partitions.reduce(
    (sum, p) => sum + (p.edgecount || 0) + (p.central_edgecount || 0),
    0
  );

  const explicitVertices = Number(raw.vertexcount ?? raw.vertexCount ?? 0);
  const explicitEdges = Number(raw.edgecount ?? raw.edgeCount ?? 0);

  return {
    idgraph: Number(raw.idgraph ?? raw.id ?? 0),
    name: String(raw.name ?? ""),
    upload_path: String(raw.upload_path ?? raw.uploadPath ?? ""),
    status: normalizeGraphStatus(
      raw.status ?? raw.graph_status,
      raw.graph_status_idstatus ?? raw.idstatus
    ),
    vertexcount: explicitVertices > 0 ? explicitVertices : partitionVertexSum,
    edgecount: explicitEdges > 0 ? explicitEdges : partitionEdgeSum,
    centralpartitioncount: Number(
      raw.centralpartitioncount ?? raw.centralPartitionCount ?? partitions.length
    ),
    partitions,
    id_algorithm:
      raw.id_algorithm !== undefined && raw.id_algorithm !== null
        ? (raw.id_algorithm as number | string)
        : undefined,
    is_directed:
      raw.is_directed !== undefined && raw.is_directed !== null
        ? (raw.is_directed as string | boolean | number)
        : raw.type !== undefined && raw.type !== null
        ? String(raw.type)
        : undefined,
  };
};

export const parseLegacyGraphList = (rawResponse: string): INormalizedGraphItem[] => {
  const lines = rawResponse
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("|"));

  return lines
    .map((line) => {
      const values = line
        .split("|")
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
      if (values.length < 4) return null;

      const parsedId = Number(values[0]);
      if (Number.isNaN(parsedId)) return null;

      // Support extended pipe-delimited rows if vertex/edge/directed columns are present
      const maybeVertexCount = values.length >= 5 ? Number(values[4]) : 0;
      const maybeEdgeCount = values.length >= 6 ? Number(values[5]) : 0;

      return {
        idgraph: parsedId,
        name: values[1],
        upload_path: values[2],
        status: normalizeGraphStatus(values[3]),
        vertexcount: Number.isFinite(maybeVertexCount) ? maybeVertexCount : 0,
        edgecount: Number.isFinite(maybeEdgeCount) ? maybeEdgeCount : 0,
        centralpartitioncount: 0,
        partitions: [],
      } as INormalizedGraphItem;
    })
    .filter((row): row is INormalizedGraphItem => row !== null);
};

/**
 * Fetches rich graph metadata via `graphv` (`GRAPH_DATA_COMMAND`) when available.
 */
export const fetchGraphDataDetailsMap = async (
  connection: ITelnetConnection,
  timeoutMs: number
): Promise<Map<number, INormalizedGraphItem>> => {
  const map = new Map<number, INormalizedGraphItem>();
  try {
    const raw = await executeTelnetCommand(connection, GRAPH_DATA_COMMAND, timeoutMs);
    const jsonPayload = extractFirstJsonPayload(raw);
    if (!jsonPayload) return map;
    const parsed = JSON.parse(jsonPayload);
    const items: unknown[] = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.graphs)
      ? parsed.graphs
      : [];
    for (const item of items) {
      if (item && typeof item === "object") {
        const norm = normalizeGraphRecord(item as Record<string, unknown>);
        if (norm.idgraph > 0 || String(norm.name).length > 0) {
          map.set(norm.idgraph, norm);
        }
      }
    }
  } catch {
    // Ignore if server build does not support `graphv`
  }
  return map;
};

/**
 * Returns the number of graphs registered in a JasmineGraph cluster, or 0 if offline.
 */
export const fetchClusterGraphCount = async (
  connection: ITelnetConnection,
  timeoutMs = 2500
): Promise<number> => {
  if (!connection.host || !connection.port) return 0;
  try {
    const output = await executeTelnetCommand(connection, LIST_COMMAND, timeoutMs);
    const normalized = output.trim();
    if (!normalized || normalized.toLowerCase() === "empty") return 0;

    const jsonPayload = extractFirstJsonPayload(normalized);
    if (jsonPayload) {
      try {
        const parsed = JSON.parse(jsonPayload);
        if (Array.isArray(parsed)) return parsed.length;
      } catch {
        // Fallback to pipe-delimited legacy list parser
      }
    }

    return parseLegacyGraphList(normalized).length;
  } catch {
    return 0;
  }
};

/**
 * Queries JasmineGraph `prp` command for the live server version, returning null if unavailable.
 */
export const fetchClusterServerVersion = async (
  connection: ITelnetConnection,
  timeoutMs = 2500
): Promise<string | null> => {
  if (!connection.host || !connection.port) return null;
  try {
    const output = await executeTelnetCommand(connection, PROPERTIES_COMMAND, timeoutMs);
    const jsonPayload = extractFirstJsonPayload(output);
    if (!jsonPayload) return null;
    const parsed = JSON.parse(jsonPayload) as Record<string, unknown>;
    const version = String(parsed.version ?? "").trim();
    if (!version || version.toLowerCase() === "unknown") return null;
    return version;
  } catch {
    return null;
  }
};
