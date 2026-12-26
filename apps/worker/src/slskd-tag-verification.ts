export interface SlskdTagSong {
  name: string;
  artists?: string[];
  album_name?: string | null;
  duration?: number | null;
  spotify_name?: string;
  spotify_artists?: string[];
  library_from_tags?: boolean;
}

export interface SlskdAudioMetadata {
  title?: string | null;
  artists?: string[] | null;
  duration?: number | null;
}

export interface SlskdTagVerificationResult {
  matches: boolean;
  reason?: 'duration_mismatch' | 'tag_mismatch';
  label?: string;
}

function foldAccents(value:string):string{
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g,'');
}
function casefold(value:string):string{
  return value.toLocaleLowerCase().replace(/ß/g,'ss').replace(/ς/g,'σ');
}
function normalizeTag(value:string):string{
  return casefold(value.normalize('NFC').trim());
}
function normalizeTagLoose(value:string):string{
  return normalizeTag(value).replace(/['’‛]/g,'').replace(/[^\p{L}\p{N}_\s]/gu,' ').replace(/\s+/g,' ').trim();
}
const TAG_CREDIT=/\s*[([]\s*(?:feat\.?|ft\.?|featuring|with|from|official)\b[^)\]]*[)\]]|\s+(?:feat\.?|ft\.?|featuring)\s.*$/gi;
const TAG_ROMAN:Record<string,string>={i:'1',ii:'2',iii:'3',iv:'4',v:'5',vi:'6',vii:'7',viii:'8',ix:'9',x:'10'};
function titleWords(text:string,core=false):string[]{
  let value=foldAccents(String(text??''));
  if(core){
    const head=value.split(' - ',1)[0];
    value=head.replace(TAG_CREDIT,'')||head;
  }
  value=casefold(value).replace(/['’]/g,'');
  value=value.replace(/(?<=[\p{L}])\*+/gu,'\u0000');
  value=value.replace(/\b(?:pt|part|vol|volume)\b\.?\s*([ivx]+|\d+)\b/gi,(_m,n:string)=>` pt ${TAG_ROMAN[n.toLocaleLowerCase()]??n} `);
  return value.split(/[^\p{L}\p{N}\u0000]+|_+/u).filter(Boolean).map((word)=>word.replace(/\u0000/g,'*')).filter((word)=>word!=='and');
}
function wordsWithin(words:string[],others:string[]):boolean{
  const pool=new Set(others);
  for(const word of words){
    if(word.includes('*')){
      const pieces=word.split('*');
      const pattern='^[\\p{L}\\p{N}_]{0,4}'+pieces.join('[\\p{L}\\p{N}_]{0,4}')+'$';
      const regex=new RegExp(pattern,'u');
      if(![...pool].some((other)=>regex.test(other)))return false;
    }else if(!pool.has(word))return false;
  }
  return true;
}

export function slskdTitlesAlign(expected:string,actual:string):boolean{
  const expectedLoose=normalizeTagLoose(expected),actualLoose=normalizeTagLoose(actual);
  if(!expectedLoose||!actualLoose)return true;
  if(expectedLoose===actualLoose||expectedLoose.includes(actualLoose)||actualLoose.includes(expectedLoose))return true;
  const expectedCore=titleWords(expected,true),actualCore=titleWords(actual,true);
  if(!expectedCore.length||!actualCore.length)return false;
  return wordsWithin(expectedCore,titleWords(actual))||wordsWithin(actualCore,titleWords(expected));
}
function plainName(value:string):string{
  return foldAccents(String(value??'')).replace(/-/g,' ').split(/\s+/).map((raw)=>
    raw.replace(/(?<=[^\W\d_])!(?=[^\W\d_])/gu,'i')
      .replace(/(?<=[^\W\d_])@(?=[^\W\d_])/gu,'a')
      .replace(/\$(?=[^\W\d_])|(?<=[^\W\d_])\$/gu,'s')
      .replace(/[^\p{L}\p{N}_]+/gu,'')
  ).filter(Boolean).join(' ');
}
function artistKey(value:string):string{
  const normalized=casefold(plainName(value)).replace(/^the\s+/,'');
  return normalized.split(/[^\p{L}\p{N}]+/u).filter((word)=>word&&word!=='and').join('');
}
function artistWords(value:string):Set<string>{
  return new Set(casefold(foldAccents(value)).split(/[^\p{L}\p{N}]+/u).filter((word)=>word.length>=4));
}
export function slskdArtistListsAlign(expected:string[],actual:string[]):boolean{
  if(!expected.length||!actual.length)return true;
  for(const exp of expected){
    const expLoose=normalizeTagLoose(exp);
    if(!expLoose)continue;
    for(const act of actual){
      const actLoose=normalizeTagLoose(act);
      if(expLoose.includes(actLoose)||actLoose.includes(expLoose))return true;
    }
  }
  for(const exp of expected){
    const expKey=artistKey(exp),expWords=artistWords(exp);
    for(const act of actual){
      const actKey=artistKey(act),actWords=artistWords(act);
      if(expKey&&actKey&&(expKey.includes(actKey)||actKey.includes(expKey)))return true;
      if(actWords.size&&expWords.size){
        const actWithin=[...actWords].every((word)=>expWords.has(word));
        const expWithin=[...expWords].every((word)=>actWords.has(word));
        if(actWithin||expWithin)return true;
      }
    }
  }
  return false;
}

export function snapshotSlskdSpotifyMetadata(song:SlskdTagSong):SlskdTagSong{
  return {
    ...song,
    spotify_name:song.spotify_name||song.name.trim(),
    spotify_artists:song.spotify_artists?.length
      ?song.spotify_artists.map((artist)=>artist.trim()).filter(Boolean)
      :(song.artists??[]).map((artist)=>artist.trim()).filter(Boolean),
  };
}
export function slskdSpotifyAlignsWithFileTags(song:SlskdTagSong):boolean{
  if(!song.library_from_tags)return true;
  const snapshot=snapshotSlskdSpotifyMetadata(song);
  const expectedTitle=String(snapshot.spotify_name??'').trim();
  if(!expectedTitle)return true;
  const fileTitle=String(song.name??'').trim();
  if(!fileTitle)return true;
  if(!slskdTitlesAlign(expectedTitle,fileTitle))return false;
  return slskdArtistListsAlign(snapshot.spotify_artists??[],song.artists??[]);
}
export function slskdFileTagMismatchLabel(song:SlskdTagSong):string{
  const snapshot=snapshotSlskdSpotifyMetadata(song);
  const spotifyTitle=snapshot.spotify_name||'unknown';
  const fileTitle=song.name||'unknown';
  const expected=snapshot.spotify_artists?.length?`${snapshot.spotify_artists.join(', ')} - ${spotifyTitle}`:spotifyTitle;
  const actual=song.artists?.length?`${song.artists.join(', ')} - ${fileTitle}`:fileTitle;
  return `spotify=${JSON.stringify(expected)} tags=${JSON.stringify(actual)}`;
}

export function slskdCandidateAddsMixVariant(spotifyTitle:string,candidateTitle:string):boolean{
  const spotify=casefold(spotifyTitle),candidate=casefold(candidateTitle);
  return ['extended mix','radio mix','radio edit','club mix','original mix']
    .some((marker)=>candidate.includes(marker)&&!spotify.includes(marker));
}
function songDurationSeconds(song:SlskdTagSong):number{
  const duration=Number(song.duration??0);
  return duration>21_600?Math.floor(duration/1000):Math.max(0,Math.floor(duration));
}
export function slskdMediaDurationMatchesSong(
  song:SlskdTagSong,
  mediaSeconds:number,
  toleranceSeconds=10,
  tolerancePercent=15,
):boolean{
  toleranceSeconds=Math.min(120,Math.max(1,Math.trunc(Number(toleranceSeconds)||1)));
  tolerancePercent=Math.min(100,Math.max(1,Math.trunc(Number(tolerancePercent)||1)));
  if(mediaSeconds<=0)return true;
  const target=songDurationSeconds(song);
  if(!target)return mediaSeconds<=600;
  const delta=Math.abs(mediaSeconds-target);
  if(delta<=toleranceSeconds)return true;
  const cap=Math.max(45,Math.floor(target*tolerancePercent/100));
  if(mediaSeconds>target+cap)return false;
  if(mediaSeconds<Math.max(20,Math.floor(target*0.5))&&target>=60)return false;
  return delta<=cap;
}
export function slskdMediaDurationMatchesMixVariant(
  song:SlskdTagSong,
  mediaSeconds:number,
  mixTolerancePercent=50,
  normalToleranceSeconds=10,
  normalTolerancePercent=15,
):boolean{
  mixTolerancePercent=Math.min(200,Math.max(1,Math.trunc(Number(mixTolerancePercent)||1)));
  normalToleranceSeconds=Math.min(120,Math.max(1,Math.trunc(Number(normalToleranceSeconds)||1)));
  normalTolerancePercent=Math.min(100,Math.max(1,Math.trunc(Number(normalTolerancePercent)||1)));
  if(slskdMediaDurationMatchesSong(song,mediaSeconds,normalToleranceSeconds,normalTolerancePercent))return true;
  if(mediaSeconds<=0)return true;
  const target=songDurationSeconds(song);
  if(!target)return mediaSeconds<=600;
  if(mediaSeconds>Math.max(720,Math.floor(target*2.5)))return false;
  if(mediaSeconds>Math.floor(target*1.85)+30)return false;
  if(mediaSeconds<Math.max(20,Math.floor(target*0.35))&&target>=60)return false;
  return Math.abs(mediaSeconds-target)<=Math.max(90,Math.floor(target*mixTolerancePercent/100));
}

export function verifySlskdDownloadedAudioMetadata(params:{
  expected:SlskdTagSong;
  actual:SlskdAudioMetadata;
  fileName?:string;
  toleranceSeconds?:number;
  tolerancePercent?:number;
  mixTolerancePercent?:number;
}):SlskdTagVerificationResult{
  const expected=snapshotSlskdSpotifyMetadata(params.expected);
  const actualTitle=String(params.actual.title??'').trim();
  const duration=Math.max(0,Math.floor(Number(params.actual.duration??0)||0));
  if(duration>0){
    const spotifyTitle=String(expected.spotify_name||expected.name||'');
    const candidateTitle=actualTitle||pathStem(params.fileName??'');
    const mix=slskdCandidateAddsMixVariant(spotifyTitle,candidateTitle);
    const durationOk=mix
      ?slskdMediaDurationMatchesMixVariant(expected,duration,params.mixTolerancePercent??50,params.toleranceSeconds??10,params.tolerancePercent??15)
      :slskdMediaDurationMatchesSong(expected,duration,params.toleranceSeconds??10,params.tolerancePercent??15);
    if(!durationOk)return {matches:false,reason:'duration_mismatch'};
  }
  if(!actualTitle&&!(params.actual.artists?.length))return {matches:true};
  const tagged:SlskdTagSong={
    ...expected,
    name:actualTitle||expected.name,
    artists:params.actual.artists?.length?params.actual.artists:expected.artists,
    library_from_tags:true,
  };
  if(!slskdSpotifyAlignsWithFileTags(tagged)){
    return {matches:false,reason:'tag_mismatch',label:slskdFileTagMismatchLabel(tagged)};
  }
  return {matches:true};
}
function pathStem(fileName:string):string{
  const leaf=fileName.replace(/\\/g,'/').split('/').pop()??fileName;
  return leaf.replace(/\.[^.]+$/,'');
}
;
      const regex=new RegExp(pattern,'u');
      if(![...pool].some((other)=>regex.test(other)))return false;
    }else if(!pool.has(word))return false;
  }
  return true;
}
export function slskdTitlesAlign(expected:string,actual:string):boolean{
  const expectedLoose=normalizeTagLoose(expected),actualLoose=normalizeTagLoose(actual);
  if(!expectedLoose||!actualLoose)return true;
  if(expectedLoose===actualLoose||expectedLoose.includes(actualLoose)||actualLoose.includes(expectedLoose))return true;
  const expectedCore=titleWords(expected,true),actualCore=titleWords(actual,true);
  if(!expectedCore.length||!actualCore.length)return false;
  return wordsWithin(expectedCore,titleWords(actual))||wordsWithin(actualCore,titleWords(expected));
}
function plainName(value:string):string{
  return foldAccents(String(value??'')).replace(/-/g,' ').split(/\s+/).map((raw)=>
    raw.replace(/(?<=[^\W\d_])!(?=[^\W\d_])/gu,'i')
      .replace(/(?<=[^\W\d_])@(?=[^\W\d_])/gu,'a')
      .replace(/\$(?=[^\W\d_])|(?<=[^\W\d_])\$/gu,'s')
      .replace(/[^\p{L}\p{N}_]+/gu,'')
  ).filter(Boolean).join(' ');
}
function artistKey(value:string):string{
  const normalized=casefold(plainName(value)).replace(/^the\s+/,'');
  return normalized.split(/[^\p{L}\p{N}]+/u).filter((word)=>word&&word!=='and').join('');
}
function artistWords(value:string):Set<string>{
  return new Set(foldAccents(value).split(/[^\p{L}\p{N}]+/u).map(casefold).filter((word)=>word.length>=4));
}
export function slskdArtistListsAlign(expected:string[],actual:string[]):boolean{
  if(!expected.length||!actual.length)return true;
  for(const exp of expected){
    const expLoose=normalizeTagLoose(exp);
    if(!expLoose)continue;
    for(const act of actual){
      const actLoose=normalizeTagLoose(act);
      if(expLoose.includes(actLoose)||actLoose.includes(expLoose))return true;
    }
  }
  for(const exp of expected){
    const expKey=artistKey(exp),expWords=artistWords(exp);
    for(const act of actual){
      const actKey=artistKey(act),actWords=artistWords(act);
      if(expKey&&actKey&&(expKey.includes(actKey)||actKey.includes(expKey)))return true;
      if(actWords.size&&expWords.size){
        const actWithin=[...actWords].every((word)=>expWords.has(word));
        const expWithin=[...expWords].every((word)=>actWords.has(word));
        if(actWithin||expWithin)return true;
      }
    }
  }
  return false;
}

export function snapshotSlskdSpotifyMetadata(song:SlskdTagSong):SlskdTagSong{
  return {
    ...song,
    spotify_name:song.spotify_name||song.name.trim(),
    spotify_artists:song.spotify_artists?.length
      ?song.spotify_artists.map((artist)=>artist.trim()).filter(Boolean)
      :(song.artists??[]).map((artist)=>artist.trim()).filter(Boolean),
  };
}
export function slskdSpotifyAlignsWithFileTags(song:SlskdTagSong):boolean{
  if(!song.library_from_tags)return true;
  const snapshot=snapshotSlskdSpotifyMetadata(song);
  const expectedTitle=String(snapshot.spotify_name??'').trim();
  if(!expectedTitle)return true;
  const fileTitle=String(song.name??'').trim();
  if(!fileTitle)return true;
  if(!slskdTitlesAlign(expectedTitle,fileTitle))return false;
  return slskdArtistListsAlign(snapshot.spotify_artists??[],song.artists??[]);
}
export function slskdFileTagMismatchLabel(song:SlskdTagSong):string{
  const snapshot=snapshotSlskdSpotifyMetadata(song);
  const spotifyTitle=snapshot.spotify_name||'unknown';
  const fileTitle=song.name||'unknown';
  const expected=snapshot.spotify_artists?.length?`${snapshot.spotify_artists.join(', ')} - ${spotifyTitle}`:spotifyTitle;
  const actual=song.artists?.length?`${song.artists.join(', ')} - ${fileTitle}`:fileTitle;
  return `spotify=${JSON.stringify(expected)} tags=${JSON.stringify(actual)}`;
}

export function slskdCandidateAddsMixVariant(spotifyTitle:string,candidateTitle:string):boolean{
  const spotify=casefold(spotifyTitle),candidate=casefold(candidateTitle);
  return ['extended mix','radio mix','radio edit','club mix','original mix']
    .some((marker)=>candidate.includes(marker)&&!spotify.includes(marker));
}
function songDurationSeconds(song:SlskdTagSong):number{
  const duration=Number(song.duration??0);
  return duration>21_600?Math.floor(duration/1000):Math.max(0,Math.floor(duration));
}
export function slskdMediaDurationMatchesSong(
  song:SlskdTagSong,
  mediaSeconds:number,
  toleranceSeconds=10,
  tolerancePercent=15,
):boolean{
  if(mediaSeconds<=0)return true;
  const target=songDurationSeconds(song);
  if(!target)return mediaSeconds<=600;
  const delta=Math.abs(mediaSeconds-target);
  if(delta<=toleranceSeconds)return true;
  const cap=Math.max(45,Math.floor(target*tolerancePercent/100));
  if(mediaSeconds>target+cap)return false;
  if(mediaSeconds<Math.max(20,Math.floor(target*0.5))&&target>=60)return false;
  return delta<=cap;
}
export function slskdMediaDurationMatchesMixVariant(
  song:SlskdTagSong,
  mediaSeconds:number,
  mixTolerancePercent=50,
  normalToleranceSeconds=10,
  normalTolerancePercent=15,
):boolean{
  if(slskdMediaDurationMatchesSong(song,mediaSeconds,normalToleranceSeconds,normalTolerancePercent))return true;
  if(mediaSeconds<=0)return true;
  const target=songDurationSeconds(song);
  if(!target)return mediaSeconds<=600;
  if(mediaSeconds>Math.max(720,Math.floor(target*2.5)))return false;
  if(mediaSeconds>Math.floor(target*1.85)+30)return false;
  if(mediaSeconds<Math.max(20,Math.floor(target*0.35))&&target>=60)return false;
  return Math.abs(mediaSeconds-target)<=Math.max(90,Math.floor(target*mixTolerancePercent/100));
}

export function verifySlskdDownloadedAudioMetadata(params:{
  expected:SlskdTagSong;
  actual:SlskdAudioMetadata;
  fileName?:string;
  toleranceSeconds?:number;
  tolerancePercent?:number;
  mixTolerancePercent?:number;
}):SlskdTagVerificationResult{
  const expected=snapshotSlskdSpotifyMetadata(params.expected);
  const actualTitle=String(params.actual.title??'').trim();
  const duration=Math.max(0,Math.floor(Number(params.actual.duration??0)||0));
  if(duration>0){
    const spotifyTitle=String(expected.spotify_name||expected.name||'');
    const candidateTitle=actualTitle||pathStem(params.fileName??'');
    const mix=slskdCandidateAddsMixVariant(spotifyTitle,candidateTitle);
    const durationOk=mix
      ?slskdMediaDurationMatchesMixVariant(expected,duration,params.mixTolerancePercent??50,params.toleranceSeconds??10,params.tolerancePercent??15)
      :slskdMediaDurationMatchesSong(expected,duration,params.toleranceSeconds??10,params.tolerancePercent??15);
    if(!durationOk)return {matches:false,reason:'duration_mismatch'};
  }
  if(!actualTitle&&!(params.actual.artists?.length))return {matches:true};
  const tagged:SlskdTagSong={
    ...expected,
    name:actualTitle||expected.name,
    artists:params.actual.artists?.length?params.actual.artists:expected.artists,
    library_from_tags:true,
  };
  if(!slskdSpotifyAlignsWithFileTags(tagged)){
    return {matches:false,reason:'tag_mismatch',label:slskdFileTagMismatchLabel(tagged)};
  }
  return {matches:true};
}
function pathStem(fileName:string):string{
  const leaf=fileName.replace(/\\/g,'/').split('/').pop()??fileName;
  return leaf.replace(/\.[^.]+$/,'');
}
