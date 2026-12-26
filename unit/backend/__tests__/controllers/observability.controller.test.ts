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

import { Request, Response } from 'express';
import { getClusterOverview } from '../../../../Backend/src/controllers/observability.controller';
import { getClusterByIdRepo } from '../../../../Backend/src/repository/cluster.repository';
import { getClusterOverviewService } from '../../../../Backend/src/services/observability.service';

jest.mock('../../../../Backend/src/repository/cluster.repository');
jest.mock('../../../../Backend/src/services/observability.service');

const cluster = { id: 1, name: 'c', host: 'h', port: 7776, cluster_owner: 'owner', user_ids: ['member'] };

const makeRes = () => {
  const res = {} as Response;
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};
const makeReq = (sub?: string) =>
  ({ params: { id: '1' }, query: {}, auth: sub ? { sub } : undefined }) as unknown as Request;

describe('observability controller authorization', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getClusterByIdRepo as jest.Mock).mockResolvedValue(cluster);
    (getClusterOverviewService as jest.Mock).mockResolvedValue({ clusterId: 1 });
  });

  it('rejects requests without a user id', async () => {
    const res = makeRes();
    await getClusterOverview(makeReq(), res);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('rejects users who are neither owner nor member', async () => {
    const res = makeRes();
    await getClusterOverview(makeReq('stranger'), res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(getClusterOverviewService).not.toHaveBeenCalled();
  });

  it.each(['owner', 'member'])('allows %s', async (sub) => {
    const res = makeRes();
    await getClusterOverview(makeReq(sub), res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ data: { clusterId: 1 } });
  });
});
