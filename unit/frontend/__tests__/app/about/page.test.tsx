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
import About from "@/app/about/page";

jest.mock("@/layouts/page-wrapper", () => ({
  __esModule: true,
  default: ({ children }: any) => <div data-testid="page-wrapper">{children}</div>,
}));

jest.mock("@/components/guides/about-jasmine", () => ({
  __esModule: true,
  default: () => <div>About JasmineGraph content</div>,
}));

jest.mock("@/components/about/version-info", () => ({
  __esModule: true,
  default: () => <div>Version info</div>,
}));

jest.mock(
  "antd",
  () => {
    const Content = ({ children }: any) => <div>{children}</div>;
    const Layout: any = ({ children }: any) => <div>{children}</div>;
    Layout.Content = Content;
    return {
      Layout,
      theme: {
        useToken: () => ({ token: { colorBgContainer: "#fff", borderRadiusLG: 4 } }),
      },
    };
  },
  { virtual: true }
);

describe("About Page", () => {
  it("renders the about content and the version card inside the page wrapper", () => {
    render(<About />);

    const wrapper = screen.getByTestId("page-wrapper");
    expect(wrapper).toContainElement(screen.getByText("About JasmineGraph content"));
    expect(wrapper).toContainElement(screen.getByText("Version info"));
  });
});
