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
import { getClusterByIdRepo } from "../repository/cluster.repository";
import { fetchClusterServerVersion } from "./jasminegraph-telnet.service";
import { discoverClusterRuntime } from "./telemetry/runtime.adapter";

export interface ISystemVersionInfo {
  serverVersion: string;
  serverReleaseVersion: string | null;
  clusterServerVersion: string | null;
  uiVersion: string;
  releaseRepo: string;
}

const DEFAULT_UI_VERSION = "0.1.0";
const DEFAULT_JASMINEGRAPH_REPO = "miyurud/jasminegraph";
const RELEASE_CACHE_TTL_MS = 15 * 60 * 1000;
const RELEASE_FAILURE_TTL_MS = 2 * 60 * 1000;
const GITHUB_API_TIMEOUT_MS = 2500;

let cachedReleaseTag: string | null = null;
let cachedReleaseExpiresAt = 0;

function formatVersionTag(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return trimmed;
}

/**
 * Fetches the latest JasmineGraph server release tag from GitHub Releases
 * (matching the `JASMINEGRAPH_REPO` lookup used in `.github/workflows/release.yml`).
 */
async function fetchLatestServerReleaseTag(repo: string): Promise<string | null> {
  const envPinned = (process.env.JASMINEGRAPH_SERVER_VERSION || "").trim();
  if (envPinned) {
    return formatVersionTag(envPinned);
  }

  const now = Date.now();
  if (now < cachedReleaseExpiresAt) {
    return cachedReleaseTag;
  }

  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "jasminegraph-ui-backend",
  };

  try {
    const latestRes = await axios.get(
      `https://api.github.com/repos/${repo}/releases/latest`,
      { headers, timeout: GITHUB_API_TIMEOUT_MS }
    );
    const tag = String(latestRes.data?.tag_name ?? "").trim();
    if (tag) {
      cachedReleaseTag = formatVersionTag(tag);
      cachedReleaseExpiresAt = now + RELEASE_CACHE_TTL_MS;
      return cachedReleaseTag;
    }
  } catch {
    // Fall back to /releases?per_page=1 so pre-releases are also discovered
  }

  try {
    const listRes = await axios.get(
      `https://api.github.com/repos/${repo}/releases`,
      {
        params: { per_page: 1 },
        headers,
        timeout: GITHUB_API_TIMEOUT_MS,
      }
    );
    const firstTag = Array.isArray(listRes.data)
      ? String(listRes.data[0]?.tag_name ?? "").trim()
      : "";
    if (firstTag) {
      cachedReleaseTag = formatVersionTag(firstTag);
      cachedReleaseExpiresAt = now + RELEASE_CACHE_TTL_MS;
      return cachedReleaseTag;
    }
  } catch {
    // Offline / sandboxed environment: negative-cache briefly
  }

  cachedReleaseTag = null;
  cachedReleaseExpiresAt = now + RELEASE_FAILURE_TTL_MS;
  return null;
}

/**
 * Resolves live server version from a selected cluster (via `prp` command or runtime image tag).
 */
async function resolveClusterServerVersion(clusterId?: number): Promise<string | null> {
  if (!clusterId || Number.isNaN(clusterId) || clusterId <= 0) {
    return null;
  }

  const cluster = await getClusterByIdRepo(clusterId);
  if (!cluster) return null;

  const [prpVersion, runtime] = await Promise.all([
    fetchClusterServerVersion({ host: cluster.host, port: cluster.port }),
    discoverClusterRuntime(cluster.host),
  ]);

  if (prpVersion) {
    return formatVersionTag(prpVersion);
  }

  const imageTag = runtime?.deploymentSummary?.imageTag;
  if (imageTag && imageTag !== "—") {
    const tagPart = imageTag.includes(":") ? imageTag.split(":")[1] : imageTag;
    if (tagPart && tagPart.trim()) {
      return formatVersionTag(tagPart);
    }
  }

  return null;
}

/**
 * Resolves both JasmineGraph Server and UI release versions dynamically.
 */
export async function resolveVersionInfoService(
  clusterId?: number
): Promise<ISystemVersionInfo> {
  const releaseRepo =
    (process.env.JASMINEGRAPH_REPO || DEFAULT_JASMINEGRAPH_REPO).trim();
  const uiVersion = formatVersionTag(
    process.env.UI_VERSION ||
      process.env.RELEASE_TAG ||
      process.env.NEXT_PUBLIC_UI_VERSION ||
      DEFAULT_UI_VERSION
  );

  const [serverReleaseVersion, clusterServerVersion] = await Promise.all([
    fetchLatestServerReleaseTag(releaseRepo),
    resolveClusterServerVersion(clusterId),
  ]);

  const hasSpecificClusterVersion =
    Boolean(clusterServerVersion) &&
    clusterServerVersion?.toLowerCase() !== "latest";

  const serverVersion =
    (hasSpecificClusterVersion ? clusterServerVersion : null) ||
    serverReleaseVersion ||
    clusterServerVersion ||
    "—";

  return {
    serverVersion,
    serverReleaseVersion,
    clusterServerVersion,
    uiVersion,
    releaseRepo,
  };
}
