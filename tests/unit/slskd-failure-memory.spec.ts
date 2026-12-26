import { afterEach, describe, expect, it } from 'vitest';
import {
  forgetSlskdFailures,
  orderSlskdCandidatesByPastFailures,
  rememberSlskdFailure,
  SLSKD_BAD_FILE_TTL_MS,
  SLSKD_BUSY_PEER_TTL_MS,
  SLSKD_SLOW_FILE_TTL_MS,
} from '../../apps/worker/src/slskd-failure-memory.js';

afterEach(() => forgetSlskdFailures());

describe('Soulseek failure memory', () => {
  it('skips unavailable copies for 24 hours and extends slow failures for one hour', () => {
    const bad = { username: 'peer', filename: 'bad.mp3' };
    const slow = { username: 'peer', filename: 'slow.mp3' };
    expect(rememberSlskdFailure('peer','bad.mp3',{exception:'File not shared'},100)).toBe('bad_file');
    expect(rememberSlskdFailure('peer','slow.mp3',{state:'TimedOut'},100)).toBe('slow');
    expect(orderSlskdCandidatesByPastFailures([bad,slow],101)).toEqual([]);
    expect(orderSlskdCandidatesByPastFailures([bad,slow],100+SLSKD_SLOW_FILE_TTL_MS+1)).toEqual([slow]);
    expect(orderSlskdCandidatesByPastFailures([bad],100+SLSKD_BAD_FILE_TTL_MS+1)).toEqual([bad]);
  });

  it('moves overwhelmed peers to the end for fifteen minutes', () => {
    const candidates = [
      { username: 'busy', filename: 'a.mp3' },
      { username: 'free', filename: 'b.mp3' },
      { username: 'busy', filename: 'c.mp3' },
    ];
    expect(rememberSlskdFailure('busy','a.mp3',{exception:'Peer is overwhelmed'},500)).toBe('busy_peer');
    expect(orderSlskdCandidatesByPastFailures(candidates,501).map((row)=>row.username))
      .toEqual(['free','busy','busy']);
    expect(orderSlskdCandidatesByPastFailures(candidates,500+SLSKD_BUSY_PEER_TTL_MS+1).map((row)=>row.username))
      .toEqual(['busy','free','busy']);
  });

  it('prioritizes busy-peer and bad-file classifications and retains longer TTLs', () => {
    expect(rememberSlskdFailure('peer','file.mp3',{exception:'too many requests; file not shared'},1000)).toBe('busy_peer');
    expect(rememberSlskdFailure('peer','file.mp3',{exception:'does not match expected size'},2000)).toBe('bad_file');
    expect(orderSlskdCandidatesByPastFailures([{username:'peer',filename:'file.mp3'}],2001)).toEqual([]);
    expect(SLSKD_BAD_FILE_TTL_MS).toBeGreaterThan(SLSKD_SLOW_FILE_TTL_MS);
  });
});
