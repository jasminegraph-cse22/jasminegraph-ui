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
