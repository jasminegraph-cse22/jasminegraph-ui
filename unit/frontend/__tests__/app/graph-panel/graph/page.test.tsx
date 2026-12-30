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
import GraphDetails from "../../../../../../Frontend/src/app/graph-panel/graph/page";
import { getGraphList } from "../../../../../../Frontend/src/services/graph-service";

jest.mock("../../../../../../Frontend/src/services/graph-service", () => ({
  getGraphList: jest.fn(),
  deleteGraph: jest.fn(),
}));

jest.mock("../../../../../../Frontend/src/hooks/useActivity", () => ({
  useActivity: () => ({
    reportErrorFromException: jest.fn(),
  }),
}));

jest.mock('@ant-design/icons', () => ({
  LoadingOutlined: () => <span data-testid="icon-loading" />,
  QuestionCircleOutlined: () => <span data-testid="icon-question-circle" />,
}), { virtual: true });

jest.mock(
  "antd",
  () => ({
    Table: ({ columns, dataSource, loading }: any) => (
      <div>
        {loading && <div>Loading...</div>}
        <table>
          <thead>
            <tr>
              {columns?.map((col: any) => (
                <th key={col.key}>{col.title}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {dataSource?.map((row: any, rIdx: number) => (
              <tr key={row.idgraph ?? rIdx}>
                {columns?.map((col: any) => (
                  <td key={col.key}>
                    {col.render
                      ? col.render(col.dataIndex ? row[col.dataIndex] : undefined, row)
                      : row[col.dataIndex]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ),
    Tag: ({ children }: any) => <span>{children}</span>,
    Button: ({ children, onClick }: any) => <button onClick={onClick}>{children}</button>,
    Popconfirm: ({ children, onConfirm }: any) => <div onClick={onConfirm}>{children}</div>,
    message: { success: jest.fn(), error: jest.fn() },
    Space: ({ children }: any) => <div>{children}</div>,
    Spin: ({ children }: any) => <div>{children}</div>,
  }),
  { virtual: true }
);

describe("Graph Details Page", () => {
  const mockedGetGraphList = getGraphList as jest.MockedFunction<typeof getGraphList>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedGetGraphList.mockResolvedValue({
      data: [
        {
          idgraph: 1,
          name: "Graph 1",
          is_directed: 1,
          vertexcount: 150,
          edgecount: 320,
          status: "OPERATIONAL",
          upload_path: "/data/g1",
          centralpartitioncount: 2,
          partitions: [],
        },
        {
          idgraph: 2,
          name: "Graph 2",
          is_directed: false,
          vertexcount: 42,
          edgecount: 88,
          status: "nop",
          upload_path: "/data/g2",
          centralpartitioncount: 2,
          partitions: [],
        },
      ],
    } as any);
  });

  it("fetches graph list and renders lowercase metadata and normalized status badges", async () => {
    render(<GraphDetails />);

    await waitFor(() => {
      expect(mockedGetGraphList).toHaveBeenCalled();
    });

    expect(await screen.findByText("Graph 1")).toBeInTheDocument();
    expect(screen.getByText("Directed")).toBeInTheDocument();
    expect(screen.getByText("150")).toBeInTheDocument();
    expect(screen.getByText("320")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();

    expect(screen.getByText("Graph 2")).toBeInTheDocument();
    expect(screen.getByText("Undirected")).toBeInTheDocument();
    expect(screen.getByText("Inactive")).toBeInTheDocument();
  });

  it("displays table with graph columns", () => {
    render(<GraphDetails />);

    expect(screen.getByText("Name")).toBeInTheDocument();
    expect(screen.getByText("Graph Type")).toBeInTheDocument();
    expect(screen.getByText("Vertex Count")).toBeInTheDocument();
    expect(screen.getByText("Edge Count")).toBeInTheDocument();
    expect(screen.getByText("Status")).toBeInTheDocument();
    expect(screen.getByText("Delete")).toBeInTheDocument();
  });
});
