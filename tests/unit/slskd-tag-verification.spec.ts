import { describe, expect, it } from 'vitest';
import {
  slskdArtistListsAlign,
  slskdCandidateAddsMixVariant,
  slskdFileTagMismatchLabel,
  slskdMediaDurationMatchesMixVariant,
  slskdMediaDurationMatchesSong,
  slskdTitlesAlign,
  snapshotSlskdSpotifyMetadata,
  verifySlskdDownloadedAudioMetadata,
} from '../../apps/worker/src/slskd-tag-verification.js';

describe('Downtify Soulseek tag comparison',()=>{
  it('aligns punctuation, credits, part numbers, accents and censored words',()=>{
    expect(slskdTitlesAlign('Despacito - Remix','Despacito (Official Remix)')).toBe(true);
    expect(slskdTitlesAlign('Shook Ones, Pt. II','Shook Ones Part 2')).toBe(true);
    expect(slskdTitlesAlign('Tití Me Preguntó','Titi Me Pregunto')).toBe(true);
    expect(slskdTitlesAlign("F**kin' Problems",'Fuckin Problems')).toBe(true);
    expect(slskdTitlesAlign('Blinding Lights','Save Your Tears')).toBe(false);
  });

  it('aligns stylized and abbreviated artist credits',()=>{
    expect(slskdArtistListsAlign(['P!nk'],['Pink'])).toBe(true);
    expect(slskdArtistListsAlign(['Mötley Crüe'],['Motley Crue'])).toBe(true);
    expect(slskdArtistListsAlign(['The Weeknd'],['Weeknd'])).toBe(true);
    expect(slskdArtistListsAlign(['Daryl Hall & John Oates'],['Hall & Oates'])).toBe(true);
    expect(slskdArtistListsAlign(['Radiohead'],['Oasis'])).toBe(false);
    expect(slskdArtistListsAlign([],['Any Artist'])).toBe(true);
  });

  it('snapshots playlist metadata before comparing downloaded tags',()=>{
    const song={name:'Blinding Lights',artists:['The Weeknd'],duration:200};
    expect(snapshotSlskdSpotifyMetadata(song)).toMatchObject({
      spotify_name:'Blinding Lights',spotify_artists:['The Weeknd'],
    });
    expect(verifySlskdDownloadedAudioMetadata({
      expected:song,
      actual:{title:'Blinding Lights',artists:['Weeknd'],duration:200},
    })).toEqual({matches:true});
    expect(verifySlskdDownloadedAudioMetadata({
      expected:song,
      actual:{},
    })).toEqual({matches:true});
    expect(verifySlskdDownloadedAudioMetadata({
      expected:song,
      actual:{artists:['Weeknd'],duration:200},
      filePath:'/downloads/The Weeknd - Blinding Lights.mp3',
    })).toEqual({matches:true});
    const mismatch=verifySlskdDownloadedAudioMetadata({
      expected:song,
      actual:{title:'Save Your Tears',artists:['The Weeknd'],duration:200},
    });
    expect(mismatch).toMatchObject({matches:false,reason:'tag_mismatch'});
    expect(mismatch.label).toContain('Blinding Lights');
  });

  it('uses extended-mix duration bounds only when the file adds a mix marker',()=>{
    const song={name:'Blinding Lights',artists:['The Weeknd'],duration:200};
    expect(slskdCandidateAddsMixVariant('Blinding Lights','Blinding Lights Extended Mix')).toBe(true);
    expect(slskdCandidateAddsMixVariant('Blinding Lights Extended Mix','Blinding Lights Extended Mix')).toBe(false);
    expect(slskdMediaDurationMatchesSong(song,280)).toBe(false);
    expect(slskdMediaDurationMatchesMixVariant(song,280)).toBe(true);
    expect(slskdMediaDurationMatchesMixVariant(song,500)).toBe(false);
    expect(slskdMediaDurationMatchesSong({...song,duration:0},600)).toBe(true);
    expect(slskdMediaDurationMatchesSong({...song,duration:0},601)).toBe(false);
  });

  it('rejects downloaded audio when its duration differs even if its title tags align',()=>{
    const result=verifySlskdDownloadedAudioMetadata({
      expected:{name:'Blinding Lights',artists:['The Weeknd'],duration:200},
      actual:{title:'Blinding Lights',artists:['The Weeknd'],duration:500},
    });
    expect(result).toEqual({matches:false,reason:'duration_mismatch'});
  });

  it('formats the Spotify-versus-file tag mismatch label',()=>{
    expect(slskdFileTagMismatchLabel({
      name:'Save Your Tears',artists:['The Weeknd'],
      spotify_name:'Blinding Lights',spotify_artists:['The Weeknd'],
    })).toContain('Blinding Lights');
  });
});
