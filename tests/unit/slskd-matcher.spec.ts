import { describe, expect, it } from 'vitest';
import {
  rankSlskdCandidates,
  selectSlskdDownloadCandidates,
} from '../../apps/worker/src/slskd-matcher.js';
import type { SlskdSearchResponseGroup } from '../../apps/worker/src/slskd-client.js';

const responses: SlskdSearchResponseGroup[] = [{
  username: 'peer-a',
  fileCount: 5,
  hasFreeUploadSlot: true,
  files: [
    { filename: 'Radiohead/OK Computer/01 Airbag.mp3', size: 8_000_000, bitRate: 320, length: 284 },
    { filename: 'Radiohead/OK Computer/01 Airbag.flac', size: 25_000_000, length: 284 },
    { filename: 'Radiohead/OK Computer/01 Airbag 192kbps.mp3', bitRate: 192, length: 284 },
    { filename: 'Radiohead/OK Computer/01 Airbag (Live).mp3', bitRate: 320, length: 284 },
    { filename: 'Radiohead/OK Computer/02 Paranoid Android.mp3', bitRate: 320, length: 383 },
  ],
}, {
  username: 'peer-b',
  fileCount: 1,
  hasFreeUploadSlot: false,
  files: [{ filename: 'Radiohead/OK Computer/01 Airbag.mp3', bitRate: 320, length: 284 }],
}];

describe('Soulseek candidate ranking', () => {
  it('requires title, artist, audio format and compatible duration', () => {
    const ranked = rankSlskdCandidates('Airbag', 'Radiohead', 284, responses);
    expect(ranked.map((item) => item.extension)).toEqual(['mp3', 'mp3', 'flac']);
    expect(ranked.every((item) => item.username === 'peer-a')).toBe(true);
  });

  it('excludes alternate-version folders and matches any credited artist', () => {
    const ranked = rankSlskdCandidates('Song', 'Artist One & Artist Two', 200, [{
      username: 'peer',
      hasFreeUploadSlot: true,
      files: [
        { filename: 'Artist One/Live Album/Song.mp3', bitRate: 320, length: 200 },
        { filename: 'Artist Two/Studio Album/Song.mp3', bitRate: 320, length: 200 },
      ],
    }]);
    expect(ranked).toHaveLength(1);
    expect(ranked[0].filename).toContain('Studio Album');
  });

  it('excludes locked files and busy peers by default', () => {
    const ranked = rankSlskdCandidates('Airbag', 'Radiohead', 284, [{
      username: 'peer',
      fileCount: 1,
      hasFreeUploadSlot: true,
      lockedFiles: [{ filename: 'Radiohead/OK Computer/01 Airbag.mp3' }],
      files: [{ filename: 'Radiohead/OK Computer/01 Airbag.mp3', bitRate: 320, length: 284 }],
    }, responses[1]]);
    expect(ranked).toHaveLength(0);
  });

  it('can include peers without a free slot when fallback policy allows it', () => {
    const ranked = rankSlskdCandidates('Airbag', 'Radiohead', 284, responses, { includeBusyPeers: true });
    expect(ranked.some((item) => item.username === 'peer-b')).toBe(true);
  });

  it('uses default mp3/flac tiers and rejects lossy files below 256 kbps', () => {
    const ranked = rankSlskdCandidates('Airbag', 'Radiohead', 284, responses);
    const selected = selectSlskdDownloadCandidates(ranked, { maxCandidates: 5 });
    expect(selected.map((item) => item.extension)).toEqual(['mp3', 'flac']);
    expect(selected[0].bitrateKbps).toBe(320);
  });

  it('supports lossless-first and lossy-only profiles', () => {
    const ranked = rankSlskdCandidates('Airbag', 'Radiohead', 284, responses);
    expect(selectSlskdDownloadCandidates(ranked, { formatProfile: 'lossless_first' })[0].extension).toBe('flac');
    expect(selectSlskdDownloadCandidates(ranked, { formatProfile: 'lossy_only' }).every((item) => item.extension !== 'flac')).toBe(true);
  });

  it('applies max bitrate and unknown-bitrate policies', () => {
    const ranked = rankSlskdCandidates('Airbag', 'Radiohead', 284, [{
      username: 'peer',
      hasFreeUploadSlot: true,
      files: [
        { filename: 'Radiohead/Airbag.mp3', bitRate: 320, length: 284 },
        { filename: 'Radiohead/Airbag.m4a', length: 284 },
      ],
    }]);
    expect(selectSlskdDownloadCandidates(ranked, { maxBitrateKbps: 256 })).toHaveLength(0);
    expect(selectSlskdDownloadCandidates(ranked, { unknownBitrate: 'allow' })).toHaveLength(2);
  });
});
