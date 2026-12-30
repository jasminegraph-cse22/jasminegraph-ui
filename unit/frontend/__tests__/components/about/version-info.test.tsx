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
import { render, screen, waitFor } from "@testing-library/react";
import VersionInfo from "@/components/about/version-info";
import { getClusterProperties } from "@/services/cluster-service";
import { useAppSelector } from "@/redux/hook";

jest.mock("@/redux/hook", () => ({
  useAppSelector: jest.fn(),
}));

jest.mock("@/services/cluster-service", () => ({
  getClusterProperties: jest.fn(),
}));

jest.mock(
  "antd",
  () => {
    const Descriptions: any = ({ title, children }: any) => (
      <div>
        <div>{title}</div>
        {children}
      </div>
    );
    Descriptions.Item = ({ label, children }: any) => (
      <div>
        <span>{label}:</span> <span>{children}</span>
      </div>
    );
    return {
      Alert: ({ message }: any) => <div role="alert">{message}</div>,
      Descriptions,
      Spin: () => <span data-testid="spinner" />,
    };
  },
  { virtual: true }
);

describe("VersionInfo", () => {
  const mockUseAppSelector = useAppSelector as jest.Mock;
  const mockGetClusterProperties = getClusterProperties as jest.Mock;
  const originalAppVersion = process.env.NEXT_PUBLIC_APP_VERSION;

  const selectCluster = (cluster: { id: number; name: string } | null) => {
    mockUseAppSelector.mockImplementation((selector: any) =>
      selector({ clusterData: { selectedCluster: cluster } })
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NEXT_PUBLIC_APP_VERSION = "0.1.0";
  });

  afterAll(() => {
    if (originalAppVersion === undefined) {
      delete process.env.NEXT_PUBLIC_APP_VERSION;
    } else {
      process.env.NEXT_PUBLIC_APP_VERSION = originalAppVersion;
    }
  });

  it("shows the UI version from NEXT_PUBLIC_APP_VERSION", () => {
    selectCluster(null);

    render(<VersionInfo />);

    expect(screen.getByText("JasmineGraph UI:")).toBeInTheDocument();
    expect(screen.getByText("0.1.0")).toBeInTheDocument();
  });

  it("falls back to 'unknown' when the UI version is not set", () => {
    delete process.env.NEXT_PUBLIC_APP_VERSION;
    selectCluster(null);

    render(<VersionInfo />);

    expect(screen.getByText("unknown")).toBeInTheDocument();
  });

  it("asks the user to select a cluster and does not call the service", () => {
    selectCluster(null);

    render(<VersionInfo />);

    expect(screen.getByText("Select a cluster to see the server version")).toBeInTheDocument();
    expect(mockGetClusterProperties).not.toHaveBeenCalled();
  });

  it("shows the server version for the selected cluster", async () => {
    selectCluster({ id: 20, name: "cluster0" });
    mockGetClusterProperties.mockResolvedValue({
      data: { partitionCount: 2, workersCount: 2, version: "1.2.3" },
    });

    render(<VersionInfo />);

    expect(await screen.findByText("1.2.3")).toBeInTheDocument();
    expect(mockGetClusterProperties).toHaveBeenCalledWith("20");
    expect(screen.getByText("JasmineGraph Server (cluster0):")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["an empty string", ""],
    ["whitespace", "   "],
    ["'unknown'", "unknown"],
  ])("reports the version as not reported when the server sends %s", async (_label, version) => {
    selectCluster({ id: 20, name: "cluster0" });
    mockGetClusterProperties.mockResolvedValue({
      data: { partitionCount: 2, workersCount: 2, version },
    });

    render(<VersionInfo />);

    expect(await screen.findByText("Not reported by server")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This server does not report a release version yet."
    );
  });

  it("shows a loading indicator while the request is in flight", async () => {
    selectCluster({ id: 20, name: "cluster0" });
    let resolve: (value: any) => void = () => {};
    mockGetClusterProperties.mockReturnValue(
      new Promise((res) => {
        resolve = res;
      })
    );

    render(<VersionInfo />);

    expect(screen.getByTestId("spinner")).toBeInTheDocument();

    resolve({ data: { partitionCount: 2, workersCount: 2, version: "1.2.3" } });
    expect(await screen.findByText("1.2.3")).toBeInTheDocument();
    expect(screen.queryByTestId("spinner")).not.toBeInTheDocument();
  });

  it("shows an unavailable message when the cluster cannot be reached", async () => {
    selectCluster({ id: 20, name: "cluster0" });
    mockGetClusterProperties.mockRejectedValue(new Error("network"));

    render(<VersionInfo />);

    expect(
      await screen.findByText("Unavailable (could not reach the cluster)")
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });
});
