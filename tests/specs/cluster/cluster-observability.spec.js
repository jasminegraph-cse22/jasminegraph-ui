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

const { test, expect } = require('@playwright/test');
const { getTestCluster } = require('../../utils/test-user-util');

test.describe('Cluster Observability E2E Verification', () => {
  test('should load all 5 observability views with live backend API and no infinite loops', async ({ page }) => {
    const { id: clusterId } = getTestCluster();
    const pageErrors = [];
    const observabilityResponses = [];

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.url().includes(`/backend/clusters/${clusterId}/observability`)) {
        observabilityResponses.push({
          url: res.url(),
          status: res.status(),
        });
      }
    });

    // 1. Cluster Overview (/clusters/:id)
    const overviewResponsePromise = page.waitForResponse(
      (res) =>
        res.url().endsWith(`/backend/clusters/${clusterId}/observability`) &&
        res.request().method() === 'GET'
    );
    await page.goto(`/clusters/${clusterId}`);
    const overviewResponse = await overviewResponsePromise;
    expect(overviewResponse.status()).toBe(200);

    await expect(page.getByText('Cluster ID')).toBeVisible();
    await expect(page.getByText('Master Host')).toBeVisible();
    await expect(page.getByText('JasmineGraph Version')).toBeVisible();
    await expect(page.getByText('Number of Graphs')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Masters' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Workers' })).toBeVisible();
    await expect(page.locator('.ant-table').first()).toBeVisible();

    // Verify no infinite request loop on overview page
    const countAfterLoad = observabilityResponses.length;
    await page.waitForTimeout(1500);
    expect(observabilityResponses.length).toBeLessThanOrEqual(countAfterLoad + 1);

    // 2. Instance -> Node Details (/clusters/:id/instance)
    const instanceResponsePromise = page.waitForResponse(
      (res) =>
        res.url().endsWith(`/backend/clusters/${clusterId}/observability`) &&
        res.request().method() === 'GET'
    );
    await page.goto(`/clusters/${clusterId}/instance`);
    const instanceResponse = await instanceResponsePromise;
    expect(instanceResponse.status()).toBe(200);

    await expect(page.getByRole('heading', { name: 'Node Details' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Node Details' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Network Connectivity' })).toBeVisible();

    // Verify grouping controls on Node Details view
    await expect(page.getByRole('button', { name: 'Host', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Host', exact: true }).click();
    await page.getByRole('button', { name: 'Status', exact: true }).click();
    await page.getByRole('button', { name: 'None', exact: true }).click();

    // 3. Instance -> Network Connectivity sub-tab (vis-network topology & view modes)
    await page.getByRole('button', { name: 'Network Connectivity' }).click();
    await expect(page.getByRole('button', { name: /Force-Directed/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Hierarchical \/ Radial/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Bandwidth Matrix/i })).toBeVisible();
    const canvasOrEmpty = page
      .locator('canvas')
      .first()
      .or(page.getByText('No master or worker nodes discovered for this cluster yet.'));
    await expect(canvasOrEmpty).toBeVisible();

    // Switch through Hierarchical/Radial and Bandwidth Matrix views
    await page.getByRole('button', { name: /Hierarchical \/ Radial/i }).click();
    await expect(page.getByRole('button', { name: 'Radial Star' })).toBeVisible();
    await page.getByRole('button', { name: 'Top-Down Tree' }).click();
    await expect(canvasOrEmpty).toBeVisible();

    await page.getByRole('button', { name: /Bandwidth Matrix/i }).click();
    await page.getByRole('button', { name: /Force-Directed/i }).click();
    await expect(page.locator('.ant-table').first()).toBeVisible();
    await expect(page.getByText('Transfer Rate')).toBeVisible();

    // 4. Deployment (/clusters/:id/deployment)
    const deploymentResponsePromise = page.waitForResponse(
      (res) =>
        res.url().endsWith(`/backend/clusters/${clusterId}/observability`) &&
        res.request().method() === 'GET'
    );
    await page.goto(`/clusters/${clusterId}/deployment`);
    const deploymentResponse = await deploymentResponsePromise;
    expect(deploymentResponse.status()).toBe(200);

    await expect(page.getByRole('heading', { name: 'Deployment' })).toBeVisible();
    await expect(page.getByText('Image tag')).toBeVisible();
    await expect(page.getByText('Aggregate CPU — last 30 min')).toBeVisible();
    await expect(page.getByText('Aggregate Memory — last 30 min')).toBeVisible();
    await expect(page.getByRole('heading', { name: /^(Pods|Containers)$/ })).toBeVisible();
    await expect(page.locator('.ant-table').first()).toBeVisible();

    // 5. Cluster Logs (/clusters/:id/logs)
    const logsResponsePromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/backend/clusters/${clusterId}/observability/logs`) &&
        res.request().method() === 'GET'
    );
    await page.goto(`/clusters/${clusterId}/logs`);
    const logsResponse = await logsResponsePromise;
    expect(logsResponse.status()).toBe(200);

    await expect(page.getByRole('heading', { name: 'Cluster Logs' })).toBeVisible();

    // Test search input interaction
    const searchInput = page.getByPlaceholder('Search log output...');
    await searchInput.fill('jasminegraph');
    await searchInput.clear();

    // Test Refresh button triggers a live logs request
    const refreshLogsPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/backend/clusters/${clusterId}/observability/logs`) &&
        res.request().method() === 'GET'
    );
    await page.getByRole('button', { name: /Refresh/i }).click();
    const refreshLogsResponse = await refreshLogsPromise;
    expect(refreshLogsResponse.status()).toBe(200);

    await expect(page.getByRole('button', { name: /Export/i })).toBeVisible();

    // 6. Sidebar About Section (/about) & Version Details
    await page.getByRole('menuitem', { name: /About/i }).click();
    await expect(page).toHaveURL(/\/about$/);
    await expect(page.getByRole('heading', { name: 'About JasmineGraph' })).toBeVisible();
    await expect(page.getByText('JasmineGraph Server Version')).toBeVisible();
    await expect(page.getByText('JasmineGraph UI Version')).toBeVisible();

    // Assert zero uncaught page errors and all observability API responses were HTTP 200
    expect(pageErrors).toEqual([]);
    for (const r of observabilityResponses) {
      expect(r.status).toBe(200);
    }
  });

  test('should render vis-network topology canvas, compound grouping, layouts, and bandwidth matrix', async ({ page }) => {
    const { id: clusterId } = getTestCluster();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const masterNodes = [
      {
        nodeId: 'master-0',
        role: 'Master',
        hostName: 'jg-host-alpha',
        ipAddress: '172.28.5.10',
        status: 'Healthy',
        cpuPercent: 28,
        memoryPercent: 44,
        uptime: '2d 4h',
        restarts: 0,
      },
    ];
    const workerNodes = [
      {
        nodeId: 'worker-0',
        role: 'Worker',
        hostName: 'jg-host-alpha',
        ipAddress: '172.28.5.11',
        status: 'Healthy',
        cpuPercent: 42,
        memoryPercent: 56,
        uptime: '2d 4h',
        restarts: 0,
      },
      {
        nodeId: 'worker-1',
        role: 'Worker',
        hostName: 'jg-host-beta',
        ipAddress: '172.28.5.12',
        status: 'Degraded',
        cpuPercent: 87,
        memoryPercent: 71,
        uptime: '1d 9h',
        restarts: 1,
      },
      {
        nodeId: 'worker-2-down',
        role: 'Worker',
        hostName: 'jg-host-beta',
        ipAddress: '—',
        status: 'Down',
        cpuPercent: 0,
        memoryPercent: 0,
        uptime: '0m',
        restarts: 3,
      },
    ];
    const networkLinks = [
      {
        id: 'master-0->worker-0',
        source: 'master-0',
        target: 'worker-0',
        bytesPerSec: 15625000,
        bytesPerSecFormatted: '14.9 MB/s',
        rxBytesPerSec: 9625000,
        txBytesPerSec: 6000000,
        packetsPerSec: 1240,
        packetsPerSecFormatted: '1.2k pkt/s',
        usedBandwidthMbps: 125.0,
        capacityBandwidthMbps: 1000,
        utilizationPercent: 12.5,
      },
      {
        id: 'master-0->worker-1',
        source: 'master-0',
        target: 'worker-1',
        bytesPerSec: 90000000,
        bytesPerSecFormatted: '85.8 MB/s',
        rxBytesPerSec: 50000000,
        txBytesPerSec: 40000000,
        packetsPerSec: 6400,
        packetsPerSecFormatted: '6.4k pkt/s',
        usedBandwidthMbps: 720.0,
        capacityBandwidthMbps: 1000,
        utilizationPercent: 72.0,
      },
      {
        id: 'master-0->worker-2-down',
        source: 'master-0',
        target: 'worker-2-down',
        bytesPerSec: 0,
        bytesPerSecFormatted: '0 B/s',
        rxBytesPerSec: 0,
        txBytesPerSec: 0,
        packetsPerSec: 0,
        packetsPerSecFormatted: '0 pkt/s',
        usedBandwidthMbps: 0,
        capacityBandwidthMbps: 1000,
        utilizationPercent: 0,
      },
    ];

    await page.route(`**/backend/clusters/${clusterId}/observability`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            clusterId,
            clusterName: 'TestCluster',
            description: 'Multi-host topology fixture',
            host: '172.28.5.10',
            version: '1.0.0',
            platform: 'Docker',
            workerCount: 2,
            partitionCount: 2,
            graphCount: 3,
            masterNodes,
            workerNodes,
            networkLinks,
            deploymentSummary: {
              platform: 'Docker',
              dockerNetwork: 'jasminenet',
              imageTag: 'jasminegraph:latest',
              imageSource: 'local',
              unitsReadyText: '3 / 3',
              unitsSubText: '1 restart',
            },
            aggregateMetrics: {
              cpuCurrent: 52,
              cpuHistory: [],
              memoryCurrent: 57,
              memoryHistory: [],
            },
          },
        }),
      });
    });

    await page.route(`**/backend/clusters/${clusterId}/observability/nodes`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { masterNodes, workerNodes } }),
      });
    });

    await page.route(`**/backend/clusters/${clusterId}/observability/network`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { links: networkLinks } }),
      });
    });

    await page.goto(`/clusters/${clusterId}/instance`);

    // 1. Grouped Node Details sections by Host + Hide Down Workers filter
    await page.getByRole('button', { name: 'Host', exact: true }).click();
    await expect(page.getByText('jg-host-alpha').first()).toBeVisible();
    await expect(page.getByText('jg-host-beta').first()).toBeVisible();
    await expect(page.getByText('worker-2-down')).toBeVisible();

    await page.getByRole('switch', { name: 'Hide down workers' }).click();
    await expect(page.getByText('worker-2-down')).toHaveCount(0);

    // 2. vis-network Force-Directed Canvas + Zoom Slider + Compound Group Clustering
    await page.getByRole('button', { name: 'Network Connectivity' }).click();
    await expect(page.locator('canvas').first()).toBeVisible();
    await expect(page.getByText('worker-2-down')).toHaveCount(0);
    await expect(page.getByLabel('Topology zoom control')).toBeVisible();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.getByRole('button', { name: 'Zoom out' }).click();
    await expect(page.getByRole('button', { name: 'Collapse All' })).toBeVisible();
    await page.getByRole('button', { name: 'Collapse All' }).click();
    await page.getByRole('button', { name: 'Expand All' }).click();

    // 3. Hierarchical / Radial Star and Top-Down Tree layouts
    await page.getByRole('button', { name: /Hierarchical \/ Radial/i }).click();
    await expect(page.locator('canvas').first()).toBeVisible();
    await page.getByRole('button', { name: 'Top-Down Tree' }).click();
    await expect(page.locator('canvas').first()).toBeVisible();

    // 4. Bandwidth Heatmap Matrix & clickable RX/TX cell inspector
    await page.getByRole('button', { name: /Bandwidth Matrix/i }).click();
    await expect(page.getByText('Total Throughput:')).toBeVisible();
    await page.getByRole('button', { name: /720 Mbps/i }).click();
    await expect(page.getByLabel('Close link inspector')).toBeVisible();

    // 5. Connectivity table displays formatted Transfer Rate
    await expect(page.getByText('85.8 MB/s').first()).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});
