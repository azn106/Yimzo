import { describe, expect, it } from 'vitest';
import { parseYouTubeMusicRadioResponse, parseYouTubeMusicSearchResponse } from '../../packages/domain/src/youtube-music-search-parser';

function responseForRow(row: Record<string, unknown>) {
  return {
    contents: {
      tabbedSearchResultsRenderer: {
        tabs: [{
          tabRenderer: {
            content: {
              sectionListRenderer: {
                contents: [{
                  musicShelfRenderer: {
                    title: { runs: [{ text: 'Songs' }] },
                    contents: [{ musicResponsiveListItemRenderer: row }],
                  },
                }],
              },
            },
          },
        }],
      },
    },
  };
}

function column(runs: Array<Record<string, unknown>>) {
  return { musicResponsiveListItemFlexColumnRenderer: { text: { runs } } };
}

describe('parseYouTubeMusicSearchResponse', () => {
  it('parses a Downtify-style song row, including the leading Song label', () => {
    const row = {
      flexColumns: [
        column([{ text: 'Wonderwall' }]),
        column([
          { text: 'Song' },
          { text: ' • ' },
          { text: 'Oasis', navigationEndpoint: { browseEndpoint: { browseId: 'UCmMUZbaYdNH0bEd1PAlAqsA' } } },
          { text: ' • ' },
          { text: '4:19' },
        ]),
      ],
      overlay: {
        musicItemThumbnailOverlayRenderer: {
          content: {
            musicPlayButtonRenderer: {
              playNavigationEndpoint: { watchEndpoint: { videoId: 'ZrOKjDZOtkA' } },
            },
          },
        },
      },
      thumbnail: {
        musicThumbnailRenderer: {
          thumbnail: { thumbnails: [{ url: 'https://img.example/cover.jpg', width: 544, height: 544 }] },
        },
      },
    };

    expect(parseYouTubeMusicSearchResponse(responseForRow(row), 'songs')).toMatchObject([{
      resultType: 'song',
      title: 'Wonderwall',
      videoId: 'ZrOKjDZOtkA',
      artists: [{ name: 'Oasis', id: 'UCmMUZbaYdNH0bEd1PAlAqsA' }],
      duration: '4:19',
      durationSeconds: 259,
      thumbnails: [{ url: 'https://img.example/cover.jpg' }],
    }]);
  });

  it('parses music video rows and retains the official music video type', () => {
    const row = {
      flexColumns: [
        column([{ text: 'Wonderwall' }]),
        column([{ text: 'Oasis', navigationEndpoint: { browseEndpoint: { browseId: 'UCmMUZbaYdNH0bEd1PAlAqsA' } } }]),
      ],
      overlay: {
        musicItemThumbnailOverlayRenderer: {
          content: {
            musicPlayButtonRenderer: {
              playNavigationEndpoint: {
                watchEndpoint: {
                  videoId: 'bx1Bh8ZvH84',
                  watchEndpointMusicSupportedConfigs: {
                    watchEndpointMusicConfig: { musicVideoType: 'MUSIC_VIDEO_TYPE_OMV' },
                  },
                },
              },
            },
          },
        },
      },
    };

    expect(parseYouTubeMusicSearchResponse(responseForRow(row), 'videos')).toMatchObject([{
      resultType: 'video',
      title: 'Wonderwall',
      videoId: 'bx1Bh8ZvH84',
      videoType: 'MUSIC_VIDEO_TYPE_OMV',
    }]);
  });


  it('maps radio queue entries to Downtify rows, excludes the seed, and assigns ranked match values', () => {
    const response = {
      tracks: [
        { videoId: 'seed', title: 'Seed', artists: [{ name: 'Artist' }] },
        { videoId: 'next-1', title: 'Related One', artists: [{ name: 'Artist Two' }], album: { name: 'Album' }, length: '3:30', thumbnail: [{ url: 'https://img.example/cover=w120-h120' }] },
        { videoId: 'next-2', title: 'Related Two', artists: [{ name: 'Artist Three' }], length: '4:05', thumbnail: [] },
      ],
    };
    expect(parseYouTubeMusicRadioResponse(response, 'seed', 20)).toMatchObject([
      { song_id: 'next-1', name: 'Related One', artists: ['Artist Two'], album_name: 'Album', duration: 210, source: 'youtube', match: 1 },
      { song_id: 'next-2', name: 'Related Two', duration: 245, source: 'youtube', match: 0.95 },
    ]);
  });

});
