import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createYimstaNestApp, type YimstaNestHandle } from '../../apps/api/src/create-app.js';

function cookieHeader(value: string[] | string | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  const match = raw?.match(/(?:^|;\\s*)yimsta_token=([^;]+)/);
  if (!match) throw new Error('Expected yimsta_token cookie');
  return `yimsta_token=${match[1]}`;
}

describe('Shared API HttpOnly cookie authentication contract', () => {
  let tmpRoot: string;
  let libraryPath: string;
  let handle: YimstaNestHandle;
  let httpServer: any;

  beforeAll(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-auth-contract-'));
    libraryPath = path.join(tmpRoot, 'library');
    await fs.mkdir(libraryPath, { recursive: true });
    handle = await createYimstaNestApp({
      mode: 'memory',
      mediaLibraryRoot: tmpRoot,
      envOverride: {
        ...process.env,
        NODE_ENV: 'test',
        PREVIEW_MODE: 'true',
        DATA_DIR: path.join(tmpRoot, 'data'),
        PREVIEW_DATA_DIR: path.join(tmpRoot, 'preview'),
        JWT_SECRET: 'yimzo-auth-user-secret-32-chars-min',
        GUEST_JWT_SECRET: 'yimzo-auth-guest-secret-32-chars-min',
      },
    });
    await handle.app.listen(0, '127.0.0.1');
    httpServer = handle.app.getHttpServer();
  });

  afterAll(async () => {
    await handle?.close();
    if (tmpRoot) await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it('sets an HttpOnly preview cookie on setup and login, supports refresh via /auth/me, and revokes logout', async () => {
    const setup = await request(httpServer)
      .post('/api/setup')
      .send({
        username: 'admin',
        password: 'AdminPass123!',
        libraryName: 'Main',
        libraryPath,
        appUrls: {
          yimly: 'jukebox.example.com/',
          yimsta: 'http://karaoke.example.com',
          yimzo: 'https://manage.example.com/',
        },
      })
      .expect(201);

    expect(setup.body.appUrls).toEqual({
      yimly: 'https://jukebox.example.com',
      yimsta: 'https://karaoke.example.com',
      yimzo: 'https://manage.example.com',
    });
    expect(await handle.ctx.settingsStore.getAll()).toMatchObject({
      app_urls: {
        yimly: 'https://jukebox.example.com',
        yimsta: 'https://karaoke.example.com',
        yimzo: 'https://manage.example.com',
      },
    });

    const setupCookie = cookieHeader(setup.headers['set-cookie']);
    const setupSetCookie = (Array.isArray(setup.headers['set-cookie'])
      ? setup.headers['set-cookie'][0]
      : setup.headers['set-cookie']) as string;
    expect(setupSetCookie).toMatch(/HttpOnly/i);
    expect(setupSetCookie).toMatch(/Secure/i);
    expect(setupSetCookie).toMatch(/SameSite=None/i);
    expect(setupSetCookie).toMatch(/Partitioned/i);

    const meAfterSetup = await request(httpServer)
      .get('/api/auth/me')
      .set('Cookie', setupCookie)
      .expect(200);
    expect(meAfterSetup.body.user.username).toBe('admin');

    await request(httpServer)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'wrong-password' })
      .expect(401);

    const login = await request(httpServer)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'AdminPass123!' })
      .expect(200);
    const loginCookie = cookieHeader(login.headers['set-cookie']);
    const meAfterLogin = await request(httpServer)
      .get('/api/auth/me')
      .set('Cookie', loginCookie)
      .expect(200);
    expect(meAfterLogin.body.user.username).toBe('admin');

    await request(httpServer)
      .post('/api/auth/logout')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', loginCookie)
      .expect(200);

    await request(httpServer)
      .get('/api/auth/me')
      .set('Cookie', loginCookie)
      .expect(401);
  });
});
