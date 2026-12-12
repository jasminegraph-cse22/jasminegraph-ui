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

import React from "react";
import { Card, Descriptions, Tag, Typography } from "antd";
import { useAppSelector } from "@/redux/hook";

const { Paragraph, Title, Text } = Typography;

const formatBadgeVersion = (raw?: string | null): string => {
  const cleaned = String(raw ?? "").trim();
  if (!cleaned || cleaned === "—") return "Unavailable";
  return /^\d/.test(cleaned) ? `v${cleaned}` : cleaned;
};

const AboutJasmine = () => {
  const { versionInfo } = useAppSelector((state) => state.appData);
  const { selectedCluster } = useAppSelector((state) => state.clusterData);

  const serverVersionDisplay = formatBadgeVersion(versionInfo.serverVersion);
  const uiVersionDisplay = formatBadgeVersion(versionInfo.uiVersion);
  const latestReleaseDisplay = versionInfo.serverReleaseVersion
    ? formatBadgeVersion(versionInfo.serverReleaseVersion)
    : null;
  const clusterServerDisplay = versionInfo.clusterServerVersion
    ? formatBadgeVersion(versionInfo.clusterServerVersion)
    : null;

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <Title level={2} style={{ marginBottom: 8 }}>
          About JasmineGraph
        </Title>
        <Paragraph className="text-slate-600">
          JasmineGraph UI is a web-based management, graph analytics, and observability portal for
          interacting with the JasmineGraph Distributed Graph Database Server. Built with Next.js,
          Node.js, and Redux Toolkit, it provides real-time cluster telemetry, Knowledge Graph
          extraction, Kafka streaming ingestion, and interactive Cypher querying.
        </Paragraph>
      </div>

      <Card title="Version & Release Information" className="shadow-xs">
        <Descriptions bordered column={1} size="middle">
          <Descriptions.Item label="JasmineGraph Server Version">
            <Tag color="blue" className="font-mono">
              {serverVersionDisplay}
            </Tag>
            {clusterServerDisplay && selectedCluster?.name && (
              <Text type="secondary" className="ml-2 text-xs">
                (Cluster: {selectedCluster.name})
              </Text>
            )}
          </Descriptions.Item>

          {latestReleaseDisplay && latestReleaseDisplay !== serverVersionDisplay && (
            <Descriptions.Item label="Latest Upstream Server Release">
              <Tag color="geekblue" className="font-mono">
                {latestReleaseDisplay}
              </Tag>
              <Text type="secondary" className="ml-2 text-xs">
                ({versionInfo.releaseRepo})
              </Text>
            </Descriptions.Item>
          )}

          <Descriptions.Item label="JasmineGraph UI Version">
            <Tag color="cyan" className="font-mono">
              {uiVersionDisplay}
            </Tag>
          </Descriptions.Item>

          <Descriptions.Item label="Selected Cluster">
            {selectedCluster ? (
              <span className="font-mono text-xs">
                {selectedCluster.name} ({selectedCluster.host}:{selectedCluster.port})
              </span>
            ) : (
              <Text type="secondary">No cluster selected</Text>
            )}
          </Descriptions.Item>

          <Descriptions.Item label="License">
            Apache License 2.0
          </Descriptions.Item>
        </Descriptions>
      </Card>
    </div>
  );
};

export default AboutJasmine;
