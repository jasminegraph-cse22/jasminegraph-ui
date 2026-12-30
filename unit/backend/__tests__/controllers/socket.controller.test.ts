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

import { EventEmitter } from 'events';

const UI_LISTENER_PORT = 7776;
const INTERACTIVE_LISTENER_PORT = 7777;

const server = new EventEmitter();
const getCluster = jest.fn();
const connect = jest.fn();

jest.mock('ws', () => ({ Server: jest.fn(() => server), OPEN: 1 }));
jest.mock('../../../../Backend/src/repository/cluster.repository', () => ({ getClusterByIdRepo: getCluster }));
jest.mock('../../../../Backend/src/controllers/graph.controller', () => ({ telnetConnection: connect }));

import { setupWebSocket } from '../../../../Backend/src/controllers/socket.controller';

describe('Cypher WebSocket protocol', () => {
  const client = Object.assign(new EventEmitter(), { readyState: 1, send: jest.fn() });
  const socket = Object.assign(new EventEmitter(), { write: jest.fn() });
  let clientId: string;

  beforeAll(() => setupWebSocket(server));

  beforeEach(() => {
    jest.useFakeTimers();
    server.emit('connection', client);
    clientId = JSON.parse(client.send.mock.calls[0][0]).clientId;
    connect.mockReturnValue((onConnect: (socket: EventEmitter) => void) => onConnect(socket));
  });

  afterEach(() => {
    client.emit('close');
    client.removeAllListeners();
    socket.removeAllListeners();
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  async function submit(port: number, graphId: string, query: string, type = 'QUERY') {
    getCluster.mockResolvedValue({ host: 'master', port });
    client.send.mockClear();
    client.emit('message', JSON.stringify({ type, graphId, query, clusterId: '53', clientId }));
    await jest.advanceTimersByTimeAsync(0);
    expect(connect).toHaveBeenCalledWith({ host: 'master', port });
  }

  it.each([
    ['2', 'MATCH (n) RETURN n'],
    ['7', 'match (n)-[r]-(m) return n,m,r'],
    ['9', 'match (n)-[r]-(m) where n.partitionID = 2 return n,m,r'],
  ])('sends one complete UI command for graph %s', async (graphId, query) => {
    await submit(UI_LISTENER_PORT, graphId, query);
    expect(socket.write.mock.calls).toEqual([[`cypher|${graphId}|${query}\n`, 'utf8']]);
  });

  it('forwards graph rows containing prompt text and sends completion once', async () => {
    await submit(UI_LISTENER_PORT, '2', 'match (n)-[r]-(m) return n,m,r');
    const row = { n: { name: 'Graph ID:' }, m: { id: 3 }, r: { eventTime: 123 } };
    socket.emit('data', Buffer.from(JSON.stringify(row) + '\r\n-1'));
    await jest.advanceTimersByTimeAsync(200);
    expect(client.send.mock.calls.map(([data]) => JSON.parse(data))).toEqual([row, { done: 'true' }]);
    expect(socket.write).toHaveBeenCalledTimes(1);
  });

  it('releases the previous query listener before reusing the connection', async () => {
    for (const graphId of ['2', '3']) {
      await submit(UI_LISTENER_PORT, graphId, 'MATCH (n) RETURN n');
      expect(socket.listenerCount('data')).toBe(1);
      socket.emit('data', Buffer.from('-1'));
      await jest.advanceTimersByTimeAsync(200);
      expect(socket.listenerCount('data')).toBe(0);
      expect(client.send.mock.calls).toEqual([[JSON.stringify({ done: 'true' })]]);
    }
  });

  it('waits for each prompt on the interactive listener', async () => {
    await submit(INTERACTIVE_LISTENER_PORT, '7', 'MATCH (n) RETURN n');
    expect(socket.write.mock.calls).toEqual([['cypher\n', 'utf8']]);
    socket.emit('data', Buffer.from('Graph ID:\r\n'));
    expect(socket.write).toHaveBeenCalledTimes(2);
    expect(socket.write).toHaveBeenLastCalledWith('7\n', 'utf8');
    socket.emit('data', Buffer.from('Input query :\r\n'));
    expect(socket.write).toHaveBeenLastCalledWith('MATCH (n) RETURN n\n', 'utf8');
  });

  it('keeps the semantic beam search command unchanged', async () => {
    await submit(UI_LISTENER_PORT, '2', 'World Cup', 'SBS');
    expect(socket.write.mock.calls).toEqual([['sbs|2|World Cup\n', 'utf8']]);
  });
});
