/**
 * Shared ephemeral HTTP test server harness for Vitest integration suites.
 * Binds Express (`createApp`) to `127.0.0.1:0` so parallel suites never collide on ports
 * and tears down keep-alive sockets deterministically via `closeAllConnections`.
 */
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from '../../server.ts';

/** Active test HTTP server handle returned by `startTestServer`. */
export interface TestServerHandle {
  server: Server;
  baseUrl: string;
  close: () => Promise<void>;
}

/** Spins up a fresh Express test server on an ephemeral loopback port. */
export async function startTestServer(
  options: { serveClient?: boolean } = { serveClient: false },
): Promise<TestServerHandle> {
  const app = await createApp(options);
  const server = await new Promise<Server>((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    server,
    baseUrl,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}
