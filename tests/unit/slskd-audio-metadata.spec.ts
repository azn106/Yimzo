import { describe, expect, it } from 'vitest';
import { parseSlskdAudioMetadataJson } from '../../apps/worker/src/slskd-audio-metadata.js';

describe('slskd ffprobe metadata parser',()=>{
  it('reads format tags and floors media duration to whole seconds',()=>{
    expect(parseSlskdAudioMetadataJson(JSON.stringify({
      format:{
        duration:'201.9',
        tags:{TITLE:'Blinding Lights',ARTIST:'The Weeknd'},
      },
    }))).toEqual({
      title:'Blinding Lights',
      artists:['The Weeknd'],
      duration:201,
    });
  });

  it('falls back to first-stream tags and supports multi-value artist tags',()=>{
    expect(parseSlskdAudioMetadataJson(JSON.stringify({
      streams:[
        {codec_type:'video',duration:'0',tags:{title:'Cover Artwork'}},
        {codec_type:'audio',duration:'199.8',tags:{title:'Song',artist:[],album_artist:'Artist One; Artist Two'}},
      ],
    }))).toEqual({
      title:'Song',
      artists:['Artist One','Artist Two'],
      duration:199,
    });
  });

  it('treats missing or unreadable tags as absent metadata',()=>{
    expect(() => parseSlskdAudioMetadataJson('{invalid')).toThrow();
    expect(parseSlskdAudioMetadataJson(JSON.stringify({format:{duration:'0'}}))).toEqual({});
  });
});
