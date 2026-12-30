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
 * About Page (/about)
 * Shows the project description and the UI and server version information
 */
"use client";
import React from "react";
import { Layout, theme } from "antd";
import PageWrapper from "@/layouts/page-wrapper";
import AboutJasmine from "@/components/guides/about-jasmine";
import VersionInfo from "@/components/about/version-info";

const { Content } = Layout;

export default function About() {
  const {
    token: { colorBgContainer, borderRadiusLG },
  } = theme.useToken();

  return (
    <PageWrapper>
      <Layout style={{ padding: "24px 24px", height: "92vh" }}>
        <Content
          style={{
            padding: 24,
            margin: 0,
            minHeight: 280,
            background: colorBgContainer,
            borderRadius: borderRadiusLG,
            overflowY: "auto",
          }}
        >
          <AboutJasmine />
          <VersionInfo />
        </Content>
      </Layout>
    </PageWrapper>
  );
}
