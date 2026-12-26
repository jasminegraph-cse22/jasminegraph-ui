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

import React from "react";
import { render, screen } from "@testing-library/react";
import Page from "@/app/clusters/[id]/deployment/page";
import useClusterObservability from "@/hooks/useClusterObservability";
import { IClusterObservabilityData } from "@/types/observability-types";

jest.mock("@/hooks/useClusterObservability");
jest.mock("@/services/cluster-service", () => ({ getCluster: jest.fn() }));
jest.mock("@/hooks/useAccessToken", () => ({
  __esModule: true,
  default: () => ({ getSrvAccessToken: () => null }),
}));
jest.mock("@/redux/hook", () => ({
  useAppSelector: () => ({ selectedCluster: null }),
  useAppDispatch: () => jest.fn(),
}));
jest.mock("react-redux", () => ({ useDispatch: () => jest.fn() }));

const node = (over: object) => ({
  nodeId: "n", role: "Worker", ipAddress: "10.0.0.1", status: "Healthy",
  cpuPercent: 10, memoryPercent: 20, uptime: "1h", ...over,
});

const dockerData = {
  clusterId: 1, clusterName: "staging", description: "d", host: "h", version: "v1",
  platform: "Docker", workerCount: 1, partitionCount: 2,
  masterNodes: [node({ nodeId: "jg-master", role: "Master", containerName: "jg-master", network: "jasminenet" })],
  workerNodes: [node({ nodeId: "jg-worker-0", containerName: "jg-worker-0", network: "jasminenet", status: "Down" })],
  deploymentSummary: { platform: "Docker", dockerNetwork: "jasminenet", composeProject: "jasminegraph",
    imageTag: "jasminegraph:2.4.1", imageSource: "local", unitsReadyText: "1 / 2", unitsSubText: "1 exited" },
  aggregateMetrics: { cpuCurrent: 1, cpuHistory: [], memoryCurrent: 2, memoryHistory: [] },
} as unknown as IClusterObservabilityData;

describe("Deployment page", () => {
  beforeEach(() => {
    (useClusterObservability as jest.Mock).mockReturnValue({ overview: dockerData, status: "ready", lastUpdated: 1 });
  });

  it("renders Docker network", () => {
    render(<Page params={{ id: "1" }} />);
    expect(screen.getByText("Docker network")).toBeInTheDocument();
  });

  it("shows an unavailable banner when no data could be loaded", () => {
    (useClusterObservability as jest.Mock).mockReturnValue({ overview: null, status: "error", lastUpdated: null });
    render(<Page params={{ id: "1" }} />);
    expect(screen.getByText(/currently unavailable/i)).toBeInTheDocument();
  });
});
