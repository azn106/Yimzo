import { describe, expect, it } from 'vitest';
import {
  rankSlskdCandidates,
  selectSlskdDownloadCandidates,
  slskdMinimumMatchScore,
} from '../../apps/worker/src/slskd-matcher.js';

const song = { name: 'Blinding Lights', artists: ['The Weeknd'], album_name: 'After Hours', duration: 200 };

describe('rankSlskdCandidates', () => {
  it('filters locked, non-audio, wrong-version, wrong-title and wrong-duration results before scoring', () => {
    const ranked = rankSlskdCandidates(song, [{
      username: 'peer',
      fileCount: 5,
      hasFreeUploadSlot: true,
      files: [
        { filename: 'The Weeknd/After Hours/The Weeknd - Blinding Lights.flac', length: 200, bitRate: 1000 },
        { filename: 'The Weeknd/After Hours/Blinding Lights (Live).mp3', length: 200, bitRate: 320 },
        { filename: 'The Weeknd/After Hours/Blinding Lights.pdf', length: 200 },
        { filename: 'The Weeknd/After Hours/Save Your Tears.mp3', length: 200 },
        { filename: 'The Weeknd/After Hours/Blinding Lights.mp3', length: 900 },
        { filename: 'The Weeknd/After Hours/Blinding Lights locked.flac', isLocked: true, length: 200 },
      ],
    }]);
    expect(ranked).toHaveLength(1);
    expect(ranked[0]).toMatchObject({ username: 'peer', match_score: 13 });
    expect(ranked[0].match_reasons).toContain('artist_prefix');
    expect(ranked[0].match_reasons).toContain('title');
  });

  it('excludes peers without a free slot unless explicitly requested', () => {
    const responses = [{ username: 'busy', fileCount: 1, hasFreeUploadSlot: false, files: [{ filename: 'The Weeknd - Blinding Lights.mp3', length: 200 }] }];
    expect(rankSlskdCandidates(song, responses)).toHaveLength(0);
    expect(rankSlskdCandidates(song, responses, {}, { includeBusy: true })).toHaveLength(1);
  });

  it('uses the relaxed duration window only for the mix last-resort pass', () => {
    const responses = [{ username: 'peer', fileCount: 1, hasFreeUploadSlot: true, files: [{ filename: 'The Weeknd - Blinding Lights Extended Mix.mp3', length: 280 }] }];
    expect(rankSlskdCandidates(song, responses)).toHaveLength(0);
    expect(rankSlskdCandidates(song, responses, {}, { allowMixVariants: true })).toHaveLength(1);
    const unrelatedExtended = [{ username: 'peer', fileCount: 1, hasFreeUploadSlot: true, files: [{ filename: 'The Weeknd - Blinding Lights Extended Version.mp3', length: 200 }] }];
    expect(rankSlskdCandidates(song, unrelatedExtended, {}, { allowMixVariants: true })).toHaveLength(0);
  });
});

describe('selectSlskdDownloadCandidates', () => {
  const candidate = (filename: string, score: number, bitrate: number) => ({
    username: 'peer', filename, match_score: score, match_reasons: [], bitRate: bitrate,
  });

  it('uses format order within equal match-score groups', () => {
    const ranked = [
      candidate('a.mp3', 8, 320),
      candidate('b.flac', 8, 900),
      candidate('c.flac', 7, 1000),
    ];
    expect(selectSlskdDownloadCandidates(ranked, { extensions: ['flac', 'mp3'], download_attempts: 5 }).map((row) => row.filename))
      .toEqual(['b.flac', 'a.mp3', 'c.flac']);
  });

  it('applies whitelist, avoid formats, bitrate ceilings and VBR floor tolerance', () => {
    const ranked = [
      { ...candidate('a.mp3', 9, 220), isVariableBitRate: true },
      candidate('b.m4a', 9, 400),
      candidate('c.flac', 9, 900),
    ];
    expect(selectSlskdDownloadCandidates(ranked, {
      extensions: ['mp3', 'm4a', 'flac'],
      extensions_whitelist: true,
      avoid_formats: ['m4a'],
      advanced: true,
      max_bitrate: 350,
      format_min_bitrate: { mp3: 256 },
      unknown_bitrate: 'reject',
    }).map((row) => row.filename)).toEqual(['a.mp3']);
  });

  it('enforces strict format priority and minimum score defaults', () => {
    const ranked = [candidate('a.mp3', 10, 320), candidate('b.flac', 1, 900)];
    expect(selectSlskdDownloadCandidates(ranked, { extensions: ['flac', 'mp3'], strict_format_priority: true }).map((row) => row.filename))
      .toEqual(['b.flac', 'a.mp3']);
    expect(slskdMinimumMatchScore()).toBe(5);
    expect(slskdMinimumMatchScore({ match_min_score: 8 })).toBe(8);
  });
});
