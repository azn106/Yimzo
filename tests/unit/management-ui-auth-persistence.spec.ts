import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createYimstaNestApp, type YimstaNestHandle } from '../../apps/api/src/create-app.js';

function cookieHeader(setCookie: string[] | string | undefined): string {
  const values = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  return values.map((value) => value.split(';', 1)[0]).filter(Boolean).join('; ');
}

describe('Yimzo setup, public app configuration and cookie authentication', () => {
  let tmpRoot: string;
  let libraryPath: string;
  let handle: YimstaNestHandle;
  let httpServer: any;

  beforeAll(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yimzo-auth-config-'));
    libraryPath = path.join(tmpRoot, 'library');
    await fs.mkdir(libraryPath, { recursive: true });

    handle = await createYimstaNestApp({
      mode: 'memory',
      mediaLibraryRoot: tmpRoot,
      envOverride: {
        ...process.env,
        NODE_ENV: 'development',
        PREVIEW_MODE: 'true',
        APP_ORIGIN: 'http://localhost,http://localhost:5173,http://127.0.0.1',
        YIMLY_URL: 'https://jukebox-env.example.com',
        YIMZO_URL: 'https://manager-env.example.com',
        YIMSTA_URL: 'https://karaoke-env.example.com',
        YIMSTA_DATA_DIR: path.join(tmpRoot, 'data'),
        JWT_SECRET: 'yimzo-test-user-secret-1234567890123456',
        GUEST_JWT_SECRET: 'yimzo-test-guest-secret-1234567890123456',
      },
    });
    await handle.app.listen(0, '127.0.0.1');
    httpServer = handle.app.getHttpServer();
  });

  afterAll(async () => {
    await handle?.close();
    if (tmpRoot) await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it('uses environment URLs for public config regardless of submitted setup URLs, and authenticates with HttpOnly cookies', async () => {
    const setup = await request(httpServer)
      .post('/api/setup')
      .send({
        username: 'admin',
        password: 'AdminPass123!',
        libraryName: 'Main Library',
        libraryPath,
        appUrls: {
          yimly: 'jukebox.example.com/',
          yimsta: 'http://karaoke.example.com',
          yimzo: 'https://manage.example.com/',
        },
      })
      .expect(201);

    expect(setup.body.appUrls).toEqual({
      yimly: 'https://jukebox-env.example.com',
      yimsta: 'https://karaoke-env.example.com',
      yimzo: 'https://manager-env.example.com',
    });

    const setupCookie = cookieHeader(setup.headers['set-cookie']);
    expect(setupCookie).toContain('yimsta_token=');
    const setupSetCookie = (Array.isArray(setup.headers['set-cookie'])
      ? setup.headers['set-cookie'][0]
      : setup.headers['set-cookie']) as string;
    expect(setupSetCookie).toMatch(/HttpOnly/i);
    expect(setupSetCookie).toMatch(/Secure/i);
    expect(setupSetCookie).toMatch(/SameSite=None/i);
    expect(setupSetCookie).toMatch(/Partitioned/i);

    const publicConfig = await request(httpServer).get('/api/app-config').expect(200);
    expect(publicConfig.body).toEqual({
      appUrls: {
        yimly: 'https://jukebox-env.example.com',
        yimsta: 'https://karaoke-env.example.com',
        yimzo: 'https://manager-env.example.com',
      },
    });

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
    expect(loginCookie).toContain('yimsta_token=');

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
