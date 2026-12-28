import { describe, expect, it } from 'vitest';
import {
  parseYouTubeMusicAlbumBrowseResponse,
  parseYouTubeMusicArtistBrowseResponse,
  parseYouTubeMusicSearchResponse,
} from '../../packages/domain/src/youtube-music-search-parser';

const channelId = 'UCmMUZbaYdNH0bEd1PAlAqsA';
const albumId = 'MPREb_ok_computer';

function songRow(title: string, videoId: string, trackNumber = 1) {
  return {
    musicResponsiveListItemRenderer: {
      flexColumns: [
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: title }] } } },
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [
          { text: 'Radiohead', navigationEndpoint: { browseEndpoint: { browseId: channelId } } },
          { text: ' • ' },
          { text: 'OK Computer', navigationEndpoint: { browseEndpoint: { browseId: albumId } } },
        ] } } },
      ],
      fixedColumns: [{
        musicResponsiveListItemFixedColumnRenderer: { text: { simpleText: '4:44' } },
      }],
      index: { runs: [{ text: String(trackNumber) }] },
      overlay: {
        musicItemThumbnailOverlayRenderer: {
          content: {
            musicPlayButtonRenderer: {
              playNavigationEndpoint: { watchEndpoint: { videoId } },
            },
          },
        },
      },
      badges: [{
        musicInlineBadgeRenderer: {
          accessibilityData: { accessibilityData: { label: 'Explicit' } },
        },
      }],
    },
  };
}

function albumItem() {
  return {
    musicTwoRowItemRenderer: {
      title: { runs: [{
        text: 'OK Computer',
        navigationEndpoint: { browseEndpoint: { browseId: albumId } },
      }] },
      subtitle: { runs: [{ text: 'Album' }, { text: ' • ' }, { text: '1997' }] },
      thumbnailRenderer: {
        musicThumbnailRenderer: {
          thumbnail: { thumbnails: [{ url: 'https://img.example/ok-computer.jpg', width: 500, height: 500 }] },
        },
      },
    },
  };
}

describe('YouTube Music browse response parsing', () => {
  it('keeps music-video view counts separate from artist names', () => {
    const response = {
      contents: { tabbedSearchResultsRenderer: { tabs: [{
        tabRenderer: { content: { sectionListRenderer: { contents: [{
          musicShelfRenderer: { contents: [{
            musicResponsiveListItemRenderer: {
              flexColumns: [
                { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Wonderwall' }] } } },
                { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{
                  text: 'Oasis', navigationEndpoint: { browseEndpoint: { browseId: channelId } },
                }] } } },
                { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [
                  { text: '1.2M views' }, { text: ' • ' }, { text: '4:18' },
                ] } } },
              ],
              overlay: { musicItemThumbnailOverlayRenderer: { content: {
                musicPlayButtonRenderer: { playNavigationEndpoint: { watchEndpoint: { videoId: 'wonderwall-video' } } },
              } } },
            },
          }] },
        }] } } },
      }] } },
    };

    const parsed = parseYouTubeMusicSearchResponse(response, 'videos');
    expect(parsed).toMatchObject([{
      title: 'Wonderwall',
      videoId: 'wonderwall-video',
      artists: [{ name: 'Oasis', id: channelId }],
      views: '1.2M',
      duration: '4:18',
      durationSeconds: 258,
    }]);
  });

  it('parses album metadata and ordered tracks from a browse response', () => {
    const response = {
      contents: {
        twoColumnBrowseResultsRenderer: {
          secondaryContents: {
            sectionListRenderer: {
              contents: [
                {
                  musicResponsiveHeaderRenderer: {
                    title: { runs: [{ text: 'OK Computer' }] },
                    subtitle: { runs: [
                      { text: 'Album' }, { text: ' • ' },
                      { text: 'Radiohead', navigationEndpoint: { browseEndpoint: { browseId: channelId } } },
                      { text: ' • ' }, { text: '1997' },
                    ] },
                    secondSubtitle: { runs: [{ text: '12 songs' }, { text: ' • ' }, { text: '53 minutes' }] },
                    thumbnail: {
                      musicThumbnailRenderer: {
                        thumbnail: { thumbnails: [{ url: 'https://img.example/ok-computer.jpg' }] },
                      },
                    },
                  },
                },
                { musicShelfRenderer: { contents: [songRow('Airbag', 'airbag-video', 1)] } },
              ],
            },
          },
        },
      },
    };

    const parsed = parseYouTubeMusicAlbumBrowseResponse(response);
    expect(parsed).toMatchObject({
      title: 'OK Computer',
      artist: 'Radiohead',
      year: '1997',
      releaseType: 'Album',
      trackCount: 12,
      tracks: [{
        title: 'Airbag',
        videoId: 'airbag-video',
        artist: 'Radiohead',
        album: { name: 'OK Computer', id: albumId },
        duration: '4:44',
        durationSeconds: 284,
        trackNumber: 1,
        isExplicit: true,
      }],
    });
  });

  it('parses artist songs, releases, related artists, and profile metadata', () => {
    const response = {
      header: {
        musicImmersiveHeaderRenderer: {
          title: { runs: [{ text: 'Radiohead' }] },
          subscriptionButton: {
            subscribeButtonRenderer: {
              channelId,
              subscriberCountText: { runs: [{ text: '3.86M subscribers' }] },
            },
          },
          thumbnail: {
            musicThumbnailRenderer: {
              thumbnail: { thumbnails: [{ url: 'https://img.example/radiohead.jpg' }] },
            },
          },
        },
      },
      contents: {
        singleColumnBrowseResultsRenderer: {
          tabs: [{
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    { musicShelfRenderer: { contents: [songRow('Airbag', 'airbag-video', 1)] } },
                    {
                      musicCarouselShelfRenderer: {
                        header: { musicCarouselShelfBasicHeaderRenderer: { title: { runs: [{ text: 'Albums' }] } } },
                        contents: [albumItem()],
                      },
                    },
                    {
                      musicCarouselShelfRenderer: {
                        header: { musicCarouselShelfBasicHeaderRenderer: { title: { runs: [{ text: 'Fans might also like' }] } } },
                        contents: [{
                          musicTwoRowItemRenderer: {
                            title: { runs: [{
                              text: 'The Smile',
                              navigationEndpoint: { browseEndpoint: { browseId: 'UCsmile123' } },
                            }] },
                            thumbnailRenderer: {
                              musicThumbnailRenderer: {
                                thumbnail: { thumbnails: [{ url: 'https://img.example/smile.jpg' }] },
                              },
                            },
                          },
                        }],
                      },
                    },
                    { musicDescriptionShelfRenderer: { description: { runs: [{ text: 'An English rock band.' }] } } },
                  ],
                },
              },
            },
          }],
        },
      },
    };

    const parsed = parseYouTubeMusicArtistBrowseResponse(response);
    expect(parsed).toMatchObject({
      channelId,
      name: 'Radiohead',
      subscribers: '3.86M subscribers',
      description: 'An English rock band.',
      tracks: [{ title: 'Airbag', videoId: 'airbag-video', durationSeconds: 284 }],
      albums: [{ id: albumId, title: 'OK Computer', year: '1997', releaseType: 'Album' }],
      relatedArtists: [{ id: 'UCsmile123', title: 'The Smile' }],
    });
  });
});
