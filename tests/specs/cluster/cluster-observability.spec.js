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
    await expect(page.locator('canvas').first()).toBeVisible();

    // Switch through Hierarchical/Radial and Bandwidth Matrix views
    await page.getByRole('button', { name: /Hierarchical \/ Radial/i }).click();
    await expect(page.getByRole('button', { name: 'Radial Star' })).toBeVisible();
    await page.getByRole('button', { name: 'Top-Down Tree' }).click();
    await expect(page.locator('canvas').first()).toBeVisible();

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
});
