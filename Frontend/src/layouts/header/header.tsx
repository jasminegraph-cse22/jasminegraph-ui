/**
Copyright 2024 JasmineGraph Team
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

'use client';
import React, { useEffect } from 'react';
import { Layout, Avatar, Dropdown, Space } from 'antd';
import { UserOutlined } from '@ant-design/icons';
import type { MenuProps } from 'antd';
import { useDispatch } from 'react-redux';
import { useRouter } from 'next/navigation';
import { set_Is_User_Authenticated, set_Clear_User_Data } from '@/redux/features/authData';
import { set_version_info } from '@/redux/features/appData';
import { useAppSelector } from '@/redux/hook';
import { getSystemVersionInfo } from '@/services/observability-service';
import useAccessToken from '@/hooks/useAccessToken';

const { Header } = Layout;

const formatDisplayVersion = (rawVersion?: string | null): string | null => {
  const cleaned = String(rawVersion ?? '').trim();
  if (!cleaned || cleaned === '—') return null;
  return /^\d/.test(cleaned) ? `v${cleaned}` : cleaned;
};

const MainHeader = () => {
  const dispatch = useDispatch();
  const router = useRouter();
  const { userData } = useAppSelector((state) => state.authData);
  const selectedCluster = useAppSelector((state) => state.clusterData?.selectedCluster ?? null);
  const versionInfo = useAppSelector((state) => state.appData?.versionInfo);
  const { getSrvAccessToken } = useAccessToken();

  useEffect(() => {
    let isMounted = true;
    const token = getSrvAccessToken();
    if (!token) return;

    const activeClusterId =
      selectedCluster?.id ??
      (typeof window !== 'undefined' ? localStorage.getItem('selectedCluster') : null);

    getSystemVersionInfo(activeClusterId, token).then((info) => {
      if (isMounted && info) {
        dispatch(set_version_info(info));
      }
    });

    return () => {
      isMounted = false;
    };
  }, [selectedCluster?.id, userData.email, dispatch, getSrvAccessToken]);

  const logout = () => {
    dispatch(set_Is_User_Authenticated(false));
    dispatch(set_Clear_User_Data());
    localStorage.clear();
    router.push("/auth");
  };

  const items: MenuProps['items'] = [
    {
      key: '1',
      danger: true,
      label: 'Logout',
      onClick: () => logout(),
    },
  ];

  const displayServerVersion = formatDisplayVersion(versionInfo?.serverVersion);

  return (
    <Header style={{ display: 'flex', alignItems: 'center', justifyContent: "space-between" }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <span style={{ color: "white", fontSize: "x-large", fontWeight: "600" }}>
          JasmineGraph
        </span>
        {displayServerVersion && (
          <span
            title="JasmineGraph Server Version"
            style={{
              color: "#e2e8f0",
              backgroundColor: "rgba(255, 255, 255, 0.14)",
              border: "1px solid rgba(255, 255, 255, 0.25)",
              borderRadius: "9999px",
              padding: "2px 10px",
              fontSize: "12px",
              fontWeight: 500,
              lineHeight: "18px",
              fontFamily: "monospace",
            }}
          >
            {displayServerVersion}
          </span>
        )}
      </div>
      <Dropdown menu={{ items }}>
        <Space>
          <p style={{ color: "white" }}>{userData.email}</p>
          <Avatar size="large" icon={<UserOutlined />} />
        </Space>
      </Dropdown>
    </Header>
  );
};

export default MainHeader;
