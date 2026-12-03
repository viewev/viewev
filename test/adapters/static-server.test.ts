import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startStaticServer } from '../../src/adapters/storybook/static-server.js';
import type { StaticServer } from '../../src/adapters/storybook/static-server.js';

let workDir: string;
let server: StaticServer;

beforeAll(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), 'viewev-static-'));
  const root = path.join(workDir, 'site');
  await mkdir(path.join(root, 'sub'), { recursive: true });
  await writeFile(path.join(root, 'index.html'), '<h1>home</h1>');
  await writeFile(path.join(root, 'app.js'), 'console.log(1)');
  await writeFile(path.join(root, 'data.json'), '{"a":1}');
  await writeFile(path.join(root, 'sub', 'index.html'), '<h1>sub</h1>');
  await writeFile(path.join(workDir, 'secret.txt'), 'top secret');
  server = await startStaticServer(root);
});

afterAll(async () => {
  await server.close();
  await rm(workDir, { recursive: true, force: true });
});

/** Sends the path exactly as given, because fetch would normalise ".." segments away. */
function rawGet(rawPath: string): Promise<{ status: number; body: string }> {
  const { hostname, port } = new URL(server.url);
  return new Promise((resolve, reject) => {
    const req = request({ hostname, port, path: rawPath, method: 'GET' }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        body += chunk;
      });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

describe('static server', () => {
  it('listens on the loopback interface', () => {
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
  });

  it('serves files with the right content type', async () => {
    const js = await fetch(new URL('app.js', server.url));
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type')).toContain('text/javascript');
    expect(await js.text()).toBe('console.log(1)');

    const json = await fetch(new URL('data.json', server.url));
    expect(json.headers.get('content-type')).toContain('application/json');
  });

  it('serves index.html for directories', async () => {
    expect(await (await fetch(server.url)).text()).toBe('<h1>home</h1>');
    expect(await (await fetch(new URL('sub/', server.url))).text()).toBe('<h1>sub</h1>');
  });

  it('returns 404 for missing files', async () => {
    expect((await fetch(new URL('nope.txt', server.url))).status).toBe(404);
  });

  it('refuses to serve files outside the root', async () => {
    for (const attempt of ['/../secret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt']) {
      const { status, body } = await rawGet(attempt);
      expect(status).not.toBe(200);
      expect(body).not.toContain('top secret');
    }
  });

  it('only allows GET and HEAD', async () => {
    const response = await fetch(server.url, { method: 'POST' });
    expect(response.status).toBe(405);
  });

  it('can be closed more than once', async () => {
    const extra = await startStaticServer(workDir);
    await extra.close();
    await expect(extra.close()).resolves.toBeUndefined();
  });
});
