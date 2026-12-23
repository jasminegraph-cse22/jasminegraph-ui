/**
Copyright 2026 JasmineGraph Team
Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at
    http://www.apache.org/licenses/LICENSE-2.0
Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
 */
/**
 * About Page Version Card
 * Shows the UI version and the JasmineGraph server version of the selected cluster
 */
import React, { useEffect, useState } from "react";
import { Alert, Descriptions, Spin } from "antd";
import { useAppSelector } from "@/redux/hook";
import { getClusterProperties } from "@/services/cluster-service";

const NOT_REPORTED = "Not reported by server";

const VersionInfo = () => {
  const { selectedCluster } = useAppSelector((state) => state.clusterData);
  const [serverVersion, setServerVersion] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const clusterId = selectedCluster?.id;

  useEffect(() => {
    if (clusterId === undefined) {
      setServerVersion(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    getClusterProperties(String(clusterId))
      .then(({ data }) => {
        if (cancelled) return;
        const v = (data?.version ?? "").trim();
        setServerVersion(v && v !== "unknown" ? v : null);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [clusterId]);

  const renderServerVersion = () => {
    if (!selectedCluster) return "Select a cluster to see the server version";
    if (loading) return <Spin size="small" />;
    if (failed) return "Unavailable (could not reach the cluster)";
    return serverVersion ?? NOT_REPORTED;
  };

  return (
    <>
      <Descriptions bordered column={1} size="small" title="Versions">
        <Descriptions.Item label="JasmineGraph UI">
          {process.env.NEXT_PUBLIC_APP_VERSION ?? "unknown"}
        </Descriptions.Item>
        <Descriptions.Item
          label={`JasmineGraph Server${selectedCluster ? ` (${selectedCluster.name})` : ""}`}
        >
          {renderServerVersion()}
        </Descriptions.Item>
      </Descriptions>
      {selectedCluster && !loading && !failed && !serverVersion && (
        <Alert
          style={{ marginTop: 12 }}
          type="info"
          showIcon
          message="This server does not report a release version yet."
        />
      )}
    </>
  );
};

export default VersionInfo;
