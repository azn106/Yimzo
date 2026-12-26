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
        { filename: 'The Weeknd/After Hours/Blinding Lights', length: 200 },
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

  it('requires the requested recording version and supports censored-title matches', () => {
    const liveSong = { name: 'Song Name - Live', artists: ['Example Artist'], album_name: 'Live Album', duration: 180 };
    const liveResponse = [{ username: 'peer', fileCount: 2, hasFreeUploadSlot: true, files: [
      { filename: 'Example Artist - Song Name Live.mp3', length: 180, bitRate: 320 },
      { filename: 'Example Artist - Song Name.mp3', length: 180, bitRate: 320 },
    ] }];
    expect(rankSlskdCandidates(liveSong, liveResponse).map((row) => row.filename))
      .toEqual(['Example Artist - Song Name Live.mp3']);

    const censoredSong = { name: "F**kin' Problems", artists: ['Frank Ocean'], album_name: 'Channel Orange', duration: 234 };
    const censored = [{ username: 'peer', fileCount: 1, hasFreeUploadSlot: true, files: [
      { filename: 'Frank Ocean - Fuckin Problems.mp3', length: 234, bitRate: 320 },
    ] }];
    expect(rankSlskdCandidates(censoredSong, censored)).toHaveLength(1);
  });

  it('normalizes stylized artist names and rejects a title found only inside another word', () => {
    const pinkSong = { name: 'Get the Party Started', artists: ['P!nk'], album_name: 'Missundaztood', duration: 200 };
    const pink = [{ username: 'peer', fileCount: 1, hasFreeUploadSlot: true, files: [
      { filename: 'Pink - Get the Party Started.mp3', length: 200, bitRate: 320 },
    ] }];
    expect(rankSlskdCandidates(pinkSong, pink)).toHaveLength(1);

    const shortSong = { name: 'Hey Ya', artists: ['OutKast'], duration: 240 };
    const falsePositive = [{ username: 'peer', fileCount: 1, hasFreeUploadSlot: true, files: [
      { filename: 'OutKast - Theyyard.mp3', length: 240, bitRate: 320 },
    ] }];
    expect(rankSlskdCandidates(shortSong, falsePositive)).toHaveLength(0);
  });

  it('matches duo surnames, punctuation variants and normalized part numbers', () => {
    const duoSong = { name: 'Shook Ones, Pt. II', artists: ['Mobb Deep'], album_name: 'The Infamous', duration: 300 };
    const duo = [{ username: 'peer', fileCount: 1, hasFreeUploadSlot: true, files: [
      { filename: 'Mobb Deep - Shook Ones Part 2.mp3', length: 300, bitRate: 320 },
    ] }];
    expect(rankSlskdCandidates(duoSong, duo)).toHaveLength(1);

    const hallOatesSong = { name: 'You Make My Dreams', artists: ['Daryl Hall & John Oates'], duration: 210 };
    const hallOates = [{ username: 'peer', fileCount: 1, hasFreeUploadSlot: true, files: [
      { filename: 'Hall & Oates - You Make My Dreams.mp3', length: 210, bitRate: 320 },
    ] }];
    expect(rankSlskdCandidates(hallOatesSong, hallOates)).toHaveLength(1);
  });

  it('requires remix/live/acoustic markers when the requested song title includes them', () => {
    const remixSong = { name: 'Example Song - Remix', artists: ['Example Artist'], duration: 200 };
    const responses = [{ username: 'peer', fileCount: 2, hasFreeUploadSlot: true, files: [
      { filename: 'Example Artist - Example Song (Remix).mp3', length: 200 },
      { filename: 'Example Artist - Example Song.mp3', length: 200 },
    ] }];
    expect(rankSlskdCandidates(remixSong, responses).map((row) => row.filename))
      .toEqual(['Example Artist - Example Song (Remix).mp3']);
  });

  it('does not infer a result count from a files array when slskd reports no positive fileCount', () => {
    const file = { filename: 'The Weeknd - Blinding Lights.mp3', length: 200 };
    expect(rankSlskdCandidates(song, [{
      username: 'peer',
      hasFreeUploadSlot: true,
      files: [file],
    }])).toHaveLength(0);
    expect(rankSlskdCandidates(song, [{
      username: 'peer',
      fileCount: 0,
      hasFreeUploadSlot: true,
      files: [file],
    }])).toHaveLength(0);
  });

  it('matches symbol-spelled artist names such as P!nk to their plain-name file paths', () => {
    const ranked = rankSlskdCandidates({
      name: 'Get the Party Started',
      artists: ['P!nk'],
      duration: 200,
    }, [{
      username: 'peer',
      fileCount: 1,
      hasFreeUploadSlot: true,
      files: [{ filename: 'Pink - Get the Party Started.mp3', length: 200, bitRate: 320 }],
    }]);
    expect(ranked).toHaveLength(1);
    expect(ranked[0].match_reasons).toContain('artist_prefix');
  });

  it('requires version words present in the requested title and supports censored Spotify titles', () => {
    const liveSong = { name: 'Blinding Lights Live', artists: ['The Weeknd'], duration: 200 };
    const liveResults = rankSlskdCandidates(liveSong, [{
      username: 'peer',
      fileCount: 2,
      hasFreeUploadSlot: true,
      files: [
        { filename: 'The Weeknd - Blinding Lights.mp3', length: 200, bitRate: 320 },
        { filename: 'The Weeknd - Blinding Lights Live.mp3', length: 200, bitRate: 320 },
      ],
    }]);
    expect(liveResults.map((row) => row.filename)).toEqual(['The Weeknd - Blinding Lights Live.mp3']);

    const censored = rankSlskdCandidates({
      name: "F**kin' Problems",
      artists: ['A$AP Rocky'],
      duration: 200,
    }, [{
      username: 'peer',
      fileCount: 1,
      hasFreeUploadSlot: true,
      files: [{ filename: 'A$AP Rocky - Fuckin Problems.mp3', length: 200, bitRate: 320 }],
    }]);
    expect(censored).toHaveLength(1);
  });

  it('accepts Downtify audio extensions while rejecting unsupported files', () => {
    const ranked = rankSlskdCandidates(song, [{
      username: 'peer',
      fileCount: 2,
      hasFreeUploadSlot: true,
      files: [
        { filename: 'The Weeknd - Blinding Lights.m4a', length: 200, bitRate: 256 },
        { filename: 'The Weeknd - Blinding Lights.pdf', length: 200, bitRate: 320 },
      ],
    }]);
    expect(ranked.map((row) => row.filename)).toEqual(['The Weeknd - Blinding Lights.m4a']);
  });

  it('matches multi-artist duos by both surnames when the full artist string is absent', () => {
    const ranked = rankSlskdCandidates(
      { name: 'The Sound of Silence', artists: ['Simon & Garfunkel'], duration: 185 },
      [{
        username: 'peer',
        fileCount: 1,
        hasFreeUploadSlot: true,
        files: [{ filename: 'The Sound of Silence - Simon Paul Garfunkel.mp3', length: 185, bitRate: 256 }],
      }],
    );
    expect(ranked).toHaveLength(1);
    expect(ranked[0].match_reasons).toContain('artist');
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

  it('expands avoided audio format aliases the same way as Downtify', () => {
    const ranked = [
      candidate('a.m4a', 9, 256),
      candidate('b.mp4', 9, 256),
      candidate('c.aac', 9, 256),
      candidate('d.mp3', 8, 320),
    ];
    expect(selectSlskdDownloadCandidates(ranked, { avoid_formats: ['m4a'] }).map((row) => row.filename))
      .toEqual(['d.mp3']);
  });

  it('clamps zero-valued duration and attempt settings to Downtify minimums', () => {
    const ranked = rankSlskdCandidates(song, [{
      username: 'peer',
      fileCount: 1,
      hasFreeUploadSlot: true,
      files: [{ filename: 'The Weeknd - Blinding Lights.mp3', length: 203, bitRate: 320 }],
    }], { duration_tolerance_seconds: 0 });
    expect(ranked).toHaveLength(1);
    expect(ranked[0].match_reasons).not.toContain('duration_3s');
    expect(selectSlskdDownloadCandidates([
      { username: 'peer', filename: 'a.mp3', match_score: 8, match_reasons: [], bitRate: 320 },
      { username: 'peer', filename: 'b.mp3', match_score: 7, match_reasons: [], bitRate: 256 },
    ], { download_attempts: 0 })).toHaveLength(1);
  });

  it('enforces strict format priority and minimum score defaults', () => {
    const ranked = [candidate('a.mp3', 10, 320), candidate('b.flac', 1, 900)];
    expect(selectSlskdDownloadCandidates(ranked, { extensions: ['flac', 'mp3'], strict_format_priority: true }).map((row) => row.filename))
      .toEqual(['b.flac', 'a.mp3']);
    expect(slskdMinimumMatchScore()).toBe(5);
    expect(slskdMinimumMatchScore({ match_min_score: 0 })).toBe(0);
    expect(slskdMinimumMatchScore({ match_min_score: 8 })).toBe(8);
  });
});
