import crypto from 'node:crypto';
import {
  DownloadSourcesSettingsSchema,
  DownloaderSettingsSchema,
  type LyricProviderId,
  type OutboxEventEnvelope,
  type SongSeparationUpdatedPayload,
  type UserRole,
} from '@yimsta/contracts';
import {
  createOutboxEnvelope,
  type AlbumRecord,
  ArtistRecord,
  BlockedArtistRecord,
  DownloadJobRecord,
  DownloadTrackJobRecord,
  InMemoryYimstaStore,
  LibraryRecord,
  ListenEventRecord,
  LyricAssetRecord,
  LyricRecord,
  MediaActivationJournalRecord,
  MediaAssetRecord,
  MediaVariant,
  PlaylistRecord,
  QueueItemRecord,
  ReplacementJobRecord,
  RoomControllerRecord,
  RoomStateRecord,
  SeparationStatus,
  SessionRecord,
  SongRecord,
  SongVerifiedSourceRecord,
  UserRecord,
  UserSessionRecord,
} from '@yimsta/db';
import { DomainAuthError, type UserRepositoryPort } from './auth-service.js';
import { StaleReplacementError, type MediaAssetRepositoryPort } from './media-storage.js';
import { SessionDomainError, type SessionRepositoryPort } from './session-coordinator.js';
import type { CatalogRepositoryPort } from './catalog-service.js';
import {
  ActiveReplacementConflictError,
  DownloadAdmissionLimitError,
  PipelineValidationError,
  DEFAULT_DOWNLOAD_ADMISSION_LIMITS,
  ACTIVE_REPLACEMENT_STATUSES,
  DEFAULT_RUNTIME_PIPELINE_SETTINGS,
  getAllowedDownloadTrackSourceStatuses,
  type DownloadAdmissionLimits,
  type PipelineRepositoryPort,
  type RuntimePipelineSettings,
} from './pipeline-service.js';

export class InMemoryUserRepository implements UserRepositoryPort {
  constructor(private readonly store: InMemoryYimstaStore) {}

  async countUsers(): Promise<number> {
    return this.store.data.users.length;
  }

  async countAdmins(): Promise<number> {
    return this.store.data.users.filter((u) => u.role === 'admin').length;
  }

  async findByUsername(username: string): Promise<UserRecord | null> {
    return this.store.data.users.find((u) => u.username.toLowerCase() === username.toLowerCase()) ?? null;
  }

  async findById(id: number): Promise<UserRecord | null> {
    return this.store.data.users.find((u) => u.id === id) ?? null;
  }

  async listUsers(): Promise<UserRecord[]> {
    return [...this.store.data.users].sort((a, b) => a.id - b.id);
  }

  async createUser(params: { username: string; passwordHash: string; role: UserRole }): Promise<UserRecord> {
    const now = new Date();
    const rec: UserRecord = {
      id: this.store.data.counters.user++,
      username: params.username,
      passwordHash: params.passwordHash,
      role: params.role,
      createdAt: now,
      updatedAt: now,
    };
    this.store.data.users.push(rec);
    return rec;
  }

  async updateUser(id: number, patch: { role?: UserRole; passwordHash?: string }): Promise<UserRecord | null> {
    const user = this.store.data.users.find((u) => u.id === id);
    if (!user) return null;
    if (patch.role) user.role = patch.role;
    if (patch.passwordHash) user.passwordHash = patch.passwordHash;
    user.updatedAt = new Date();
    return user;
  }

  async deleteUser(id: number): Promise<boolean> {
    const idx = this.store.data.users.findIndex((u) => u.id === id);
    if (idx < 0) return false;
    this.store.data.users.splice(idx, 1);
    this.store.data.userSessions = this.store.data.userSessions.filter((s) => s.userId !== id);
    return true;
  }

  async createUserSession(params: {
    id: string;
    userId: number;
    tokenJti: string;
    expiresAt: Date;
    userAgent?: string | null;
    ipHash?: string | null;
  }): Promise<UserSessionRecord> {
    const rec: UserSessionRecord = {
      id: params.id,
      userId: params.userId,
      tokenJti: params.tokenJti,
      createdAt: new Date(),
      expiresAt: params.expiresAt,
      revokedAt: null,
      lastUsedAt: null,
      userAgent: params.userAgent ?? null,
      ipHash: params.ipHash ?? null,
    };
    this.store.data.userSessions.push(rec);
    return rec;
  }

  async findUserSessionByJti(tokenJti: string): Promise<UserSessionRecord | null> {
    return this.store.data.userSessions.find((s) => s.tokenJti === tokenJti) ?? null;
  }

  async listUserSessions(userId: number): Promise<UserSessionRecord[]> {
    return this.store.data.userSessions
      .filter((s) => s.userId === userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((s) => ({ ...s }));
  }

  async touchUserSession(tokenJti: string, at: Date): Promise<void> {
    const found = this.store.data.userSessions.find((s) => s.tokenJti === tokenJti);
    if (found && !found.revokedAt) {
      found.lastUsedAt = at;
    }
  }

  async revokeUserSessionByJti(tokenJti: string, at = new Date()): Promise<boolean> {
    const found = this.store.data.userSessions.find((s) => s.tokenJti === tokenJti);
    if (!found || found.revokedAt) return false;
    found.revokedAt = at;
    return true;
  }

  async revokeUserSessionById(
    sessionId: string,
    userId: number,
    at = new Date(),
  ): Promise<{ revoked: boolean; tokenJti?: string }> {
    const found = this.store.data.userSessions.find(
      (s) => s.id === sessionId && s.userId === userId,
    );
    if (!found || found.revokedAt) return { revoked: false };
    found.revokedAt = at;
    return { revoked: true, tokenJti: found.tokenJti };
  }

  async revokeUserSessionsByUserId(userId: number, at = new Date()): Promise<number> {
    let count = 0;
    for (const s of this.store.data.userSessions) {
      if (s.userId === userId && !s.revokedAt) {
        s.revokedAt = at;
        count += 1;
      }
    }
    return count;
  }

  async withLock<T>(lockKey: string, fn: () => Promise<T>): Promise<T> {
    return this.store.withLock(lockKey, () => this.store.withTransaction(() => fn()));
  }
}

export class InMemoryMediaAssetRepository implements MediaAssetRepositoryPort {
  constructor(private readonly store: InMemoryYimstaStore) {}

  async getNextAssetVersion(songId: number, variant: MediaVariant): Promise<number> {
    const versions = this.store.data.mediaAssets
      .filter((a) => a.songId === songId && a.variant === variant)
      .map((a) => a.version);
    return versions.length ? Math.max(...versions) + 1 : 1;
  }

  async insertAsset(record: MediaAssetRecord): Promise<void> {
    this.store.data.mediaAssets.push(structuredClone(record));
  }

  async recordActivationIntent(params: {
    assetId: string;
    songId: number;
    variant: MediaVariant;
    version: number;
    replacementJobId?: string;
    journal?: MediaActivationJournalRecord;
  }): Promise<void> {
    await this.store.withTransaction(async () => {
      const asset = this.store.data.mediaAssets.find((a) => a.id === params.assetId);
      if (asset) {
        asset.state = 'activating';
        if (params.replacementJobId) {
          asset.replacementJobId = params.replacementJobId;
        }
      }
      if (params.journal) {
        const idx = this.store.data.mediaActivationJournals.findIndex(
          (j) => j.id === params.journal!.id,
        );
        const clone = structuredClone(params.journal);
        if (idx >= 0) {
          this.store.data.mediaActivationJournals[idx] = clone;
        } else {
          this.store.data.mediaActivationJournals.push(clone);
        }
      }
    });
  }

  async markJournalFsActivated(journalId: string): Promise<void> {
    const journal = this.store.data.mediaActivationJournals.find((j) => j.id === journalId);
    if (journal) {
      journal.fsActivated = true;
      journal.status = 'fs_activated';
      journal.updatedAt = new Date();
    }
  }

  async markAssetActivated(
    assetId: string,
    songId: number,
    variant: MediaVariant,
    version: number,
    options?: { journalId?: string | null; expectedPreviousVersion?: number | null },
  ): Promise<void> {
    await this.store.withLock(`song-media:${songId}`, async () => {
      await this.store.withTransaction(async () => {
        const song = this.store.data.songs.find((s) => s.id === songId);
        if (
          options?.expectedPreviousVersion !== undefined &&
          options?.expectedPreviousVersion !== null
        ) {
          if (song && song.activeAssetVersion > options.expectedPreviousVersion) {
            throw new StaleReplacementError();
          }
          const newerVariantActive = this.store.data.mediaAssets.find(
            (a) =>
              a.songId === songId &&
              a.variant === variant &&
              a.state === 'active' &&
              a.id !== assetId &&
              a.version > options.expectedPreviousVersion!,
          );
          if (newerVariantActive) {
            throw new StaleReplacementError();
          }
        }

        const now = new Date();
        for (const a of this.store.data.mediaAssets) {
          if (
            a.songId === songId &&
            a.variant === variant &&
            a.state === 'active' &&
            a.id !== assetId
          ) {
            a.state = 'superseded';
          }
          if (a.id === assetId) {
            a.state = 'active';
            a.activatedAt = now;
          }
        }
        if (song) {
          song.activeAssetVersion = version;
          song.updatedAt = now;
        }
        if (options?.journalId) {
          const journal = this.store.data.mediaActivationJournals.find(
            (j) => j.id === options.journalId,
          );
          if (journal) {
            journal.pgCommitted = true;
            journal.status = 'committed';
            journal.recoveryRequired = false;
            journal.recoveryCompleted = true;
            journal.updatedAt = now;
          }
        }
      });
    });
  }

  async commitReplacementActivations(params: {
    songId: number;
    activations: Array<{
      assetId: string;
      variant: MediaVariant;
      version: number;
      journalId?: string | null;
    }>;
    expectedPreviousVersion?: number | null;
    songUpdate?: {
      mainAudioPath?: string | null;
      instrumentalAudioPath?: string | null;
      vocalAudioPath?: string | null;
      artworkPath?: string | null;
      duration?: number;
      fileSize?: number;
      format?: string;
      variant?: MediaVariant;
      activeAssetVersion: number;
    };
  }): Promise<void> {
    await this.store.withLock(`song-media:${params.songId}`, async () => {
      await this.store.withTransaction(async () => {
        const song = this.store.data.songs.find((s) => s.id === params.songId);
        if (!song) {
          throw new Error(`Song ${params.songId} not found during activation commit`);
        }

        if (
          params.expectedPreviousVersion !== undefined &&
          params.expectedPreviousVersion !== null
        ) {
          if (song.activeAssetVersion !== params.expectedPreviousVersion) {
            throw new StaleReplacementError();
          }
          for (const act of params.activations) {
            const conflicting = this.store.data.mediaAssets.find(
              (a) =>
                a.songId === params.songId &&
                a.variant === act.variant &&
                a.state === 'active' &&
                a.id !== act.assetId &&
                a.version > params.expectedPreviousVersion!,
            );
            if (conflicting) {
              throw new StaleReplacementError();
            }
          }
        }

        const now = new Date();
        for (const act of params.activations) {
          for (const a of this.store.data.mediaAssets) {
            if (
              a.songId === params.songId &&
              a.variant === act.variant &&
              a.state === 'active' &&
              a.id !== act.assetId
            ) {
              a.state = 'superseded';
            }
            if (a.id === act.assetId) {
              a.state = 'active';
              a.activatedAt = now;
            }
          }
          if (act.journalId) {
            const journal = this.store.data.mediaActivationJournals.find(
              (j) => j.id === act.journalId,
            );
            if (journal) {
              journal.pgCommitted = true;
              journal.status = 'committed';
              journal.recoveryRequired = false;
              journal.recoveryCompleted = true;
              journal.updatedAt = now;
            }
          }
        }

        if (params.songUpdate) {
          if (params.songUpdate.mainAudioPath !== undefined) {
            song.mainAudioPath = params.songUpdate.mainAudioPath;
          }
          if (params.songUpdate.instrumentalAudioPath !== undefined) {
            song.instrumentalAudioPath = params.songUpdate.instrumentalAudioPath;
          }
          if (params.songUpdate.vocalAudioPath !== undefined) {
            song.vocalAudioPath = params.songUpdate.vocalAudioPath;
          }
          if (params.songUpdate.artworkPath !== undefined) {
            song.artworkPath = params.songUpdate.artworkPath;
          }
          if (params.songUpdate.duration !== undefined) {
            song.duration = params.songUpdate.duration;
          }
          if (params.songUpdate.fileSize !== undefined) {
            song.fileSize = params.songUpdate.fileSize;
          }
          if (params.songUpdate.format !== undefined) {
            song.format = params.songUpdate.format;
          }
          if (params.songUpdate.variant !== undefined) {
            song.variant = params.songUpdate.variant;
          }
          song.activeAssetVersion = params.songUpdate.activeAssetVersion;
        } else if (params.activations.length > 0) {
          song.activeAssetVersion = Math.max(
            ...params.activations.map((a) => a.version),
            song.activeAssetVersion,
          );
        }
        song.updatedAt = now;
      });
    });
  }

  async deactivateAndRestoreAsset(params: {
    failedAssetId: string;
    songId: number;
    variant: MediaVariant;
    restoreAssetId?: string | null;
    restoreSongActiveVersion?: number | null;
    journalId?: string | null;
    failureReason?: string | null;
  }): Promise<void> {
    await this.store.withTransaction(async () => {
      const now = new Date();
      const failedAsset = this.store.data.mediaAssets.find((a) => a.id === params.failedAssetId);
      if (failedAsset) {
        failedAsset.state = 'failed';
        failedAsset.activatedAt = null;
      }
      if (params.restoreAssetId) {
        const restored = this.store.data.mediaAssets.find(
          (a) =>
            a.id === params.restoreAssetId &&
            a.songId === params.songId &&
            a.variant === params.variant,
        );
        if (restored) {
          restored.state = 'active';
        }
      }
      if (
        params.restoreSongActiveVersion !== undefined &&
        params.restoreSongActiveVersion !== null
      ) {
        const song = this.store.data.songs.find((s) => s.id === params.songId);
        if (song) {
          song.activeAssetVersion = params.restoreSongActiveVersion;
          song.updatedAt = now;
        }
      }
      if (params.journalId) {
        const journal = this.store.data.mediaActivationJournals.find(
          (j) => j.id === params.journalId,
        );
        if (journal) {
          journal.pgCommitted = false;
          if (params.failureReason !== undefined) {
            journal.failureReason = params.failureReason;
          }
          journal.updatedAt = now;
        }
      }
    });
  }

  async markAssetFailed(assetId: string): Promise<void> {
    const asset = this.store.data.mediaAssets.find((a) => a.id === assetId);
    if (asset) asset.state = 'failed';
  }

  async listAssetsBySong(songId: number): Promise<MediaAssetRecord[]> {
    return this.store.data.mediaAssets.filter((a) => a.songId === songId);
  }

  async listAllAssets(): Promise<MediaAssetRecord[]> {
    return [...this.store.data.mediaAssets];
  }

  async getJournal(journalId: string): Promise<MediaActivationJournalRecord | null> {
    const found = this.store.data.mediaActivationJournals.find((j) => j.id === journalId);
    return found ? structuredClone(found) : null;
  }

  async listJournals(filter?: {
    songId?: number;
    replacementJobId?: string;
  }): Promise<MediaActivationJournalRecord[]> {
    let rows = this.store.data.mediaActivationJournals;
    if (filter?.songId !== undefined) {
      rows = rows.filter((j) => j.songId === filter.songId);
    }
    if (filter?.replacementJobId !== undefined) {
      rows = rows.filter((j) => j.replacementJobId === filter.replacementJobId);
    }
    return [...rows]
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((j) => structuredClone(j));
  }

  async updateJournal(
    journalId: string,
    patch: Partial<Omit<MediaActivationJournalRecord, 'id' | 'songId' | 'createdAt'>>,
  ): Promise<void> {
    const found = this.store.data.mediaActivationJournals.find((j) => j.id === journalId);
    if (!found) return;
    Object.assign(found, patch, { updatedAt: new Date() });
  }

  async withRecoveryLock<T>(fn: () => Promise<T>): Promise<T> {
    return this.store.withLock('media:reconciliation', fn);
  }

  async getSongPathsAndVersion(songId: number): Promise<{
    mainAudioPath: string | null;
    instrumentalAudioPath: string | null;
    vocalAudioPath: string | null;
    activeAssetVersion: number;
  } | null> {
    const song = this.store.data.songs.find((s) => s.id === songId);
    if (!song) return null;
    return {
      mainAudioPath: song.mainAudioPath,
      instrumentalAudioPath: song.instrumentalAudioPath,
      vocalAudioPath: song.vocalAudioPath ?? null,
      activeAssetVersion: song.activeAssetVersion,
    };
  }

  async restoreSongPathsAndVersion(
    songId: number,
    patch: {
      mainAudioPath?: string | null;
      instrumentalAudioPath?: string | null;
      vocalAudioPath?: string | null;
      activeAssetVersion?: number;
    },
  ): Promise<void> {
    const song = this.store.data.songs.find((s) => s.id === songId);
    if (!song) return;
    if (patch.mainAudioPath !== undefined) song.mainAudioPath = patch.mainAudioPath;
    if (patch.instrumentalAudioPath !== undefined) {
      song.instrumentalAudioPath = patch.instrumentalAudioPath;
    }
    if (patch.vocalAudioPath !== undefined) {
      song.vocalAudioPath = patch.vocalAudioPath;
    }
    if (patch.activeAssetVersion !== undefined) {
      song.activeAssetVersion = patch.activeAssetVersion;
    }
    song.updatedAt = new Date();
  }
}

export class InMemorySessionRepository implements SessionRepositoryPort {
  constructor(private readonly store: InMemoryYimstaStore) {}

  async withTransaction<T>(fn: () => Promise<T>): Promise<T> {
    return this.store.withTransaction(() => fn());
  }

  async findActiveSessionByCode(roomCode: string): Promise<SessionRecord | null> {
    return (
      this.store.data.sessions.find(
        (s) => s.roomCode.toUpperCase() === roomCode.toUpperCase() && s.status === 'active',
      ) ?? null
    );
  }

  async findSessionById(
    sessionId: string,
    _options?: { forUpdate?: boolean },
  ): Promise<SessionRecord | null> {
    return this.store.data.sessions.find((s) => s.id === sessionId) ?? null;
  }

  async listActiveSessions(filter?: { hostUserId?: number }): Promise<SessionRecord[]> {
    return this.store.data.sessions.filter(
      (s) =>
        s.status === 'active' &&
        (filter?.hostUserId === undefined || s.hostUserId === filter.hostUserId),
    );
  }

  async listStaleActiveSessions(cutoff: Date): Promise<SessionRecord[]> {
    return this.store.data.sessions.filter(
      (s) => s.status === 'active' && s.lastHostHeartbeatAt.getTime() <= cutoff.getTime(),
    );
  }

  async createSession(params: {
    id: string;
    roomCode: string;
    name: string;
    hostUserId: number;
    defaultVariant: 'original' | 'instrumental';
    defaultLyricsFormat: 'lrc' | 'elrc';
  }): Promise<{ session: SessionRecord; state: RoomStateRecord }> {
    const now = new Date();
    const session: SessionRecord = {
      id: params.id,
      roomCode: params.roomCode,
      name: params.name,
      hostUserId: params.hostUserId,
      status: 'active',
      fenceToken: 1,
      lastHostHeartbeatAt: now,
      createdAt: now,
      closedAt: null,
    };
    const state: RoomStateRecord = {
      sessionId: params.id,
      currentQueueItemId: null,
      currentSongId: null,
      playbackEpoch: 0,
      queueVersion: 0,
      seekEpoch: 0,
      playing: false,
      positionSeconds: 0,
      positionMs: 0,
      durationSeconds: 0,
      variant: params.defaultVariant,
      lyricsFormat: params.defaultLyricsFormat,
      lrcOffsetMs: 0,
      elrcOffsetMs: 0,
      lyricsSettings: null,
      updatedAt: now,
    };
    this.store.data.sessions.push(session);
    this.store.data.roomStates.push(state);
    return { session, state };
  }

  private assertExpectedFence(sessionId: string, expectedFenceToken?: number): SessionRecord | null {
    const session = this.store.data.sessions.find((row) => row.id === sessionId) ?? null;
    if (expectedFenceToken !== undefined) {
      if (session && session.fenceToken !== expectedFenceToken) {
        throw new SessionDomainError(
          409,
          'STALE_FENCE_TOKEN',
          'Stale fence token detected at repository mutation boundary',
        );
      }
    }
    return session;
  }

  async advanceSessionFenceToken(
    sessionId: string,
    nextFenceToken: number,
  ): Promise<SessionRecord> {
    const session = this.store.data.sessions.find((row) => row.id === sessionId);
    if (!session || session.status !== 'active') {
      throw new SessionDomainError(404, 'SESSION_NOT_ACTIVE', 'Session not active');
    }
    if (session.fenceToken >= nextFenceToken) {
      throw new SessionDomainError(
        409,
        'STALE_FENCE_TOKEN',
        `Stale fence token ${nextFenceToken} rejected (persisted=${session.fenceToken})`,
      );
    }
    session.fenceToken = nextFenceToken;
    return { ...session };
  }

  async closeSession(
    sessionId: string,
    closedAt: Date,
    options?: { expectedFenceToken?: number },
  ): Promise<SessionRecord | null> {
    const s = this.assertExpectedFence(sessionId, options?.expectedFenceToken);
    if (!s) return null;
    s.status = 'closed';
    s.closedAt = closedAt;
    return s;
  }

  async updateHostHeartbeat(
    sessionId: string,
    at: Date,
    options?: { expectedFenceToken?: number },
  ): Promise<void> {
    const s = this.assertExpectedFence(sessionId, options?.expectedFenceToken);
    if (!s) return;
    if (options?.expectedFenceToken !== undefined && s.status !== 'active') {
      return;
    }
    s.lastHostHeartbeatAt = at;
  }

  async updateSessionHost(
    sessionId: string,
    hostUserId: number,
    options?: { expectedFenceToken?: number },
  ): Promise<SessionRecord | null> {
    const s = this.assertExpectedFence(sessionId, options?.expectedFenceToken);
    if (!s || s.status !== 'active') return null;
    s.hostUserId = hostUserId;
    return s;
  }

  async upsertRoomController(params: {
    sessionId: string;
    controllerId: string;
    displayName: string;
    clientType: 'singer' | 'display';
    tokenJti: string;
  }): Promise<RoomControllerRecord> {
    const now = new Date();
    const existing = this.store.data.roomControllers.find(
      (c) => c.sessionId === params.sessionId && c.controllerId === params.controllerId,
    );
    if (existing) {
      if (existing.revoked) {
        throw new DomainAuthError(403, 'GUEST_REVOKED', 'Guest session controller has been revoked');
      }
      existing.displayName = params.displayName;
      existing.clientType = params.clientType;
      existing.tokenJti = params.tokenJti;
      existing.lastSeenAt = now;
      return existing;
    }
    const created: RoomControllerRecord = {
      id: this.store.data.counters.controller++,
      sessionId: params.sessionId,
      controllerId: params.controllerId,
      displayName: params.displayName,
      clientType: params.clientType,
      tokenJti: params.tokenJti,
      revoked: false,
      joinedAt: now,
      lastSeenAt: now,
    };
    this.store.data.roomControllers.push(created);
    return created;
  }

  async findRoomController(sessionId: string, controllerId: string): Promise<RoomControllerRecord | null> {
    return (
      this.store.data.roomControllers.find(
        (c) => c.sessionId === sessionId && c.controllerId === controllerId,
      ) ?? null
    );
  }

  async revokeRoomController(sessionId: string, controllerId: string): Promise<void> {
    const c = await this.findRoomController(sessionId, controllerId);
    if (c) c.revoked = true;
  }

  async getRoomState(sessionId: string): Promise<RoomStateRecord | null> {
    return this.store.data.roomStates.find((r) => r.sessionId === sessionId) ?? null;
  }

  async updateRoomState(
    sessionId: string,
    patch: Partial<RoomStateRecord>,
    options?: { expectedFenceToken?: number },
  ): Promise<RoomStateRecord> {
    const st = this.store.data.roomStates.find((r) => r.sessionId === sessionId);
    if (!st) throw new Error(`Room state missing for ${sessionId}`);
    if (options?.expectedFenceToken !== undefined) {
      const session = this.store.data.sessions.find((s) => s.id === sessionId);
      if (!session || session.fenceToken !== options.expectedFenceToken) {
        throw new SessionDomainError(
          409,
          'STALE_FENCE_TOKEN',
          'Stale fence token detected at room state mutation boundary',
        );
      }
    }
    Object.assign(st, patch, { updatedAt: new Date() });
    return st;
  }

  async listQueue(sessionId: string): Promise<QueueItemRecord[]> {
    return this.store.data.queueItems
      .filter((q) => q.sessionId === sessionId && (q.status === 'queued' || q.status === 'playing'))
      .sort((a, b) => a.position - b.position || a.id - b.id);
  }

  async findQueueItemById(itemId: number): Promise<QueueItemRecord | null> {
    return this.store.data.queueItems.find((q) => q.id === itemId) ?? null;
  }

  async insertQueueItem(params: {
    sessionId: string;
    songId: number | null;
    downloadJobId: string | null;
    downloadStatus: 'queued' | 'downloading' | 'processing' | 'ready' | 'failed' | null;
    songTitle: string;
    artistName: string;
    userId: number | null;
    controllerId: string | null;
    userName: string | null;
    status: 'queued' | 'playing';
    expectedFenceToken?: number;
  }): Promise<QueueItemRecord> {
    if (params.expectedFenceToken !== undefined) {
      const session = this.assertExpectedFence(params.sessionId, params.expectedFenceToken);
      if (!session || session.status !== 'active') {
        throw new SessionDomainError(404, 'SESSION_NOT_ACTIVE', 'Session not found or closed');
      }
    }
    const now = new Date();
    const existingPositions = this.store.data.queueItems
      .filter((q) => q.sessionId === params.sessionId)
      .map((q) => q.position);
    const nextPos = existingPositions.length ? Math.max(...existingPositions) + 1 : 0;

    const item: QueueItemRecord = {
      id: this.store.data.counters.queueItem++,
      sessionId: params.sessionId,
      songId: params.songId,
      downloadJobId: params.downloadJobId,
      downloadStatus: params.downloadStatus,
      songTitle: params.songTitle,
      artistName: params.artistName,
      userId: params.userId,
      controllerId: params.controllerId,
      userName: params.userName,
      position: nextPos,
      status: params.status,
      createdAt: now,
      updatedAt: now,
    };
    this.store.data.queueItems.push(item);
    return item;
  }

  async updateQueueItem(
    itemId: number,
    patch: Partial<QueueItemRecord>,
    options?: { expectedFenceToken?: number; sessionId?: string },
  ): Promise<QueueItemRecord | null> {
    const item = this.store.data.queueItems.find((q) => q.id === itemId);
    if (!item) return null;
    if (options?.sessionId !== undefined && item.sessionId !== options.sessionId) {
      return null;
    }
    if (options?.expectedFenceToken !== undefined) {
      const session = this.store.data.sessions.find((s) => s.id === item.sessionId);
      if (!session || session.fenceToken !== options.expectedFenceToken) {
        throw new SessionDomainError(
          409,
          'STALE_FENCE_TOKEN',
          'Stale fence token detected at queue item update boundary',
        );
      }
    }
    Object.assign(item, patch, { updatedAt: new Date() });
    return item;
  }

  async deleteQueueItem(
    itemId: number,
    sessionId?: string,
    options?: { expectedFenceToken?: number },
  ): Promise<void> {
    const idx = this.store.data.queueItems.findIndex(
      (q) => q.id === itemId && (sessionId === undefined || q.sessionId === sessionId),
    );
    if (idx < 0) return;
    if (options?.expectedFenceToken !== undefined) {
      const targetSessionId = this.store.data.queueItems[idx].sessionId;
      const session = this.store.data.sessions.find((s) => s.id === targetSessionId);
      if (!session || session.fenceToken !== options.expectedFenceToken) {
        throw new SessionDomainError(
          409,
          'STALE_FENCE_TOKEN',
          'Stale fence token detected at queue item delete boundary',
        );
      }
    }
    this.store.data.queueItems.splice(idx, 1);
  }

  async reorderQueueItems(
    sessionId: string,
    orderedIds: number[],
    options?: { expectedFenceToken?: number },
  ): Promise<void> {
    if (options?.expectedFenceToken !== undefined) {
      const session = this.assertExpectedFence(sessionId, options.expectedFenceToken);
      if (!session || session.status !== 'active') {
        throw new SessionDomainError(404, 'SESSION_NOT_ACTIVE', 'Session not found or closed');
      }
    }
    for (const id of orderedIds) {
      const item = this.store.data.queueItems.find(
        (q) => q.id === id && q.sessionId === sessionId && q.status === 'queued',
      );
      if (!item) {
        throw new SessionDomainError(
          400,
          'INVALID_REORDER_IDS',
          'orderedItemIds may only reference upcoming queued items in this session',
        );
      }
    }
    const now = new Date();
    orderedIds.forEach((id, idx) => {
      const item = this.store.data.queueItems.find(
        (q) => q.id === id && q.sessionId === sessionId && q.status === 'queued',
      );
      if (item) {
        item.position = idx;
        item.updatedAt = now;
      }
    });
  }

  async findSongSummary(songId: number): Promise<{ song: SongRecord; artistName: string } | null> {
    const song = this.store.data.songs.find((s) => s.id === songId);
    if (!song) return null;
    const artist = this.store.data.artists.find((a) => a.id === song.artistId);
    return { song, artistName: artist?.name ?? 'Unknown Artist' };
  }

  async updateQueueItemsByDownloadJob(
    downloadJobId: string,
    patch: Partial<QueueItemRecord>,
  ): Promise<QueueItemRecord[]> {
    const matched = this.store.data.queueItems.filter((q) => q.downloadJobId === downloadJobId);
    for (const item of matched) {
      Object.assign(item, patch, { updatedAt: new Date() });
    }
    return matched;
  }
}

export class InMemoryCatalogRepository implements CatalogRepositoryPort {
  constructor(private readonly store: InMemoryYimstaStore) {}

  async listLibraries(): Promise<LibraryRecord[]> {
    return [...this.store.data.libraries];
  }

  async findLibraryById(id: number): Promise<LibraryRecord | null> {
    return this.store.data.libraries.find((l) => l.id === id) ?? null;
  }

  async findLibraryByPath(libPath: string): Promise<LibraryRecord | null> {
    return this.store.data.libraries.find((l) => l.path === libPath) ?? null;
  }

  async createLibrary(name: string, libPath: string): Promise<LibraryRecord> {
    const rec: LibraryRecord = {
      id: this.store.data.counters.library++,
      name,
      path: libPath,
      lastScannedAt: null,
      createdAt: new Date(),
    };
    this.store.data.libraries.push(rec);
    return rec;
  }

  async deleteLibrary(id: number): Promise<boolean> {
    const idx = this.store.data.libraries.findIndex((l) => l.id === id);
    if (idx < 0) return false;
    this.store.data.libraries.splice(idx, 1);
    this.store.data.songs = this.store.data.songs.filter((s) => s.libraryId !== id);
    return true;
  }

  async updateLibraryScanTimestamp(id: number, at: Date): Promise<void> {
    const lib = await this.findLibraryById(id);
    if (lib) lib.lastScannedAt = at;
  }

  async getOrCreateArtist(name: string): Promise<ArtistRecord> {
    const trimmed = name.trim() || 'Unknown Artist';
    const existing = this.store.data.artists.find(
      (a) => a.name.trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (existing) return existing;
    const created: ArtistRecord = {
      id: this.store.data.counters.artist++,
      name: trimmed,
      artworkPath: null,
      artworkSource: null,
      artworkSourceUrl: null,
      artworkVerified: false,
      artworkFetchedAt: null,
      artworkRefreshAfter: null,
      artworkLibraryId: null,
      musicbrainzId: null,
    };
    this.store.data.artists.push(created);
    return created;
  }

  async updateArtistMetadata(
    id: number,
    patch: Partial<Pick<ArtistRecord, 'artworkPath' | 'artworkSource' | 'artworkSourceUrl' | 'artworkVerified' | 'artworkFetchedAt' | 'artworkRefreshAfter' | 'artworkLibraryId' | 'musicbrainzId'>>,
  ): Promise<ArtistRecord | null> {
    const artist = this.store.data.artists.find((entry) => entry.id === id);
    if (!artist) return null;
    Object.assign(artist, patch);
    return artist;
  }

  async getOrCreateAlbum(params: {
    artistId: number;
    title: string;
    year?: number | null;
    artworkPath?: string | null;
  }): Promise<AlbumRecord> {
    const existing = this.store.data.albums.find(
      (a) => a.artistId === params.artistId && a.title === params.title,
    );
    if (existing) {
      if (params.artworkPath && !existing.artworkPath) existing.artworkPath = params.artworkPath;
      if (params.year && !existing.year) existing.year = params.year;
      return existing;
    }
    const created: AlbumRecord = {
      id: this.store.data.counters.album++,
      artistId: params.artistId,
      title: params.title,
      year: params.year ?? null,
      artworkPath: params.artworkPath ?? null,
    };
    this.store.data.albums.push(created);
    return created;
  }

  async updateAlbumMetadata(
    albumId: number,
    patch: Partial<Pick<AlbumRecord, 'title' | 'year' | 'artworkPath'>>,
  ): Promise<AlbumRecord | null> {
    const album = this.store.data.albums.find((a) => a.id === albumId);
    if (!album) return null;
    if (patch.title !== undefined) album.title = patch.title;
    if (patch.year !== undefined) album.year = patch.year;
    if (patch.artworkPath !== undefined) album.artworkPath = patch.artworkPath;
    return album;
  }

  async listArtistsPage(filter: { limit: number; afterName?: string; afterId?: number }): Promise<{ rows: Array<ArtistRecord & { songCount: number }>; total: number }> {
    const all = await this.listArtists();
    const sorted = all.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id - b.id);
    const remaining = filter.afterName !== undefined && filter.afterId !== undefined
      ? sorted.filter((artist) => artist.name.toLowerCase() > filter.afterName!.toLowerCase()
          || (artist.name.toLowerCase() === filter.afterName!.toLowerCase() && artist.id > filter.afterId!))
      : sorted;
    return { total: all.length, rows: remaining.slice(0, filter.limit + 1) };
  }

  async listAlbumsPage(filter: { limit: number; afterTitle?: string; afterId?: number }): Promise<{ rows: Array<AlbumRecord & { artistName: string; songCount: number; artistArtworkPath?: string | null; artistArtworkVerified?: boolean }>; total: number }> {
    const all = (await this.listAlbums()).map((album) => {
      const artist = this.store.data.artists.find((entry) => entry.id === album.artistId);
      return {
        ...album,
        artistArtworkPath: artist?.artworkPath ?? null,
        artistArtworkVerified: Boolean(artist?.artworkVerified),
      };
    });
    const sorted = all.sort((a, b) => a.title.toLowerCase().localeCompare(b.title.toLowerCase()) || a.id - b.id);
    const remaining = filter.afterTitle !== undefined && filter.afterId !== undefined
      ? sorted.filter((album) => album.title.toLowerCase() > filter.afterTitle!.toLowerCase()
          || (album.title.toLowerCase() === filter.afterTitle!.toLowerCase() && album.id > filter.afterId!))
      : sorted;
    return { total: all.length, rows: remaining.slice(0, filter.limit + 1) };
  }

  async searchInstant(query: string, limit: number): Promise<Array<{
    type: 'song' | 'artist' | 'album'; id: string; title: string; subtitle: string; artworkUrl: string | null;
  }>> {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const results: Array<{ type: 'song' | 'artist' | 'album'; id: string; title: string; subtitle: string; artworkUrl: string | null }> = [];
    const artistLimit = Math.max(0, Math.floor(limit / 4));
    const songLimit = Math.max(1, Math.floor(limit / 2));
    const albumLimit = Math.max(0, limit - songLimit - artistLimit);

    const matchingSongs = this.store.data.songs
      .filter((s) => !s.isHidden && Boolean(s.mainAudioPath || s.instrumentalAudioPath || s.vocalAudioPath))
      .filter((s) => {
        if (s.title.toLowerCase().startsWith(q)) return true;
        const primary = this.store.data.artists.find((a) => a.id === s.artistId);
        return Boolean(primary?.name.toLowerCase().startsWith(q));
      })
      .sort((a, b) => a.title.toLowerCase().localeCompare(b.title.toLowerCase()) || a.id - b.id)
      .slice(0, songLimit);
    for (const s of matchingSongs) {
      const artist = this.store.data.artists.find((a) => a.id === s.artistId);
      const album = s.albumId ? this.store.data.albums.find((alb) => alb.id === s.albumId) : null;
      const hasArtwork = Boolean(s.artworkPath || album?.artworkPath || (artist?.artworkPath && artist?.artworkVerified === true));
      results.push({
        type: 'song',
        id: String(s.id),
        title: s.title,
        subtitle: artist?.name ?? 'Unknown Artist',
        artworkUrl: hasArtwork ? `/api/songs/${s.id}/artwork` : null,
      });
    }

    const matchingArtists = this.store.data.artists
      .filter((a) => a.name.toLowerCase().startsWith(q))
      .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id - b.id)
      .slice(0, artistLimit);
    for (const a of matchingArtists) {
      results.push({
        type: 'artist',
        id: String(a.id),
        title: a.name,
        subtitle: 'Artist',
        artworkUrl: a.artworkPath && a.artworkVerified === true ? `/api/artists/${a.id}/artwork` : null,
      });
    }

    const matchingAlbums = this.store.data.albums
      .filter((alb) => alb.title.toLowerCase().startsWith(q))
      .sort((a, b) => a.title.toLowerCase().localeCompare(b.title.toLowerCase()) || a.id - b.id)
      .slice(0, albumLimit);
    for (const alb of matchingAlbums) {
      const artist = this.store.data.artists.find((a) => a.id === alb.artistId);
      results.push({
        type: 'album',
        id: String(alb.id),
        title: alb.title,
        subtitle: artist?.name ?? 'Unknown Artist',
        artworkUrl: alb.artworkPath || (artist?.artworkPath && artist?.artworkVerified === true) ? `/api/albums/${alb.id}/artwork` : null,
      });
    }

    return results.slice(0, limit);
  }

  async getArtistById(id: number): Promise<ArtistRecord | null> {
    return this.store.data.artists.find((artist) => artist.id === id) ?? null;
  }

  async listArtists(): Promise<Array<ArtistRecord & { songCount: number }>> {
    return this.store.data.artists.map((a) => {
      const songIds = new Set<number>();
      for (const s of this.store.data.songs) {
        if (!s.isHidden && s.artistId === a.id) songIds.add(s.id);
      }
      for (const sa of this.store.data.songArtists) {
        if (sa.artistId === a.id && this.store.data.songs.some((song) => song.id === sa.songId && !song.isHidden)) songIds.add(sa.songId);
      }
      return { ...a, songCount: songIds.size };
    });
  }

  async listRecentAlbums(limit: number): Promise<Array<AlbumRecord & { artistName: string; songCount: number; artistArtworkPath?: string | null; artistArtworkVerified?: boolean }>> {
    const safeLimit = Math.max(1, Math.min(Math.floor(limit), 100));
    return (await this.listAlbums())
      .sort((left, right) => right.id - left.id)
      .slice(0, safeLimit)
      .map((album) => {
        const artist = this.store.data.artists.find((entry) => entry.id === album.artistId);
        return {
          ...album,
          artistArtworkPath: artist?.artworkPath ?? null,
          artistArtworkVerified: Boolean(artist?.artworkVerified),
        };
      });
  }

  async listAlbums(): Promise<Array<AlbumRecord & { artistName: string; songCount: number }>> {
    return this.store.data.albums.map((alb) => {
      const artist = this.store.data.artists.find((a) => a.id === alb.artistId);
      const songCount = this.store.data.songs.filter((s) => s.albumId === alb.id && !s.isHidden).length;
      return { ...alb, artistName: artist?.name ?? 'Unknown Artist', songCount };
    });
  }

  async listSongs(filter?: {
    playlistId?: number;
    artistId?: number;
    albumId?: number;
    favoritesForUserId?: number;
  }): Promise<SongRecord[]> {
    let rows = this.store.data.songs.filter((song) => !song.isHidden);
    if (filter?.albumId) rows = rows.filter((s) => s.albumId === filter.albumId);
    if (filter?.artistId) {
      const linkedIds = new Set(
        this.store.data.songArtists
          .filter((sa) => sa.artistId === filter.artistId)
          .map((sa) => sa.songId),
      );
      rows = rows.filter((s) => s.artistId === filter.artistId || linkedIds.has(s.id));
    }
    if (filter?.playlistId) {
      const ids = new Set(
        this.store.data.playlistSongs
          .filter((ps) => ps.playlistId === filter.playlistId)
          .map((ps) => ps.songId),
      );
      rows = rows.filter((s) => ids.has(s.id));
    }
    if (filter?.favoritesForUserId) {
      const favIds = new Set(
        this.store.data.favorites
          .filter((f) => f.userId === filter.favoritesForUserId)
          .map((f) => f.songId),
      );
      rows = rows.filter((s) => favIds.has(s.id));
    }
    return rows;
  }

  async deleteSong(id: number): Promise<boolean> {
    const song = await this.findSongById(id);
    if (!song) return false;
    if (!song.isHidden) {
      song.isHidden = true;
      song.updatedAt = new Date();
    }
    this.store.data.playlistSongs = this.store.data.playlistSongs.filter((entry) => entry.songId !== id);
    this.store.data.favorites = this.store.data.favorites.filter((entry) => entry.songId !== id);
    return true;
  }

  async findSongById(id: number): Promise<SongRecord | null> {
    return this.store.data.songs.find((s) => s.id === id) ?? null;
  }

  async findSongsByIds(ids: number[]): Promise<SongRecord[]> {
    const byId = new Map(this.store.data.songs.map((song) => [song.id, song]));
    return ids.flatMap((id) => {
      const song = byId.get(id);
      return song ? [song] : [];
    });
  }

  async findSongsByLibrary(libraryId: number): Promise<SongRecord[]> {
    return this.store.data.songs.filter((s) => s.libraryId === libraryId);
  }

  async listSongsForSeparation(statuses?: SeparationStatus[]): Promise<SongRecord[]> {
    const allowed = statuses && statuses.length > 0 ? new Set(statuses) : null;
    return this.store.data.songs
      .filter((s) => !s.isHidden && (!allowed || allowed.has(s.separationStatus ?? 'none')))
      .sort((a, b) => {
        const at = a.separationRequestedAt?.getTime() ?? 0;
        const bt = b.separationRequestedAt?.getTime() ?? 0;
        return at - bt || a.id - b.id;
      });
  }

  async listRecentSeparationSongs(limit = 50): Promise<SongRecord[]> {
    return this.store.data.songs
      .filter((s) => !s.isHidden && (s.separationStatus ?? 'none') !== 'none')
      .sort((a, b) => {
        const at = a.separationRequestedAt?.getTime() ?? a.updatedAt.getTime();
        const bt = b.separationRequestedAt?.getTime() ?? b.updatedAt.getTime();
        return bt - at || b.id - a.id;
      })
      .slice(0, limit);
  }

  async upsertSongFromScan(params: {
    libraryId: number;
    primaryArtistId: number;
    artistIds: number[];
    albumId: number | null;
    title: string;
    normalizedTitle: string;
    audioPath: string;
    isInstrumental?: boolean;
    variant?: MediaVariant;
    duration: number;
    fileSize: number;
    format: string;
    year?: number | null;
    trackNumber?: number | null;
    discNumber?: number | null;
    genre?: string | null;
    albumArtist?: string | null;
    releaseDate?: string | null;
    isrc?: string | null;
    metadataProvenance?: string | null;
    artworkPath?: string | null;
  }): Promise<SongRecord> {
    const resolvedVariant: MediaVariant = params.variant ?? (params.isInstrumental ? 'instrumental' : 'original');
    const existing = this.store.data.songs.find(
      (s) =>
        s.libraryId === params.libraryId &&
        (s.mainAudioPath === params.audioPath ||
          s.instrumentalAudioPath === params.audioPath ||
          s.vocalAudioPath === params.audioPath ||
          (s.normalizedTitle === params.normalizedTitle && s.artistId === params.primaryArtistId)),
    );

    const now = new Date();
    let song: SongRecord;
    if (!existing) {
      song = {
        id: this.store.data.counters.song++,
        libraryId: params.libraryId,
        artistId: params.primaryArtistId,
        albumId: params.albumId,
        title: params.title,
        normalizedTitle: params.normalizedTitle,
        mainAudioPath: resolvedVariant === 'original' ? params.audioPath : null,
        instrumentalAudioPath: resolvedVariant === 'instrumental' ? params.audioPath : null,
        vocalAudioPath: resolvedVariant === 'vocal' ? params.audioPath : null,
        duration: params.duration,
        trackNumber: params.trackNumber ?? null,
        discNumber: params.discNumber ?? null,
        genre: params.genre ?? null,
        year: params.year ?? null,
        albumArtist: params.albumArtist ?? null,
        releaseDate: params.releaseDate ?? null,
        isrc: params.isrc ?? null,
        metadataProvenance: params.metadataProvenance ?? null,
        variant: resolvedVariant,
        fileSize: params.fileSize,
        format: params.format,
        artworkPath: params.artworkPath ?? null,
        lyricOffsetMs: 0,
        lrcOffsetMs: 0,
        elrcOffsetMs: 0,
        activeAssetVersion: 1,
        separationStatus: 'none',
        separationJobId: null,
        separationError: null,
        separationAttempts: 0,
        separationRequestedAt: null,
        separationCompletedAt: null,
        isHidden: false,
        createdAt: now,
        updatedAt: now,
      };
      this.store.data.songs.push(song);
    } else {
      song = existing;
      if (resolvedVariant === 'instrumental') {
        song.instrumentalAudioPath = params.audioPath;
      } else if (resolvedVariant === 'vocal') {
        song.vocalAudioPath = params.audioPath;
      } else {
        song.mainAudioPath = params.audioPath;
        song.variant = 'original';
      }
      if (!song.duration && params.duration) song.duration = params.duration;
      if (!song.trackNumber && params.trackNumber) song.trackNumber = params.trackNumber;
      if (!song.discNumber && params.discNumber) song.discNumber = params.discNumber;
      if (!song.genre && params.genre) song.genre = params.genre;
      if (!song.year && params.year) song.year = params.year;
      if (!song.albumArtist && params.albumArtist) song.albumArtist = params.albumArtist;
      if (!song.releaseDate && params.releaseDate) song.releaseDate = params.releaseDate;
      if (!song.isrc && params.isrc) song.isrc = params.isrc;
      if (!song.metadataProvenance && params.metadataProvenance) {
        song.metadataProvenance = params.metadataProvenance;
      }
      if (!song.artworkPath && params.artworkPath) song.artworkPath = params.artworkPath;
      if (!song.albumId && params.albumId) song.albumId = params.albumId;
      song.updatedAt = now;
    }

    this.store.data.songArtists = this.store.data.songArtists.filter((sa) => sa.songId !== song.id);
    params.artistIds.forEach((aId, idx) => {
      this.store.data.songArtists.push({ songId: song.id, artistId: aId, position: idx });
    });

    return song;
  }

  async updateSongPathsAndVersion(songId: number, patch: Partial<SongRecord>): Promise<SongRecord | null> {
    const song = await this.findSongById(songId);
    if (!song) return null;
    Object.assign(song, patch, { updatedAt: new Date() });
    return song;
  }

  async updateSongMetadata(
    songId: number,
    patch: {
      title?: string;
      normalizedTitle?: string;
      artistId?: number;
      artistIds?: number[];
      albumId?: number | null;
      trackNumber?: number | null;
      discNumber?: number | null;
      year?: number | null;
      genre?: string | null;
      albumArtist?: string | null;
      releaseDate?: string | null;
      isrc?: string | null;
    },
  ): Promise<SongRecord | null> {
    const song = await this.findSongById(songId);
    if (!song) return null;
    if (patch.title !== undefined) song.title = patch.title;
    if (patch.normalizedTitle !== undefined) song.normalizedTitle = patch.normalizedTitle;
    if (patch.artistId !== undefined) song.artistId = patch.artistId;
    if (patch.albumId !== undefined) song.albumId = patch.albumId;
    if (patch.trackNumber !== undefined) song.trackNumber = patch.trackNumber;
    if (patch.discNumber !== undefined) song.discNumber = patch.discNumber;
    if (patch.year !== undefined) song.year = patch.year;
    if (patch.genre !== undefined) song.genre = patch.genre;
    if (patch.albumArtist !== undefined) song.albumArtist = patch.albumArtist;
    if (patch.releaseDate !== undefined) song.releaseDate = patch.releaseDate;
    if (patch.isrc !== undefined) song.isrc = patch.isrc;
    if (patch.artistIds?.length) {
      this.store.data.songArtists = this.store.data.songArtists.filter((sa) => sa.songId !== songId);
      patch.artistIds.forEach((aId, idx) => {
        this.store.data.songArtists.push({ songId, artistId: aId, position: idx });
      });
    }
    song.updatedAt = new Date();
    return song;
  }

  async setSongHidden(songId: number, isHidden: boolean): Promise<SongRecord | null> {
    const song = await this.findSongById(songId);
    if (!song) return null;
    song.isHidden = isHidden;
    song.updatedAt = new Date();
    return song;
  }

  async listHiddenSongs(): Promise<SongRecord[]> {
    return this.store.data.songs
      .filter((song) => song.isHidden)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || b.id - a.id);
  }

  async getSongArtists(songId: number): Promise<ArtistRecord[]> {
    const links = this.store.data.songArtists
      .filter((sa) => sa.songId === songId)
      .sort((a, b) => a.position - b.position);
    return links
      .map((l) => this.store.data.artists.find((a) => a.id === l.artistId))
      .filter((a): a is ArtistRecord => Boolean(a));
  }

  async getAlbumById(albumId: number): Promise<AlbumRecord | null> {
    return this.store.data.albums.find((a) => a.id === albumId) ?? null;
  }

  async getLyricsBySongId(songId: number): Promise<LyricRecord | null> {
    return this.store.data.lyrics.find((l) => l.songId === songId) ?? null;
  }

  async upsertLyricsPaths(params: {
    songId: number;
    lrcPath?: string | null;
    elrcPath?: string | null;
    source?: string | null;
  }): Promise<LyricRecord> {
    const existing = await this.getLyricsBySongId(params.songId);
    if (!existing) {
      const created: LyricRecord = {
        id: this.store.data.counters.lyric++,
        songId: params.songId,
        lrcPath: params.lrcPath ?? '',
        elrcPath: params.elrcPath ?? null,
        source: params.source ?? null,
        updatedAt: new Date(),
      };
      this.store.data.lyrics.push(created);
      return created;
    }
    if (params.lrcPath !== undefined) existing.lrcPath = params.lrcPath ?? '';
    if (params.elrcPath !== undefined) existing.elrcPath = params.elrcPath;
    if (params.source !== undefined) existing.source = params.source;
    existing.updatedAt = new Date();
    return existing;
  }

  async listLyricAssets(songId: number): Promise<LyricAssetRecord[]> {
    return this.store.data.lyricAssets
      .filter((asset) => asset.songId === songId)
      .sort((a, b) => a.format.localeCompare(b.format) || a.language.localeCompare(b.language) || a.revision - b.revision);
  }

  async reconcileLocalLyricAsset(params: {
    songId: number; format: 'lrc' | 'elrc' | 'txt'; language?: string;
    filePath: string; checksum: string; source?: string | null;
  }): Promise<LyricAssetRecord> {
    const language = params.language?.trim() || 'und';
    const active = this.store.data.lyricAssets.find((asset) =>
      asset.songId === params.songId && asset.format === params.format &&
      asset.language === language && asset.isActive);
    const source = params.source ?? 'local';
    if (active && active.checksum === params.checksum) {
      active.filePath = params.filePath;
      active.source = source;
      active.updatedAt = new Date();
      return active;
    }
    if (active) {
      active.isActive = false;
      active.updatedAt = new Date();
    }
    const revision = this.store.data.lyricAssets
      .filter((asset) => asset.songId === params.songId && asset.format === params.format && asset.language === language)
      .reduce((max, asset) => Math.max(max, asset.revision), 0) + 1;
    const now = new Date();
    const created: LyricAssetRecord = {
      id: this.store.data.counters.lyricAsset++, songId: params.songId,
      format: params.format, language, filePath: params.filePath,
      source, sourceUrl: null, checksum: params.checksum, revision,
      isActive: true, createdAt: now, updatedAt: now,
    };
    this.store.data.lyricAssets.push(created);
    return created;
  }

  async deactivateMissingLocalLyricAssets(songId: number, presentPaths: string[]): Promise<number> {
    const present = new Set(presentPaths);
    let changed = 0;
    for (const asset of this.store.data.lyricAssets) {
      if (asset.songId === songId && asset.source === 'local' && asset.isActive && !present.has(asset.filePath)) {
        asset.isActive = false;
        asset.updatedAt = new Date();
        changed++;
      }
    }
    return changed;
  }

  async deactivateLyricAssetsByFormat(
    songId: number,
    format: 'lrc' | 'elrc' | 'txt',
  ): Promise<number> {
    let changed = 0;
    for (const asset of this.store.data.lyricAssets) {
      if (asset.songId === songId && asset.format === format && asset.isActive) {
        asset.isActive = false;
        asset.updatedAt = new Date();
        changed++;
      }
    }
    return changed;
  }

  async deactivateAllLyricAssets(songId: number): Promise<number> {
    let changed = 0;
    for (const asset of this.store.data.lyricAssets) {
      if (asset.songId === songId && asset.isActive) {
        asset.isActive = false;
        asset.updatedAt = new Date();
        changed++;
      }
    }
    return changed;
  }

  async listPlaylistsForUser(userId: number): Promise<Array<PlaylistRecord & { songCount: number; shared: boolean }>> {
    const sharedIds = new Set(
      this.store.data.playlistShares.filter((ps) => ps.userId === userId).map((ps) => ps.playlistId),
    );
    return this.store.data.playlists
      .filter((p) => p.userId === userId || p.isPublic === true || sharedIds.has(p.id))
      .map((p) => ({
        ...p,
        songCount: this.store.data.playlistSongs.filter((ps) => ps.playlistId === p.id).length,
        shared: p.userId !== userId,
      }));
  }

  async findPlaylistById(id: number): Promise<PlaylistRecord | null> {
    return this.store.data.playlists.find((playlist) => playlist.id === id) ?? null;
  }

  async findImportedPlaylist(userId: number, sourceType: string, sourceId: string): Promise<PlaylistRecord | null> {
    return this.store.data.playlists.find((playlist) =>
      playlist.userId === userId &&
      playlist.sourceType === sourceType &&
      playlist.sourceId === sourceId
    ) ?? null;
  }

  async getPlaylistWithSongs(playlistId: number, userId: number) {
    const pl = this.store.data.playlists.find((p) => p.id === playlistId);
    if (!pl) return null;
    const isShared = this.store.data.playlistShares.some(
      (ps) => ps.playlistId === playlistId && ps.userId === userId,
    );
    if (pl.userId !== userId && !isShared && pl.isPublic !== true) return null;
    const songOccurrences = this.store.data.playlistSongs
      .filter((ps) => ps.playlistId === playlistId)
      .sort((a, b) => a.position - b.position)
      .map((ps) => ({ id: ps.id ?? ps.position, songId: ps.songId, position: ps.position }));
    const songIds = songOccurrences.map((occurrence) => occurrence.songId);
    const playlistShares = this.store.data.playlistShares.filter((ps) => ps.playlistId === playlistId);
    const sharedUserIds = playlistShares.map((ps) => ps.userId);
    const sharedUsers = playlistShares.map((ps) => ({
      userId: ps.userId,
      permission: ps.permission === 'edit' ? 'edit' as const : 'view' as const,
    }));
    return { playlist: pl, songIds, songOccurrences, sharedUserIds, sharedUsers };
  }

  async createPlaylist(
    userId: number,
    name: string,
    description?: string | null,
    isPublic = false,
    source?: { sourceType: string; sourceId: string },
  ): Promise<PlaylistRecord> {
    const now = new Date();
    const pl: PlaylistRecord = {
      id: this.store.data.counters.playlist++,
      userId,
      name,
      description: description ?? null,
      sourceType: source?.sourceType ?? null,
      sourceId: source?.sourceId ?? null,
      isPublic,
      createdAt: now,
      updatedAt: now,
    };
    this.store.data.playlists.push(pl);
    return pl;
  }

  async copyPlaylist(
    sourcePlaylistId: number,
    userId: number,
    newName?: string,
  ): Promise<PlaylistRecord | null> {
    const source = await this.getPlaylistWithSongs(sourcePlaylistId, userId);
    if (!source) return null;
    const now = new Date();
    const copyName = newName?.trim() || `${source.playlist.name} (copy)`;
    const created: PlaylistRecord = {
      id: this.store.data.counters.playlist++,
      userId,
      name: copyName,
      description: source.playlist.description,
      coverPath: source.playlist.coverPath ?? null,
      sourceType: null,
      sourceId: null,
      isPublic: false,
      createdAt: now,
      updatedAt: now,
    };
    this.store.data.playlists.push(created);

    let nextOccurrenceId =
      this.store.data.playlistSongs.reduce((max, row) => Math.max(max, row.id ?? 0), 0) + 1;
    const hiddenSongIds = new Set(
      this.store.data.songs.filter((s) => s.isHidden).map((s) => s.id),
    );
    const orderedIds = source.songOccurrences?.length
      ? source.songOccurrences.map((occ) => occ.songId)
      : source.songIds;
    let position = 0;
    for (const songId of orderedIds) {
      if (hiddenSongIds.has(songId)) continue;
      this.store.data.playlistSongs.push({
        id: nextOccurrenceId++,
        playlistId: created.id,
        songId,
        position: position++,
      });
    }
    return created;
  }

  async updatePlaylist(playlistId: number, userId: number, patch: { name?: string; description?: string | null; coverPath?: string | null; isPublic?: boolean }) {
    const pl = this.store.data.playlists.find((p) => p.id === playlistId && p.userId === userId);
    if (!pl) return null;
    if (patch.name !== undefined) pl.name = patch.name;
    if (patch.description !== undefined) pl.description = patch.description;
    if (Object.prototype.hasOwnProperty.call(patch, 'coverPath')) pl.coverPath = patch.coverPath ?? null;
    if (patch.isPublic !== undefined) pl.isPublic = patch.isPublic;
    pl.updatedAt = new Date();
    return pl;
  }

  async deletePlaylist(playlistId: number, userId: number): Promise<boolean> {
    const idx = this.store.data.playlists.findIndex((p) => p.id === playlistId && p.userId === userId);
    if (idx < 0) return false;
    this.store.data.playlists.splice(idx, 1);
    this.store.data.playlistSongs = this.store.data.playlistSongs.filter((ps) => ps.playlistId !== playlistId);
    this.store.data.playlistShares = this.store.data.playlistShares.filter((ps) => ps.playlistId !== playlistId);
    return true;
  }

  async addSongsToPlaylist(playlistId: number, userId: number, songIds: number[]): Promise<void> {
    const pl = this.store.data.playlists.find((p) => p.id === playlistId);
    const canEdit = Boolean(pl && (
      pl.userId === userId ||
      this.store.data.playlistShares.some((share) =>
        share.playlistId === playlistId && share.userId === userId && share.permission === 'edit'
      )
    ));
    if (!pl || !canEdit) throw new Error('Playlist not found or access denied');
    let nextPos = this.store.data.playlistSongs.filter((ps) => ps.playlistId === playlistId).length;
    let nextOccurrenceId = this.store.data.playlistSongs.reduce((max, row) => Math.max(max, row.id ?? 0), 0) + 1;
    for (const songId of songIds) {
      if (!this.store.data.playlistSongs.some((ps) => ps.playlistId === playlistId && ps.songId === songId)) {
        this.store.data.playlistSongs.push({ id: nextOccurrenceId++, playlistId, songId, position: nextPos++ });
      }
    }
  }

  async addImportedSongsToPlaylist(
    playlistId: number,
    userId: number,
    items: Array<{ songId: number; sourcePosition: number }>,
  ): Promise<void> {
    const playlist = this.store.data.playlists.find((entry) => entry.id === playlistId && entry.userId === userId);
    if (!playlist) throw new Error('Playlist not found or access denied');
    let nextOccurrenceId = this.store.data.playlistSongs.reduce((max, row) => Math.max(max, row.id ?? 0), 0) + 1;
    for (const item of items) {
      const existing = this.store.data.playlistSongs.find((entry) =>
        entry.playlistId === playlistId && entry.sourcePosition === item.sourcePosition
      );
      if (existing) {
        existing.songId = item.songId;
        existing.position = item.sourcePosition;
      } else {
        this.store.data.playlistSongs.push({
          id: nextOccurrenceId++,
          playlistId,
          songId: item.songId,
          position: item.sourcePosition,
          sourcePosition: item.sourcePosition,
        });
      }
    }
    playlist.updatedAt = new Date();
  }

  async removeSongFromPlaylist(playlistId: number, userId: number, songId: number): Promise<void> {
    const pl = this.store.data.playlists.find((p) => p.id === playlistId);
    const canEdit = Boolean(pl && (
      pl.userId === userId ||
      this.store.data.playlistShares.some((share) =>
        share.playlistId === playlistId && share.userId === userId && share.permission === 'edit'
      )
    ));
    if (!pl || !canEdit) throw new Error('Playlist not found or access denied');
    this.store.data.playlistSongs = this.store.data.playlistSongs.filter(
      (ps) => !(ps.playlistId === playlistId && ps.songId === songId),
    );
  }

  async removePlaylistOccurrence(playlistId: number, userId: number, occurrenceId: number): Promise<void> {
    const pl = this.store.data.playlists.find((p) => p.id === playlistId);
    const canEdit = Boolean(pl && (
      pl.userId === userId ||
      this.store.data.playlistShares.some((share) =>
        share.playlistId === playlistId && share.userId === userId && share.permission === 'edit'
      )
    ));
    if (!pl || !canEdit) throw new Error('Playlist not found or access denied');
    this.store.data.playlistSongs = this.store.data.playlistSongs.filter((ps) =>
      !(ps.playlistId === playlistId && (ps.id ?? ps.position) === occurrenceId),
    );
  }

  async reorderPlaylistOccurrences(
    playlistId: number,
    userId: number,
    orders: Array<{ playlistSongId: number; position: number }>,
  ): Promise<void> {
    const playlist = this.store.data.playlists.find((entry) => entry.id === playlistId);
    const canEdit = Boolean(playlist && (
      playlist.userId === userId ||
      this.store.data.playlistShares.some((share) =>
        share.playlistId === playlistId && share.userId === userId && share.permission === 'edit'
      )
    ));
    if (!playlist || !canEdit) throw new Error('Playlist not found or access denied');
    const rows = this.store.data.playlistSongs.filter((entry) => entry.playlistId === playlistId);
    const byOccurrence = new Map(rows.map((entry) => [entry.id ?? entry.position, entry]));
    for (const order of orders) {
      if (!byOccurrence.has(order.playlistSongId)) throw new Error(`Playlist occurrence ${order.playlistSongId} not found`);
    }
    for (const order of orders) {
      const row = byOccurrence.get(order.playlistSongId)!;
      row.position = order.position;
    }
    playlist.updatedAt = new Date();
  }

  async sharePlaylist(
    playlistId: number,
    userId: number,
    targetUsers: Array<{ userId: number; permission: 'view' | 'edit' }>,
  ): Promise<void> {
    const pl = this.store.data.playlists.find((p) => p.id === playlistId && p.userId === userId);
    if (!pl) throw new Error('Playlist not found or access denied');
    this.store.data.playlistShares = this.store.data.playlistShares.filter((ps) => ps.playlistId !== playlistId);
    for (const target of targetUsers) {
      if (target.userId !== userId) {
        this.store.data.playlistShares.push({
          playlistId,
          userId: target.userId,
          permission: target.permission,
        });
      }
    }
  }

  async addFavorite(userId: number, songId: number): Promise<void> {
    if (!this.store.data.favorites.some((f) => f.userId === userId && f.songId === songId)) {
      this.store.data.favorites.push({ userId, songId });
    }
  }

  async removeFavorite(userId: number, songId: number): Promise<void> {
    this.store.data.favorites = this.store.data.favorites.filter(
      (f) => !(f.userId === userId && f.songId === songId),
    );
  }

  async clearFavorites(userId: number): Promise<number> {
    const before = this.store.data.favorites.length;
    this.store.data.favorites = this.store.data.favorites.filter((f) => f.userId !== userId);
    return before - this.store.data.favorites.length;
  }

  async listFavoriteSongIds(userId: number): Promise<number[]> {
    return this.store.data.favorites.filter((f) => f.userId === userId).map((f) => f.songId);
  }

  async listExternalFavorites(userId: number) {
    return this.store.data.externalFavorites
      .filter((entry) => entry.userId === userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id)
      .map((entry) => structuredClone(entry));
  }

  async upsertExternalFavorite(params: Omit<import('@yimsta/db').ExternalFavoriteRecord, 'id' | 'createdAt' | 'updatedAt'>) {
    const now = new Date();
    const existing = this.store.data.externalFavorites.find((entry) =>
      entry.userId === params.userId && entry.provider === params.provider && entry.externalId === params.externalId
    );
    if (existing) {
      Object.assign(existing, params, { updatedAt: now });
      return structuredClone(existing);
    }
    const created = {
      ...structuredClone(params),
      id: this.store.data.counters.externalFavorite++,
      createdAt: now,
      updatedAt: now,
    };
    this.store.data.externalFavorites.push(created);
    return structuredClone(created);
  }

  async removeExternalFavorite(userId: number, provider: string, externalId: string): Promise<boolean> {
    const before = this.store.data.externalFavorites.length;
    this.store.data.externalFavorites = this.store.data.externalFavorites.filter((entry) =>
      !(entry.userId === userId && entry.provider === provider && entry.externalId === externalId)
    );
    return before !== this.store.data.externalFavorites.length;
  }

  async listLibraryEntries(userId: number) {
    return this.store.data.libraryEntries
      .filter((entry) => entry.userId === userId)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || b.id - a.id)
      .map((entry) => structuredClone(entry));
  }

  async findLibraryEntryById(id: number, userId: number) {
    const found = this.store.data.libraryEntries.find((entry) => entry.id === id && entry.userId === userId);
    return found ? structuredClone(found) : null;
  }

  async findLibraryEntryByExternalKey(
    userId: number,
    entryType: 'song' | 'album' | 'artist' | 'playlist',
    provider: string,
    externalId: string,
  ) {
    const found = this.store.data.libraryEntries.find(
      (entry) =>
        entry.userId === userId &&
        entry.entryType === entryType &&
        entry.provider === provider &&
        entry.externalId === externalId,
    );
    return found ? structuredClone(found) : null;
  }

  async upsertLibraryEntry(params: {
    userId: number;
    entryType: 'song' | 'album' | 'artist' | 'playlist';
    provider: string;
    externalId: string;
    songId?: number | null;
    manualOverrideSongId?: number | null;
    downloadJobId?: string | null;
    title: string;
    artist?: string;
    album?: string | null;
    artworkUrl?: string | null;
    duration?: number;
    isrc?: string | null;
    versionTag?: string | null;
    releaseYear?: number | null;
    matchConfidence?: number | null;
    metadataJson?: Record<string, unknown> | null;
  }) {
    const now = new Date();
    const existing = this.store.data.libraryEntries.find(
      (entry) =>
        entry.userId === params.userId &&
        entry.entryType === params.entryType &&
        entry.provider === params.provider &&
        entry.externalId === params.externalId,
    );
    if (existing) {
      if (params.songId !== undefined) existing.songId = params.songId;
      if (params.manualOverrideSongId !== undefined) existing.manualOverrideSongId = params.manualOverrideSongId;
      if (params.downloadJobId !== undefined) existing.downloadJobId = params.downloadJobId;
      if (params.title) existing.title = params.title;
      if (params.artist !== undefined) existing.artist = params.artist;
      if (params.album !== undefined) existing.album = params.album;
      if (params.artworkUrl !== undefined) existing.artworkUrl = params.artworkUrl;
      if (params.duration !== undefined) existing.duration = params.duration;
      if (params.isrc !== undefined) existing.isrc = params.isrc;
      if (params.versionTag !== undefined) existing.versionTag = params.versionTag;
      if (params.releaseYear !== undefined) existing.releaseYear = params.releaseYear;
      if (params.matchConfidence !== undefined) existing.matchConfidence = params.matchConfidence;
      if (params.metadataJson !== undefined) existing.metadataJson = params.metadataJson;
      existing.updatedAt = now;
      return structuredClone(existing);
    }
    const created = {
      id: this.store.data.counters.libraryEntry++,
      userId: params.userId,
      entryType: params.entryType,
      provider: params.provider,
      externalId: params.externalId,
      songId: params.songId ?? null,
      manualOverrideSongId: params.manualOverrideSongId ?? null,
      downloadJobId: params.downloadJobId ?? null,
      title: params.title,
      artist: params.artist ?? '',
      album: params.album ?? null,
      artworkUrl: params.artworkUrl ?? null,
      duration: params.duration ?? 0,
      isrc: params.isrc ?? null,
      versionTag: params.versionTag ?? null,
      releaseYear: params.releaseYear ?? null,
      matchConfidence: params.matchConfidence ?? null,
      metadataJson: params.metadataJson ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.store.data.libraryEntries.push(created);
    return structuredClone(created);
  }

  async deleteLibraryEntry(userId: number, id: number): Promise<boolean> {
    const idx = this.store.data.libraryEntries.findIndex((entry) => entry.id === id && entry.userId === userId);
    if (idx < 0) return false;
    this.store.data.libraryEntries.splice(idx, 1);
    return true;
  }

  async setLibraryEntryMatchOverride(
    userId: number,
    entryId: number,
    songId: number | null,
    matchConfidence?: number | null,
  ) {
    const entry = this.store.data.libraryEntries.find((item) => item.id === entryId && item.userId === userId);
    if (!entry) return null;
    entry.manualOverrideSongId = songId;
    if (songId !== null) {
      entry.songId = songId;
      entry.matchConfidence = matchConfidence ?? 100;
    } else if (matchConfidence !== undefined) {
      entry.matchConfidence = matchConfidence;
    }
    entry.updatedAt = new Date();
    return structuredClone(entry);
  }

  async listBlockedArtists(userId: number): Promise<BlockedArtistRecord[]> {
    return this.store.data.blockedArtists
      .filter((entry) => entry.userId === userId)
      .sort((a, b) => a.artistName.localeCompare(b.artistName) || a.id - b.id)
      .map((entry) => structuredClone(entry));
  }

  async addBlockedArtist(params: {
    userId: number;
    artistName: string;
    normalizedName: string;
  }): Promise<BlockedArtistRecord[]> {
    const exists = this.store.data.blockedArtists.some(
      (entry) => entry.userId === params.userId && entry.normalizedName === params.normalizedName,
    );
    if (!exists) {
      this.store.data.blockedArtists.push({
        id: this.store.data.counters.blockedArtist++,
        userId: params.userId,
        artistName: params.artistName,
        normalizedName: params.normalizedName,
        blockedAt: new Date(),
      });
    }
    return this.listBlockedArtists(params.userId);
  }

  async removeBlockedArtist(userId: number, normalizedName: string): Promise<BlockedArtistRecord[]> {
    this.store.data.blockedArtists = this.store.data.blockedArtists.filter(
      (entry) => !(entry.userId === userId && entry.normalizedName === normalizedName),
    );
    return this.listBlockedArtists(userId);
  }

  async recordListenEvent(params: {
    id: string;
    userId: number;
    songId: number | null;
    title: string;
    artist: string;
    album: string | null;
    genre: string | null;
    durationSeconds: number;
    playedAt: Date;
  }): Promise<{ entry: ListenEventRecord; duplicate: boolean; totalRecorded: number }> {
    const existing = this.store.data.listenEvents.find(
      (item) => item.userId === params.userId && item.id === params.id,
    );
    if (existing) {
      const totalRecorded = this.store.data.listenEvents.filter((item) => item.userId === params.userId).length;
      return {
        entry: structuredClone(existing),
        duplicate: true,
        totalRecorded,
      };
    }

    const created: ListenEventRecord = {
      id: params.id,
      userId: params.userId,
      songId: params.songId,
      title: params.title,
      artist: params.artist,
      album: params.album,
      genre: params.genre,
      durationSeconds: params.durationSeconds,
      playedAt: new Date(params.playedAt.getTime()),
      createdAt: new Date(),
    };
    this.store.data.listenEvents.push(created);
    const totalRecorded = this.store.data.listenEvents.filter((item) => item.userId === params.userId).length;
    return {
      entry: structuredClone(created),
      duplicate: false,
      totalRecorded,
    };
  }

  async listListenEvents(
    userId: number,
    opts?: { since?: Date; until?: Date; limit?: number },
  ): Promise<ListenEventRecord[]> {
    const sinceMs = opts?.since ? opts.since.getTime() : null;
    const untilMs = opts?.until ? opts.until.getTime() : null;
    const events = this.store.data.listenEvents
      .filter((item) => {
        if (item.userId !== userId) return false;
        const t = item.playedAt.getTime();
        if (sinceMs !== null && t < sinceMs) return false;
        if (untilMs !== null && t >= untilMs) return false;
        return true;
      })
      .sort((a, b) => a.playedAt.getTime() - b.playedAt.getTime() || a.createdAt.getTime() - b.createdAt.getTime());
    const recent = opts?.limit === undefined
      ? events
      : events.slice(-Math.max(1, Math.min(Math.floor(opts.limit), 100))).reverse();
    return recent.map((item) => structuredClone(item));
  }

  async clearListenEvents(userId: number): Promise<number> {
    const before = this.store.data.listenEvents.length;
    this.store.data.listenEvents = this.store.data.listenEvents.filter((item) => item.userId !== userId);
    return before - this.store.data.listenEvents.length;
  }
}

export class InMemoryPipelineRepository implements PipelineRepositoryPort {
  private readonly replacementSongLocks = new Map<
    number,
    { controller: AbortController; release: () => void; tail: Promise<void> }
  >();
  private readonly replacementSongLockTails = new Map<number, Promise<void>>();

  constructor(private readonly store: InMemoryYimstaStore) {}

  async createDownloadJobWithTracksAndOutbox(params: {
    job: DownloadJobRecord;
    tracks: DownloadTrackJobRecord[];
    outboxEvents: OutboxEventEnvelope[];
    admissionLimits?: import('./pipeline-service.js').DownloadAdmissionLimits;
  }): Promise<void> {
    const limits = params.admissionLimits ?? DEFAULT_DOWNLOAD_ADMISSION_LIMITS;
    if (params.tracks.length > limits.maxTracksPerJob) {
      throw new PipelineValidationError(
        400,
        'DOWNLOAD_TRACK_LIMIT_EXCEEDED',
        `A download request may contain at most ${limits.maxTracksPerJob} tracks`,
      );
    }
    const persist = async () => this.store.withTransaction(async () => {
      if (params.job.admissionKey) {
        const admissionKey = params.job.admissionKey;
        const userId = params.job.userId;
        const activeJobs = this.store.data.downloadJobs.filter(
          (job) => job.admissionKey === admissionKey &&
            ['queued', 'downloading', 'processing', 'cancelling'].includes(job.status),
        ).length;
        if (activeJobs >= limits.maxActiveJobsPerUser) {
          throw new DownloadAdmissionLimitError(
            'DOWNLOAD_ACTIVE_JOB_LIMIT',
            `You may have at most ${limits.maxActiveJobsPerUser} active download jobs`,
          );
        }
        const activeJobIds = new Set(
          this.store.data.downloadJobs
            .filter((job) => job.admissionKey === admissionKey &&
              ['queued', 'downloading', 'processing', 'cancelling'].includes(job.status))
            .map((job) => job.id),
        );
        const activeTracks = this.store.data.downloadTrackJobs.filter(
          (track) => activeJobIds.has(track.downloadJobId) &&
            ['queued', 'downloading', 'processing', 'cancelling'].includes(track.status),
        ).length;
        if (activeTracks + params.tracks.length > limits.maxActiveTracksPerUser) {
          throw new DownloadAdmissionLimitError(
            'DOWNLOAD_ACTIVE_TRACK_LIMIT',
            `You may have at most ${limits.maxActiveTracksPerUser} queued or processing tracks`,
          );
        }
        const now = Date.now();
        this.store.data.downloadJobAdmissions = this.store.data.downloadJobAdmissions.filter(
          (entry) => now - entry.admittedAt.getTime() < 60_000,
        );
        const recent = this.store.data.downloadJobAdmissions.filter((entry) => entry.admissionKey === admissionKey).length;
        if (recent >= limits.jobCreationsPerMinute) {
          throw new DownloadAdmissionLimitError(
            'DOWNLOAD_JOB_RATE_LIMIT',
            `You may create at most ${limits.jobCreationsPerMinute} download jobs per minute`,
          );
        }
        this.store.data.downloadJobAdmissions.push({ admissionKey, userId, admittedAt: new Date(now) });
      }
      this.store.data.downloadJobs.push(structuredClone(params.job));
      for (const t of params.tracks) {
        this.store.data.downloadTrackJobs.push(structuredClone(t));
      }
      for (const ev of params.outboxEvents) {
        await this.store.appendOutboxEvent(ev);
      }
    });
    if (!params.job.admissionKey) {
      await persist();
    } else {
      await this.store.withLock(`download-admission:${params.job.admissionKey}`, persist);
    }
  }

  async listDownloadJobs(): Promise<Array<{ job: DownloadJobRecord; tracks: DownloadTrackJobRecord[] }>> {
    return [...this.store.data.downloadJobs]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((job) => ({
        job,
        tracks: this.store.data.downloadTrackJobs.filter((t) => t.downloadJobId === job.id),
      }));
  }

  async listDownloadJobsForUser(userId: number): Promise<Array<{ job: DownloadJobRecord; tracks: DownloadTrackJobRecord[] }>> {
    return [...this.store.data.downloadJobs]
      .filter((job) => job.userId === userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((job) => ({
        job,
        tracks: this.store.data.downloadTrackJobs.filter((t) => t.downloadJobId === job.id),
      }));
  }

  async findDownloadJobForUser(jobId: string, userId: number) {
    const job = this.store.data.downloadJobs.find((j) => j.id === jobId && j.userId === userId);
    if (!job) return null;
    return {
      job,
      tracks: this.store.data.downloadTrackJobs.filter((t) => t.downloadJobId === jobId),
    };
  }

  async findDownloadJob(jobId: string) {
    const job = this.store.data.downloadJobs.find((j) => j.id === jobId);
    if (!job) return null;
    return {
      job,
      tracks: this.store.data.downloadTrackJobs.filter((t) => t.downloadJobId === jobId),
    };
  }

  async findDownloadTrackJob(trackJobId: string) {
    const track = this.store.data.downloadTrackJobs.find((t) => t.id === trackJobId);
    if (!track) return null;
    const job = this.store.data.downloadJobs.find((j) => j.id === track.downloadJobId);
    if (!job) return null;
    return { job, track };
  }

  async updateDownloadTrackMetadata(trackJobId: string, patch: Record<string, unknown>) {
    const track = this.store.data.downloadTrackJobs.find((t) => t.id === trackJobId);
    if (!track) return null;
    track.metadata = { ...(track.metadata ?? {}), ...structuredClone(patch) };
    track.updatedAt = new Date();
    return structuredClone(track);
  }

  async retryDownloadTracks(params: {
    jobId?: string;
    trackId?: string;
    userId?: number;
    includeCancelled?: boolean;
    admissionLimits?: DownloadAdmissionLimits;
  }): Promise<{ job: DownloadJobRecord; retriedTracks: DownloadTrackJobRecord[] } | null> {
    const limits = params.admissionLimits ?? DEFAULT_DOWNLOAD_ADMISSION_LIMITS;
    let targetJobId = params.jobId;
    if (!targetJobId && params.trackId) {
      const tr = this.store.data.downloadTrackJobs.find((t) => t.id === params.trackId);
      if (!tr) return null;
      targetJobId = tr.downloadJobId;
    }
    if (!targetJobId) return null;

    const jobPeek = this.store.data.downloadJobs.find(
      (j) => j.id === targetJobId && (params.userId === undefined || j.userId === params.userId),
    );
    if (!jobPeek) return null;

    const exec = async () =>
      this.store.withTransaction(async () => {
        const job = this.store.data.downloadJobs.find(
          (j) => j.id === targetJobId && (params.userId === undefined || j.userId === params.userId),
        );
        if (!job) return null;
        if (job.status === 'cancelling') {
          throw new PipelineValidationError(
            409,
            'JOB_CANCELLING',
            'Wait for active cancellation to finish before retrying',
          );
        }

        const retryableStatuses = new Set<DownloadTrackJobRecord['status']>(
          params.includeCancelled ? ['failed', 'cancelled'] : ['failed'],
        );
        const candidates = this.store.data.downloadTrackJobs.filter(
          (t) =>
            t.downloadJobId === job.id &&
            (!params.trackId || t.id === params.trackId) &&
            retryableStatuses.has(t.status),
        );

        if (candidates.length === 0) {
          return { job: structuredClone(job), retriedTracks: [] };
        }

        if (job.admissionKey) {
          const activeJobIds = new Set(
            this.store.data.downloadJobs
              .filter(
                (j) =>
                  j.admissionKey === job.admissionKey &&
                  ['queued', 'downloading', 'processing', 'cancelling'].includes(j.status),
              )
              .map((j) => j.id),
          );
          if (!activeJobIds.has(job.id) && activeJobIds.size >= limits.maxActiveJobsPerUser) {
            throw new DownloadAdmissionLimitError(
              'DOWNLOAD_ACTIVE_JOB_LIMIT',
              `You may have at most ${limits.maxActiveJobsPerUser} active download jobs`,
            );
          }
          const activeTracks = this.store.data.downloadTrackJobs.filter(
            (track) =>
              activeJobIds.has(track.downloadJobId) &&
              ['queued', 'downloading', 'processing', 'cancelling'].includes(track.status),
          ).length;
          if (activeTracks + candidates.length > limits.maxActiveTracksPerUser) {
            throw new DownloadAdmissionLimitError(
              'DOWNLOAD_ACTIVE_TRACK_LIMIT',
              `You may have at most ${limits.maxActiveTracksPerUser} queued or processing tracks`,
            );
          }
        }

        const now = new Date();
        const retriedTracks: DownloadTrackJobRecord[] = [];
        for (const t of candidates) {
          t.status = 'queued';
          t.error = null;
          t.aggregateVersion += 1;
          t.updatedAt = now;
          retriedTracks.push(structuredClone(t));

          await this.store.appendOutboxEvent(
            createOutboxEnvelope({
              eventId: crypto.randomUUID(),
              eventType: 'download.track.queued',
              aggregateType: 'download_track',
              aggregateId: t.id,
              aggregateVersion: t.aggregateVersion,
              traceId: job.id,
              payload: {
                downloadJobId: job.id,
                trackJobId: t.id,
                sessionId: t.sessionId ?? null,
                queueItemId: t.queueItemId ?? null,
                status: 'queued',
              },
            }),
          );
        }

        const sibs = this.store.data.downloadTrackJobs.filter((t) => t.downloadJobId === job.id);
        job.completedTracks = sibs.filter((s) => s.status === 'ready').length;
        job.failedTracks = sibs.filter((s) => s.status === 'failed').length;
        if (sibs.some((s) => s.status === 'processing')) job.status = 'processing';
        else if (sibs.some((s) => s.status === 'downloading')) job.status = 'downloading';
        else job.status = 'queued';
        job.error = null;
        job.updatedAt = now;

        return { job: structuredClone(job), retriedTracks };
      });

    if (jobPeek.admissionKey) {
      return this.store.withLock(`download-admission:${jobPeek.admissionKey}`, exec);
    }
    return exec();
  }

  async listMissingDownloadTracks(
    userId?: number,
  ): Promise<Array<{ job: DownloadJobRecord; track: DownloadTrackJobRecord }>> {
    const jobById = new Map(this.store.data.downloadJobs.map((j) => [j.id, j]));
    const items: Array<{ job: DownloadJobRecord; track: DownloadTrackJobRecord }> = [];
    for (const track of this.store.data.downloadTrackJobs) {
      if (track.status !== 'failed' && track.status !== 'cancelled') continue;
      if (track.songId) continue;
      const job = jobById.get(track.downloadJobId);
      if (!job) continue;
      if (userId !== undefined && job.userId !== userId) continue;
      items.push({ job: structuredClone(job), track: structuredClone(track) });
    }
    return items.sort(
      (a, b) => b.track.updatedAt.getTime() - a.track.updatedAt.getTime(),
    );
  }

  async cancelDownloadTrackJob(trackJobId: string, userId?: number): Promise<boolean> {
    return this.store.withTransaction(async () => {
      const track = this.store.data.downloadTrackJobs.find((entry) => entry.id === trackJobId);
      if (!track) return false;
      const job = this.store.data.downloadJobs.find(
        (entry) => entry.id === track.downloadJobId && (userId === undefined || entry.userId === userId),
      );
      if (!job || ['ready', 'failed', 'cancelled'].includes(job.status)) return false;
      if (['ready', 'failed', 'cancelled'].includes(track.status)) return false;

      const now = new Date();
      if (track.status === 'queued') {
        track.status = 'cancelled';
      } else if (track.status === 'downloading' || track.status === 'processing') {
        track.status = 'cancelling';
      }
      track.updatedAt = now;

      const siblings = this.store.data.downloadTrackJobs.filter((entry) => entry.downloadJobId === job.id);
      job.completedTracks = siblings.filter((entry) => entry.status === 'ready').length;
      job.failedTracks = siblings.filter((entry) => entry.status === 'failed').length;
      if (siblings.some((entry) => entry.status === 'cancelling')) job.status = 'cancelling';
      else if (siblings.some((entry) => entry.status === 'processing')) job.status = 'processing';
      else if (siblings.some((entry) => entry.status === 'downloading')) job.status = 'downloading';
      else if (siblings.some((entry) => entry.status === 'queued')) job.status = 'queued';
      else if (siblings.every((entry) => entry.status === 'cancelled')) job.status = 'cancelled';
      else job.status = job.completedTracks > 0 ? 'ready' : 'failed';
      job.updatedAt = now;
      return true;
    });
  }

  async cancelDownloadJob(jobId: string): Promise<boolean> {
    return this.cancelDownloadJobInternal(jobId);
  }

  async cancelDownloadJobForUser(jobId: string, userId: number): Promise<boolean> {
    return this.cancelDownloadJobInternal(jobId, userId);
  }

  private async cancelDownloadJobInternal(jobId: string, userId?: number): Promise<boolean> {
    return this.store.withTransaction(async () => {
      const job = this.store.data.downloadJobs.find((j) => j.id === jobId && (userId === undefined || j.userId === userId));
      if (!job) return false;
      if (job.status === 'ready' || job.status === 'failed' || job.status === 'cancelled') {
        return false;
      }
      const now = new Date();
      let hasCancelling = false;
      for (const t of this.store.data.downloadTrackJobs) {
        if (t.downloadJobId !== jobId) continue;
        if (t.status === 'queued') {
          t.status = 'cancelled';
          t.updatedAt = now;
        } else if (t.status === 'downloading' || t.status === 'processing') {
          hasCancelling = true;
          t.status = 'cancelling';
          t.updatedAt = now;
        } else if (t.status === 'cancelling') {
          hasCancelling = true;
        }
      }
      job.status = hasCancelling || job.status === 'cancelling' ? 'cancelling' : 'cancelled';
      job.updatedAt = now;
      return true;
    });
  }

  async finalizeCancelledDownloadTrack(trackJobId: string): Promise<void> {
    await this.store.withTransaction(async () => {
      const track = this.store.data.downloadTrackJobs.find((t) => t.id === trackJobId);
      if (!track) return;
      const job = this.store.data.downloadJobs.find((j) => j.id === track.downloadJobId);
      if (!job) return;

      const now = new Date();
      if (
        track.status === 'queued' ||
        track.status === 'downloading' ||
        track.status === 'processing' ||
        track.status === 'cancelling'
      ) {
        track.status = 'cancelled';
        track.updatedAt = now;
      }

      if (job.status === 'ready' || job.status === 'failed' || job.status === 'cancelled') {
        return;
      }

      const sibs = this.store.data.downloadTrackJobs.filter((t) => t.downloadJobId === job.id);
      job.completedTracks = sibs.filter((s) => s.status === 'ready').length;
      job.failedTracks = sibs.filter((s) => s.status === 'failed').length;
      const hasCancelling = sibs.some((s) => s.status === 'cancelling');
      const hasCancelled = sibs.some((s) => s.status === 'cancelled');
      const hasProcessing = sibs.some((s) => s.status === 'processing');
      const hasDownloading = sibs.some((s) => s.status === 'downloading');
      const hasQueued = sibs.some((s) => s.status === 'queued');

      if (hasCancelling) {
        job.status = 'cancelling';
      } else if (job.status === 'cancelling') {
        job.status = !hasProcessing && !hasDownloading && !hasQueued ? 'cancelled' : 'cancelling';
      } else if (hasProcessing) {
        job.status = 'processing';
      } else if (hasDownloading) {
        job.status = 'downloading';
      } else if (hasQueued) {
        job.status = 'queued';
      } else if (hasCancelled && job.completedTracks === 0 && job.failedTracks === 0) {
        job.status = 'cancelled';
      } else {
        job.status = job.completedTracks > 0 ? 'ready' : 'failed';
      }
      job.updatedAt = now;
    });
  }

  async deleteDownloadJobArtifacts(jobId: string): Promise<void> {
    await this.store.withTransaction(async () => {
      const trackIds = new Set(
        this.store.data.downloadTrackJobs
          .filter((t) => t.downloadJobId === jobId)
          .map((t) => t.id),
      );
      this.store.data.outboxEvents = this.store.data.outboxEvents.filter(
        (ev) => ev.traceId !== jobId && !trackIds.has(ev.aggregateId),
      );
      this.store.data.downloadTrackJobs = this.store.data.downloadTrackJobs.filter(
        (t) => t.downloadJobId !== jobId,
      );
      this.store.data.downloadJobs = this.store.data.downloadJobs.filter((j) => j.id !== jobId);
    });
  }

  async clearTerminalDownloadHistory(): Promise<number> {
    return this.clearTerminalDownloadHistoryInternal();
  }

  async clearTerminalDownloadHistoryForUser(userId: number): Promise<number> {
    return this.clearTerminalDownloadHistoryInternal(userId);
  }

  private async clearTerminalDownloadHistoryInternal(userId?: number): Promise<number> {
    return this.store.withTransaction(async () => {
      const terminalStatuses = new Set(['ready', 'failed', 'cancelled']);
      const removedIds = new Set(
        this.store.data.downloadJobs
          .filter((job) => terminalStatuses.has(job.status) && (userId === undefined || job.userId === userId))
          .map((job) => job.id),
      );
      this.store.data.downloadJobs = this.store.data.downloadJobs.filter(
        (job) => !removedIds.has(job.id),
      );
      this.store.data.downloadTrackJobs = this.store.data.downloadTrackJobs.filter(
        (track) => !removedIds.has(track.downloadJobId),
      );
      return removedIds.size;
    });
  }

  async updateDownloadTrackStatusWithOutbox(params: {
    trackJobId: string;
    status: DownloadTrackJobRecord['status'];
    songId?: number | null;
    error?: string | null;
    outboxEvent: OutboxEventEnvelope;
  }): Promise<DownloadTrackJobRecord | null> {
    const allowedSources = getAllowedDownloadTrackSourceStatuses(params.status);
    if (allowedSources.length === 0) {
      return null;
    }

    return this.store.withTransaction(async () => {
      const track = this.store.data.downloadTrackJobs.find((t) => t.id === params.trackJobId);
      if (
        !track ||
        track.status === 'cancelling' ||
        track.status === 'cancelled' ||
        !allowedSources.includes(track.status)
      ) {
        return null;
      }

      const job = this.store.data.downloadJobs.find((j) => j.id === track.downloadJobId);
      if (job && (job.status === 'cancelled' || job.status === 'cancelling')) return null;

      track.status = params.status;
      if (params.songId !== undefined) track.songId = params.songId;
      track.error = params.error ?? null;
      track.aggregateVersion = params.outboxEvent.aggregateVersion;
      track.updatedAt = new Date();

      if (job && job.status !== 'cancelled' && job.status !== 'cancelling') {
        const sibs = this.store.data.downloadTrackJobs.filter((t) => t.downloadJobId === job.id);
        job.completedTracks = sibs.filter((s) => s.status === 'ready').length;
        job.failedTracks = sibs.filter((s) => s.status === 'failed').length;
        if (sibs.some((s) => s.status === 'cancelling')) {
          job.status = 'cancelling';
        } else if (sibs.some((s) => s.status === 'processing')) {
          job.status = 'processing';
        } else if (sibs.some((s) => s.status === 'downloading')) {
          job.status = 'downloading';
        } else if (sibs.some((s) => s.status === 'queued')) {
          job.status = 'queued';
        } else {
          job.status = job.completedTracks > 0 ? 'ready' : 'failed';
        }
        job.updatedAt = new Date();
      }

      await this.store.appendOutboxEvent(params.outboxEvent);
      return track;
    });
  }

  async listQueuedDownloadTracks(): Promise<DownloadTrackJobRecord[]> {
    const blockedJobIds = new Set(
      this.store.data.downloadJobs
        .filter((j) => j.status === 'cancelled' || j.status === 'cancelling')
        .map((j) => j.id),
    );
    return this.store.data.downloadTrackJobs
      .filter((t) => t.status === 'queued' && !blockedJobIds.has(t.downloadJobId))
      .map((t) => structuredClone(t));
  }

  async listDownloadTracksForScheduling(): Promise<DownloadTrackJobRecord[]> {
    const activeJobIds = new Set(
      this.store.data.downloadJobs
        .filter((j) => ['queued', 'downloading', 'processing', 'cancelling'].includes(j.status))
        .map((j) => j.id),
    );
    return this.store.data.downloadTrackJobs
      .filter((t) => activeJobIds.has(t.downloadJobId) &&
        ['queued', 'downloading', 'processing', 'cancelling'].includes(t.status))
      .map((t) => structuredClone(t))
      .sort((a, b) =>
        a.createdAt.getTime() - b.createdAt.getTime() ||
        (a.position ?? 0) - (b.position ?? 0) ||
        a.downloadJobId.localeCompare(b.downloadJobId) ||
        a.id.localeCompare(b.id),
      );
  }

  async createReplacementJob(job: ReplacementJobRecord): Promise<ReplacementJobRecord> {
    const active = this.store.data.replacementJobs.find(
      (replacement) =>
        replacement.songId === job.songId && ACTIVE_REPLACEMENT_STATUSES.has(replacement.status),
    );
    if (active) {
      throw new ActiveReplacementConflictError(job.songId, active.id);
    }
    const normalized: ReplacementJobRecord = {
      ...structuredClone(job),
      type: job.type ?? 'replace_audio',
      progress: job.progress ?? 0,
      message: job.message ?? null,
      rollbackError: job.rollbackError ?? null,
      postCommitError: job.postCommitError ?? null,
    };
    this.store.data.replacementJobs.push(normalized);
    return structuredClone(normalized);
  }

  async acquireReplacementSongLock(songId: number): Promise<AbortSignal> {
    const previous = this.replacementSongLockTails.get(songId) ?? Promise.resolve();
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => hold);
    this.replacementSongLockTails.set(songId, tail);
    await previous;

    const controller = new AbortController();
    this.replacementSongLocks.set(songId, { controller, release, tail });
    return controller.signal;
  }

  async releaseReplacementSongLock(songId: number): Promise<void> {
    const lock = this.replacementSongLocks.get(songId);
    if (!lock) return;
    this.replacementSongLocks.delete(songId);
    lock.release();
    if (this.replacementSongLockTails.get(songId) === lock.tail) {
      this.replacementSongLockTails.delete(songId);
    }
  }

  async listReplacementJobs(songId?: number): Promise<ReplacementJobRecord[]> {
    const list =
      songId !== undefined
        ? this.store.data.replacementJobs.filter((r) => r.songId === songId)
        : this.store.data.replacementJobs;
    return [...list]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((r) => structuredClone(r));
  }

  async findReplacementJob(jobId: string): Promise<ReplacementJobRecord | null> {
    const found = this.store.data.replacementJobs.find((r) => r.id === jobId);
    return found ? structuredClone(found) : null;
  }

  async findActiveReplacementBySong(songId: number): Promise<ReplacementJobRecord | null> {
    const found = this.store.data.replacementJobs.find(
      (r) => r.songId === songId && ACTIVE_REPLACEMENT_STATUSES.has(r.status),
    );
    return found ? structuredClone(found) : null;
  }

  async listInterruptedReplacementJobs(): Promise<ReplacementJobRecord[]> {
    return this.store.data.replacementJobs
      .filter(
        (r) =>
          r.status === 'downloading' ||
          r.status === 'processing' ||
          r.status === 'separating' ||
          r.status === 'finalising' ||
          r.status === 'cancelling',
      )
      .map((r) => structuredClone(r));
  }

  async listQueuedReplacementJobs(): Promise<ReplacementJobRecord[]> {
    return this.store.data.replacementJobs
      .filter((r) => r.status === 'queued')
      .map((r) => structuredClone(r));
  }

  async updateReplacementJob(
    jobId: string,
    patch: {
      status?: ReplacementJobRecord['status'];
      progress?: number;
      message?: string | null;
      error?: string | null;
      rollbackError?: string | null;
      postCommitError?: string | null;
    },
  ): Promise<ReplacementJobRecord | null> {
    const job = this.store.data.replacementJobs.find((r) => r.id === jobId);
    if (!job) return null;
    if (
      job.status === 'ready' ||
      job.status === 'completed' ||
      job.status === 'failed' ||
      job.status === 'cancelled'
    ) {
      return null;
    }
    if (job.status === 'cancelling' && patch.status !== 'cancelled' && patch.status !== 'failed') {
      return null;
    }
    if (patch.status !== undefined) job.status = patch.status;
    if (patch.progress !== undefined) job.progress = patch.progress;
    if (patch.message !== undefined) job.message = patch.message;
    if (patch.error !== undefined) job.error = patch.error;
    if (patch.rollbackError !== undefined) job.rollbackError = patch.rollbackError;
    if (patch.postCommitError !== undefined) job.postCommitError = patch.postCommitError;
    job.updatedAt = new Date();
    return structuredClone(job);
  }

  async cancelReplacementJob(jobId: string): Promise<boolean> {
    const job = this.store.data.replacementJobs.find((r) => r.id === jobId);
    if (!job) return false;
    if (job.status === 'queued') {
      job.status = 'cancelled';
      job.message = 'Cancelled by user';
      job.updatedAt = new Date();
      return true;
    }
    if (
      job.status === 'downloading' ||
      job.status === 'processing' ||
      job.status === 'separating' ||
      job.status === 'finalising'
    ) {
      job.status = 'cancelling';
      job.message = 'Cancellation requested';
      job.updatedAt = new Date();
      return true;
    }
    if (job.status === 'cancelling') {
      return true;
    }
    return false;
  }

  async upsertSongVerifiedSource(params: {
    songId: number;
    youtubeUrl: string;
    videoId?: string | null;
    sourceTitle?: string | null;
    sourceArtist?: string | null;
  }): Promise<SongVerifiedSourceRecord> {
    const rec: SongVerifiedSourceRecord = {
      songId: params.songId,
      youtubeUrl: params.youtubeUrl,
      videoId: params.videoId ?? null,
      sourceTitle: params.sourceTitle ?? null,
      sourceArtist: params.sourceArtist ?? null,
      verifiedAt: new Date(),
    };
    this.store.data.songVerifiedSources.set(params.songId, rec);
    return structuredClone(rec);
  }

  async getSongVerifiedSource(songId: number): Promise<SongVerifiedSourceRecord | null> {
    const found = this.store.data.songVerifiedSources.get(songId);
    return found ? structuredClone(found) : null;
  }

  async appendSongSeparationOutboxEvent(
    payload: SongSeparationUpdatedPayload,
    traceId?: string,
  ): Promise<OutboxEventEnvelope<SongSeparationUpdatedPayload>> {
    return this.store.withLock(`song-outbox:${payload.songId}`, async () => {
      const aggregateId = String(payload.songId);
      let maxVer = 0;
      for (const ev of this.store.data.outboxEvents) {
        if (ev.aggregateType === 'song' && ev.aggregateId === aggregateId && ev.aggregateVersion > maxVer) {
          maxVer = ev.aggregateVersion;
        }
      }
      const envelope = createOutboxEnvelope({
        eventId: crypto.randomUUID(),
        eventType: 'song.separation.updated',
        aggregateType: 'song',
        aggregateId,
        aggregateVersion: maxVer + 1,
        traceId: traceId ?? `song-sep-${payload.songId}`,
        payload: { ...payload },
      });
      await this.store.appendOutboxEvent(envelope);
      return envelope as unknown as OutboxEventEnvelope<SongSeparationUpdatedPayload>;
    });
  }

  async isDownloadQueuePaused(): Promise<boolean> {
    return this.store.data.settings.get('downloadQueuePaused') === true;
  }

  async getRuntimePipelineSettings(): Promise<RuntimePipelineSettings> {
    const rawDl = this.store.data.settings.get('downloader');
    const dlParsed = DownloaderSettingsSchema.safeParse(rawDl ?? {});
    const rawSources = this.store.data.settings.get('downloadSources');
    const sourcesParsed = DownloadSourcesSettingsSchema.safeParse(rawSources ?? {});
    const rawLyr = this.store.data.settings.get('lyricProviders') as
      | { providers?: LyricProviderId[]; leadInMs?: number }
      | undefined;

    return {
      downloadSources: sourcesParsed.success
        ? sourcesParsed.data
        : structuredClone(DEFAULT_RUNTIME_PIPELINE_SETTINGS.downloadSources),
      downloader: dlParsed.success ? dlParsed.data : { ...DEFAULT_RUNTIME_PIPELINE_SETTINGS.downloader },
      lyricProviders: {
        providers: rawLyr?.providers?.length
          ? rawLyr.providers
          : [...DEFAULT_RUNTIME_PIPELINE_SETTINGS.lyricProviders.providers],
        leadInMs:
          typeof rawLyr?.leadInMs === 'number'
            ? rawLyr.leadInMs
            : DEFAULT_RUNTIME_PIPELINE_SETTINGS.lyricProviders.leadInMs,
      },
    };
  }
}
