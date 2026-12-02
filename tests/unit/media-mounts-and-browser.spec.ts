import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { JSDOM } from 'jsdom';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import {
  browseMediaFolders,
  MediaPathPolicyError,
  validateMediaLibraryPath,
} from '@yimsta/domain';
import { createYimstaNestApp, type YimstaNestHandle } from '../../apps/api/src/create-app.js';

function extractCookieToken(setCookie: string[] | string | undefined): string {
  const header = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  const match = header?.match(/(?:^|;\s*)yimsta_token=([^;]+)/);
  if (!match) throw new Error('Expected yimsta_token cookie');
  return decodeURIComponent(match[1]);
}

async function flushUi(): Promise<void> {
  for (let i = 0; i < 8; i++) {
    await new Promise((r) => setTimeout(r, 15));
  }
}

describe('Default media mounts, additional drives, and strict /media path policy', () => {
  const handles: YimstaNestHandle[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (handles.length) {
      await handles.pop()!.close().catch(() => {});
    }
    while (tempDirs.length) {
      await fs.rm(tempDirs.pop()!, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('enforces /media confinement, rejects /data, traversal, outside paths, symlink escapes, and unavailable directories in domain helpers', async () => {
    const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'yimsta-media-policy-'));
    tempDirs.push(sandbox);

    const mediaRoot = path.join(sandbox, 'media');
    const dataRoot = path.join(sandbox, 'data');
    const outsideDir = path.join(sandbox, 'outside');
    const drive2 = path.join(mediaRoot, 'Drive 2');
    const drive2Rock = path.join(drive2, 'Rock');
    const unreadableDir = path.join(mediaRoot, 'UnreadableDrive');
    const sampleFile = path.join(mediaRoot, 'track.mp3');

    await Promise.all([
      fs.mkdir(drive2Rock, { recursive: true }),
      fs.mkdir(dataRoot, { recursive: true }),
      fs.mkdir(outsideDir, { recursive: true }),
      fs.mkdir(unreadableDir, { recursive: true }),
    ]);
    await fs.writeFile(sampleFile, 'audio');
    await fs.chmod(unreadableDir, 0o000);
    await fs.symlink(outsideDir, path.join(mediaRoot, 'escape-outside'));
    await fs.symlink(dataRoot, path.join(mediaRoot, 'escape-data'));
    await fs.symlink(path.join(mediaRoot, 'MissingDrive'), path.join(mediaRoot, 'dangling-drive'));

    try {
      // Valid root and nested mounted drive folder
      const okRoot = await validateMediaLibraryPath(mediaRoot, {
        allowedRoot: mediaRoot,
        dataDir: dataRoot,
      });
      expect(okRoot.validPath).toBe(mediaRoot);

      const okNested = await validateMediaLibraryPath(`${drive2Rock}/`, {
        allowedRoot: mediaRoot,
        dataDir: dataRoot,
      });
      expect(okNested.validPath).toBe(drive2Rock);

      // Reject /data and configured dataDir + descendants
      for (const badData of ['/data', '/data/media', dataRoot, path.join(dataRoot, 'songs')]) {
        await expect(
          validateMediaLibraryPath(badData, { allowedRoot: mediaRoot, dataDir: dataRoot }),
        ).rejects.toMatchObject({ code: 'MEDIA_PATH_FORBIDDEN' });
      }

      // Reject outside root
      for (const outside of [outsideDir, '/etc', '/media2', '/']) {
        await expect(
          validateMediaLibraryPath(outside, { allowedRoot: mediaRoot, dataDir: dataRoot }),
        ).rejects.toMatchObject({ code: 'MEDIA_PATH_OUTSIDE_ROOT' });
      }

      // Reject traversal
      for (const traversal of [`${mediaRoot}/../data`, `${drive2Rock}/../../outside`, '../media']) {
        await expect(
          validateMediaLibraryPath(traversal, { allowedRoot: mediaRoot, dataDir: dataRoot }),
        ).rejects.toMatchObject({ code: 'PATH_TRAVERSAL_REJECTED' });
      }

      // Reject symlink escapes
      await expect(
        validateMediaLibraryPath(path.join(mediaRoot, 'escape-outside'), {
          allowedRoot: mediaRoot,
          dataDir: dataRoot,
        }),
      ).rejects.toMatchObject({ code: 'SYMLINK_ESCAPE_REJECTED' });

      await expect(
        validateMediaLibraryPath(path.join(mediaRoot, 'escape-data'), {
          allowedRoot: mediaRoot,
          dataDir: dataRoot,
        }),
      ).rejects.toBeInstanceOf(MediaPathPolicyError);

      // Reject unavailable / unmounted / unreadable / file paths
      await expect(
        validateMediaLibraryPath(path.join(mediaRoot, 'Drive 99'), {
          allowedRoot: mediaRoot,
          dataDir: dataRoot,
        }),
      ).rejects.toMatchObject({ code: 'MEDIA_PATH_UNAVAILABLE' });

      await expect(
        validateMediaLibraryPath(unreadableDir, {
          allowedRoot: mediaRoot,
          dataDir: dataRoot,
        }),
      ).rejects.toMatchObject({ code: 'MEDIA_PATH_UNAVAILABLE' });

      await expect(
        validateMediaLibraryPath(sampleFile, {
          allowedRoot: mediaRoot,
          dataDir: dataRoot,
        }),
      ).rejects.toMatchObject({ code: 'NOT_A_DIRECTORY' });

      // Folder browser lists valid drives/folders and unavailable intra-root entries, never escaping symlinks or files
      const listed = await browseMediaFolders(undefined, {
        allowedRoot: mediaRoot,
        dataDir: dataRoot,
      });
      expect(listed.currentPath).toBe(mediaRoot);
      expect(listed.canGoUp).toBe(false);
      expect(listed.parentPath).toBeNull();
      const names = listed.directories.map((d) => d.name);
      expect(names).toContain('Drive 2');
      expect(names).toContain('UnreadableDrive');
      expect(names).toContain('dangling-drive');
      expect(names).not.toContain('escape-outside');
      expect(names).not.toContain('escape-data');
      expect(names).not.toContain('track.mp3');
      expect(listed.directories.find((d) => d.name === 'UnreadableDrive')?.accessible).toBe(false);
      expect(listed.directories.find((d) => d.name === 'dangling-drive')?.accessible).toBe(false);

      const childList = await browseMediaFolders(drive2, {
        allowedRoot: mediaRoot,
        dataDir: dataRoot,
      });
      expect(childList.currentPath).toBe(drive2);
      expect(childList.canGoUp).toBe(true);
      expect(childList.parentPath).toBe(mediaRoot);
      expect(childList.directories.map((d) => d.name)).toEqual(['Rock']);
    } finally {
      await fs.chmod(unreadableDir, 0o755).catch(() => {});
    }
  });

  it('enforces strict /media policy by default on setup, folder browser, and library creation APIs', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yimsta-api-media-'));
    tempDirs.push(tmpRoot);

    const handle = await createYimstaNestApp({
      mode: 'memory',
      envOverride: {
        ...process.env,
        NODE_ENV: 'test',
        DATA_DIR: path.join(tmpRoot, 'data'),
        PREVIEW_DATA_DIR: path.join(tmpRoot, 'preview'),
        JWT_SECRET: 'media-policy-user-secret-123456',
        GUEST_JWT_SECRET: 'media-policy-guest-secret-123456',
        PREVIEW_MODE: 'true',
      },
    });
    handles.push(handle);
    await handle.app.listen(0, '127.0.0.1');
    const httpServer = handle.app.getHttpServer();

    // Default root is strictly /media
    expect(handle.ctx.mediaLibraryRoot).toBe('/media');

    const folderRes = await request(httpServer).get('/api/setup/folders').expect(200);
    expect(folderRes.body.rootPath).toBe('/media');
    expect(folderRes.body.currentPath).toBe('/media');
    expect(folderRes.body.canGoUp).toBe(false);

    // Reject /data, /etc, traversal, and missing mount in folder browser & setup
    await request(httpServer).get('/api/setup/folders?path=/data').expect(403);
    await request(httpServer).get('/api/setup/folders?path=/etc').expect(403);
    await request(httpServer).get('/api/setup/folders?path=/media/../data').expect(400);
    await request(httpServer)
      .get('/api/setup/folders?path=' + encodeURIComponent('/media/Unmounted Drive 99'))
      .expect(400);

    const badSetupData = await request(httpServer)
      .post('/api/setup')
      .send({ username: 'admin', password: 'Password123!', libraryPath: '/data' })
      .expect(403);
    expect(badSetupData.body.code).toBe('MEDIA_PATH_FORBIDDEN');
    expect(await handle.ctx.authService.isSetupCompleted()).toBe(false);

    const badSetupOutside = await request(httpServer)
      .post('/api/setup')
      .send({ username: 'admin', password: 'Password123!', libraryPath: tmpRoot })
      .expect(403);
    expect(badSetupOutside.body.code).toBe('MEDIA_PATH_OUTSIDE_ROOT');
    expect(await handle.ctx.authService.isSetupCompleted()).toBe(false);

    const badSetupTraversal = await request(httpServer)
      .post('/api/setup')
      .send({ username: 'admin', password: 'Password123!', libraryPath: '/media/../data' })
      .expect(400);
    expect(badSetupTraversal.body.code).toBe('PATH_TRAVERSAL_REJECTED');

    // Leaving libraryName and libraryPath blank defaults to 'Main Karaoke Library' and '/media'
    const okSetup = await request(httpServer)
      .post('/api/setup')
      .send({ username: 'admin', password: 'Password123!', libraryName: '', libraryPath: '' })
      .expect(201);
    const adminToken = extractCookieToken(okSetup.headers['set-cookie']);

    const libs = await handle.ctx.catalogRepo.listLibraries();
    expect(libs).toHaveLength(1);
    expect(libs[0]?.name).toBe('Main Karaoke Library');
    expect(libs[0]?.path).toBe('/media');

    // Setup folder browser must be disabled once setup is completed
    const afterSetupBrowse = await request(httpServer).get('/api/setup/folders').expect(403);
    expect(afterSetupBrowse.body.code).toBe('SETUP_ALREADY_COMPLETED');

    // Library creation API enforces the exact same /media restriction
    await request(httpServer)
      .post('/api/libraries')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', `yimsta_token=${encodeURIComponent(adminToken)}`)
      .send({ name: 'Bad Data Lib', path: '/data/media' })
      .expect(403);

    await request(httpServer)
      .post('/api/libraries')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', `yimsta_token=${encodeURIComponent(adminToken)}`)
      .send({ name: 'Bad Outside Lib', path: tmpRoot })
      .expect(403);

    await request(httpServer)
      .post('/api/libraries')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', `yimsta_token=${encodeURIComponent(adminToken)}`)
      .send({ name: 'Missing Drive', path: '/media/Drive 2' })
      .expect(400);
  });


});
