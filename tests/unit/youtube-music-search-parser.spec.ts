import { describe, expect, it } from 'vitest';
import { parseYouTubeMusicSearchResponse } from '../../packages/domain/src/youtube-music-search-parser';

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
});
