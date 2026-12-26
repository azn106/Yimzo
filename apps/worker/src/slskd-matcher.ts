import type { SlskdSearchFile, SlskdSearchResponseGroup } from './slskd-client.js';

export interface SlskdSongMetadata {
  name: string;
  artists: string[];
  album_name?: string | null;
  duration?: number | null;
}

export interface SlskdCandidate extends SlskdSearchFile {
  username: string;
  filename: string;
  match_score: number;
  match_reasons: string[];
}

export interface SlskdMatchSettings {
  match_min_score?: number;
  duration_tolerance_seconds?: number;
  duration_tolerance_percent?: number;
  mix_duration_tolerance_percent?: number;
  extensions?: string[];
  avoid_formats?: string[];
  extensions_whitelist?: boolean;
  min_bitrate?: number;
  max_bitrate?: number;
  strict_format_priority?: boolean;
  download_attempts?: number;
  advanced?: boolean;
  unknown_bitrate?: 'auto' | 'allow' | 'reject';
  format_min_bitrate?: Record<string, number>;
  prefer_bitrate?: boolean;
}

const AUDIO_EXTENSIONS = new Set(['mp3', 'flac', 'm4a', 'ogg', 'opus']);
const OTHER_VERSION_WORDS = new Set(['mix','edit','version','dub','rework','bootleg','mashup','vip','flip','live','demo','session','acoustic','unplugged','cover','remix','instrumental','karaoke']);
const SPAM_WORDS = ['audiobook','audio book','audiolibro','unabridged','abridged','narrated by','read by','full book','ebook','e-book','chapter 1','chapter 2','chapitre','podcast','spoken word','complete book',' hour ',' hours ',' hrs ',' part 1 of',' part 2 of','1 hour','2 hour'];
const UNWANTED_VARIANTS = ['karaoke','instrumental','acapella','a cappella','cover ','cover)','tribute','guitar lesson','sped up','slowed','reverb','nightcore','8d audio','bass boosted',' remix','(remix','remix)','extended',' clean','clean version',' live','- live','(live','live)','live version','live at','live from'];
const SAME_VERSION_PHRASES = ['original mix','album version','original version','deluxe version','expanded version','special version','explicit version','track version','remastered','remaster'];
const MIX_MARKERS = ['extended mix','radio mix','radio edit','club mix','original mix'];
const PATH_PENALTIES = ['unreleased','bootleg','mixtape','discography'];
const VERSION_WORDS = ['remix','live','acoustic','instrumental','demo','unplugged','karaoke','acapella','a cappella','sped up','slowed','nightcore','reprise','orchestral'];
const DEFAULT_MIN_SCORE = 5;
const STRICT_DURATION_SECONDS = 3;
const VBR_FLOOR_SHARE = 0.85;
const ROMAN: Record<string,string> = {i:'1',ii:'2',iii:'3',iv:'4',v:'5',vi:'6',vii:'7',viii:'8',ix:'9',x:'10'};

function foldAccents(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g,'');
}
function normalizeSearchText(value: string): string {
  return value.normalize('NFKC').replace(/['’\`]/g,'').replace(/\s+/g,' ').trim();
}
function alnum(value: string): string {
  const folded=foldAccents(normalizeSearchText(value)).toLocaleLowerCase();
  const joined=folded.replace(/(?:^|[^\p{L}\p{N}_])(?:and|&|\+)(?=$|[^\p{L}\p{N}_])/gu,' ');
  const numbered=joined.replace(/\b(?:pt|part|vol|volume|chapter)\b\.?\s*([ivx]+|\d+)\b/gi,(_m,n:string)=>` pt ${ROMAN[n.toLocaleLowerCase()]??n} `);
  return numbered.replace(/[^\p{L}\p{N}]+/gu,'');
}
function plainName(value: string): string {
  return foldAccents(String(value??'')).replace(/-/g,' ').split(/\s+/).map((raw)=>
    raw.replace(/(?<=[^\W\d_])!(?=[^\W\d_])/gu,'i')
      .replace(/(?<=[^\W\d_])@(?=[^\W\d_])/gu,'a')
      .replace(/\$(?=[^\W\d_])|(?<=[^\W\d_])\$/gu,'s')
      .replace(/[^\p{L}\p{N}_]+/gu,'')
  ).filter(Boolean).join(' ');
}
function basename(value: string): string {
  return value.replace(/\\/g,'/').split('/').pop()??'';
}
function pathSegments(value: string): string[] {
  return value.replace(/\\/g,'/').split('/').slice(0,-1).filter(Boolean);
}
function extension(value: string): string {
  return (basename(value).match(/\.([^.]+)$/)?.[1]??'').toLocaleLowerCase().replace(/[^a-z0-9]+/g,'');
}
function coreTitle(value: string): string {
  const primary=value.trim().replace(/\s*[-–—]\s*(?:radio\s+(?:mix|edit)|extended\s+mix|club\s+mix|original\s+mix|clean\s+version|explicit\s+version|remix)\s*$/i,'').trim();
  const head=primary.includes(' - ')?primary.split(' - ',1)[0].trim():primary;
  const credit=/\s*[([]\s*(?:feat\.?|ft\.?|featuring|with|from)\s[^)\]]*[)\]]|\s+(?:feat\.?|ft\.?|featuring)\s.*$/i;
  return head.replace(credit,'').trim()||head;
}
function titleInBasename(filename: string,title: string): boolean {
  if(!title)return true;
  const base=basename(filename),baseAlnum=alnum(base);
  if(title===baseAlnum)return true;
  const folded=foldAccents(normalizeSearchText(base)).toLocaleLowerCase();
  const tokens=folded.split(/[\W_]+/u).map(alnum).filter(Boolean);
  if(tokens.includes(title))return true;
  if(title.length>=6&&baseAlnum.includes(title))return true;
  const joined=tokens.join(''),starts=new Set<number>(),ends=new Set<number>();
  let pos=0;for(const token of tokens){starts.add(pos);pos+=token.length;ends.add(pos);}
  let at=joined.indexOf(title);
  while(at>=0){if(starts.has(at)&&ends.has(at+title.length))return true;at=joined.indexOf(title,at+1);}
  return false;
}
function censoredTitleIn(title: string,base: string): boolean {
  if(!/[^\W\d_]\*/u.test(title))return false;
  const pieces=title.split(/\*+/).map(alnum);
  if(!pieces.some(Boolean))return false;
  const escaped=pieces.map((part)=>part.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('[\\p{L}\\p{N}_]{0,4}');
  return new RegExp(escaped,'u').test(base);
}
function bareTitle(value: string): string {
  const core=coreTitle(value),parts=core.match(/\s*[([][^)\]]*[)\]]/g)??[];
  if(!parts.length||parts.some((part)=>VERSION_WORDS.some((word)=>new RegExp(`\\b${word}\\b`,'i').test(part))||/version|mix|edit/i.test(part)))return '';
  return core.replace(/\s*[([][^)\]]*[)\]]/g,'').trim();
}
function artistKey(value: string): string {
  const name=value.replace(/^\s*the\s+/i,'');
  return alnum(name)||alnum(value);
}
function duoSurnamesIn(artist: string,path: string): string {
  const members=artist.split(/\s*(?:,|&|\+|\band\b)\s*/i).filter(Boolean);
  if(members.length<2)return '';
  const surnames=members.map((member)=>alnum(member.split(/\s+/).pop()??''));
  return surnames.every((name)=>name.length>=3&&path.includes(name))?surnames[0]:'';
}
function plainWords(value: string): string[] {
  return foldAccents(String(value??'')).toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}
function removePhrases(words: string[],phrases: string[]): string[] {
  let value=` ${words.join(' ')} `;
  for(const phrase of phrases)while(value.includes(` ${phrase} `))value=value.replace(` ${phrase} `,' ');
  return value.trim().split(/\s+/).filter(Boolean);
}
function otherVersionWord(song: SlskdSongMetadata,filename: string,allowMix: boolean): boolean {
  const parts=filename.replace(/\\/g,'/').split('/');
  const leaf=(parts.at(-1)??'').replace(/\.[^.]+$/,''),folder=parts.length>1?parts.at(-2)??'':'';
  const own=new Set([...plainWords(song.name),...plainWords(song.album_name??''),...song.artists.flatMap((artist)=>plainWords(artist))]);
  const same=[...SAME_VERSION_PHRASES,...(allowMix?MIX_MARKERS:[])];
  const words=[...removePhrases(plainWords(folder),same).filter((word)=>word!=='version'),...removePhrases(plainWords(leaf),same)];
  return words.some((word)=>OTHER_VERSION_WORDS.has(word)&&!own.has(word));
}
function remoteTextUnacceptable(song: SlskdSongMetadata,text: string,allowMix: boolean): boolean {
  const lower=text.toLocaleLowerCase(),songTitle=`${song.name} ${song.album_name??''}`.toLocaleLowerCase();
  if(SPAM_WORDS.some((word)=>lower.includes(word)&&!songTitle.includes(word)))return true;
  const blob=`${song.name} ${song.album_name??''} ${song.artists.join(' ')}`.toLocaleLowerCase();
  const skipExtended=allowMix&&MIX_MARKERS.some((marker)=>lower.includes(marker)&&!songTitle.includes(marker));
  const spaced=(value:string)=>` ${value.split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ')} `;
  return UNWANTED_VARIANTS.some((word)=>!(skipExtended&&word==='extended')&&lower.includes(word)&&!blob.includes(word)&&!spaced(blob).includes(spaced(word)));
}
function hasMissingVersionWord(song: SlskdSongMetadata,filename: string): boolean {
  const words=(value:string)=>VERSION_WORDS.filter((word)=>new RegExp(`\\b${word}\\b`,'i').test(foldAccents(value).toLocaleLowerCase()));
  const title=words(song.name),album=words(song.album_name??'');
  const wanted=[...title.filter((word)=>!album.includes(word)),...album.filter((word)=>title.includes(word))];
  const path=` ${foldAccents(filename).toLocaleLowerCase().split(/[\W_]+/u).join(' ')} `;
  return wanted.some((word)=>!path.includes(` ${word} `));
}
function hasUnwantedVariant(song: SlskdSongMetadata,filename: string,allowMix: boolean): boolean {
  if(otherVersionWord(song,filename,allowMix))return true;
  const parts=filename.replace(/\\/g,'/').split('/');
  const haystacks=[basename(filename),...(parts.length>1?[parts.at(-2)??'']:[])];
  return haystacks.some((text)=>remoteTextUnacceptable(song,text,allowMix));
}

function durationSeconds(song: SlskdSongMetadata): number {')).join('\\w{0,4}');
  return new RegExp(escaped,'u').test(base);
}
function downtifyOtherVersionWord(song: SlskdSongMetadata, filename: string, allowMix: boolean): boolean {
  const parts=filename.replace(/\\/g,'/').split('/');
  const leaf=(parts.at(-1) ?? '').replace(/\.[^.]+$/,'');
  const folder=parts.length>1 ? parts.at(-2) ?? '' : '';
  const own=new Set([...downtifyPlainWords(song.name),...downtifyPlainWords(song.album_name ?? ''),...song.artists.flatMap(downtifyPlainWords)]);
  const same=[...DOWNTIFY_SAME_PHRASES,...(allowMix?DOWNTIFY_MIX_MARKERS:[])];
  const words=[...downtifyRemovePhrases(downtifyPlainWords(folder),same).filter((w)=>w!=='version'),...downtifyRemovePhrases(downtifyPlainWords(leaf),same)];
  return words.some((word)=>OTHER_VERSION_WORDS.has(word)&&!own.has(word));
}
function downtifyRemoteTextUnacceptable(song: SlskdSongMetadata, text: string, allowMix: boolean): boolean {
  const spam= ['audiobook','audio book','audiolibro','unabridged','abridged','narrated by','read by','full book','ebook','e-book','chapter 1','chapter 2','chapitre','podcast','spoken word','complete book',' hour ',' hours ',' hrs ',' part 1 of',' part 2 of','1 hour','2 hour'];
  const variants=['karaoke','instrumental','acapella','a cappella','cover ','cover)','tribute','guitar lesson','sped up','slowed','reverb','nightcore','8d audio','bass boosted',' remix','(remix','remix)','extended',' clean','clean version',' live','- live','(live','live)','live version','live at','live from'];
  const lower=text.toLocaleLowerCase(), songText=song.name.toLocaleLowerCase();
  if (spam.some((word)=>lower.includes(word)&&!songText.includes(word))) return true;
  const songBlob=`${song.name} ${song.artists.join(' ')}`.toLocaleLowerCase();
  const skipExtended=allowMix&&DOWNTIFY_MIX_MARKERS.some((marker)=>lower.includes(marker)&&!songText.includes(marker));
  const spaced=(value:string)=>` ${value.split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ')} `;
  return variants.some((word)=>!(skipExtended&&word==='extended')&&lower.includes(word)&&!songBlob.includes(word)&&!spaced(songBlob).includes(spaced(word)));
}
function downtifyHasMissingVersionWord(song: SlskdSongMetadata, filename: string): boolean {
  const get=(value:string)=>DOWNTIFY_VERSION_WORDS.filter((word)=>new RegExp(`\\b${word}\\b`,'i').test(foldAccents(value).toLocaleLowerCase()));
  const title=get(song.name), album=get(song.album_name ?? '');
  const wanted=[...title.filter((word)=>!album.includes(word)),...album.filter((word)=>title.includes(word))];
  const path=` ${foldAccents(filename).toLocaleLowerCase().split(/[\W_]+/u).join(' ')} `;
  return wanted.some((word)=>!path.includes(` ${word} `));
}

function durationSeconds(song: SlskdSongMetadata): number {
  const duration = Number(song.duration ?? 0);
  return duration > 21_600 ? Math.floor(duration / 1000) : Math.max(0, Math.floor(duration));
}

function parseLength(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.floor(value);
  const text = String(value ?? '').trim();
  if (/^\d+$/.test(text)) return Number(text);
  const parts = text.split(':').map(Number);
  if (parts.some((part) => !Number.isFinite(part))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function durationMatches(song: SlskdSongMetadata, length: number, settings: SlskdMatchSettings, mix: boolean): boolean {
  if (length <= 0) return true;
  const target = durationSeconds(song);
  if (!target) return length <= 600;
  const seconds = Math.min(120, Math.max(1, Number(settings.duration_tolerance_seconds) || 10));
  const percent = Math.min(100, Math.max(1, Number(settings.duration_tolerance_percent) || 15));
  const delta = Math.abs(length - target);
  if (delta <= seconds) return true;
  const cap = Math.max(45, Math.floor(target * percent / 100));
  if (!mix) {
    if (length > target + cap) return false;
    if (length < Math.max(20, Math.floor(target * 0.5)) && target >= 60) return false;
    return delta <= cap;
  }
  const mixPercent = Math.min(200, Math.max(1, Number(settings.mix_duration_tolerance_percent) || 50));
  if (length > Math.max(720, Math.floor(target * 2.5))) return false;
  if (length > Math.floor(target * 1.85) + 30) return false;
  if (length < Math.max(20, Math.floor(target * 0.35)) && target >= 60) return false;
  return delta <= Math.max(90, Math.floor(target * mixPercent / 100));
}

function locked(file: SlskdSearchFile): boolean {
  return file.isLocked === true || file.IsLocked === true;
}

function fileName(file: SlskdSearchFile): string {
  return String(file.filename ?? file.fileName ?? file.path ?? file.fullPath ?? '').trim();
}

function scoreCandidate(
  song: SlskdSongMetadata,
  filename: string,
  file: SlskdSearchFile,
  settings: SlskdMatchSettings,
  mix: boolean,
): { score: number; reasons: string[] } | null {
  const album=alnum(song.album_name??''),rawTitle=song.name;
  let title=alnum(coreTitle(rawTitle));
  const fullTitle=alnum(rawTitle),sanitized=alnum(filename);
  const base=alnum(basename(filename)),segments=pathSegments(filename);
  const keys=song.artists.slice(0,3).flatMap((artist)=>[...new Set([artistKey(artist),artistKey(plainName(artist))])]).filter(Boolean);
  const artist=keys.find((key)=>sanitized.includes(key))
    ?? song.artists.slice(0,3).map((value)=>duoSurnamesIn(value,sanitized)).find(Boolean)
    ?? keys[0] ?? '';
  if(!artist&&!title&&!fullTitle)return null;
  const bare=alnum(bareTitle(rawTitle));
  let titleOk=Boolean(title&&titleInBasename(filename,title));
  if(!titleOk&&fullTitle&&fullTitle!==title)titleOk=titleInBasename(filename,fullTitle);
  if(!titleOk&&bare&&titleInBasename(filename,bare)){titleOk=true;title=bare;}
  else if(!titleOk&&censoredTitleIn(coreTitle(rawTitle),base)){titleOk=true;title='';}
  if((title||fullTitle)&&!titleOk)return null;
  if(hasMissingVersionWord(song,filename))return null;
  const artistInLeaf=Boolean(artist&&base.includes(artist));
  const artistInPath=Boolean(artist&&segments.some((part)=>alnum(part).includes(artist)));
  if(artist&&!artistInLeaf&&!artistInPath)return null;

  const length=parseLength(file.length??file.duration),target=durationSeconds(song);
  if(title.length<5){
    if(!(target&&length&&Math.abs(target-length)<=STRICT_DURATION_SECONDS))return null;
  } else if(target&&length&&!durationMatches(song,length,settings,mix))return null;

  let score=0;const reasons:string[]=[];
  if(artist&&(base.startsWith(artist)||base.startsWith(`the${artist}`))){score+=3;reasons.push('artist_prefix');}
  else if(artist&&base.includes(artist)){score+=1;reasons.push('artist');}
  else if(artist&&sanitized.includes(artist)){score+=2;reasons.push('artist_in_path');}
  if(title&&titleInBasename(filename,title)){
    score+=2;reasons.push('title');
    const artistPos=artist?base.indexOf(artist):-1,titlePos=base.indexOf(title);
    if(artistPos>=0&&artistPos<titlePos){score+=2;reasons.push('artist_before_title');}
  } else if(fullTitle&&fullTitle!==title&&titleInBasename(filename,fullTitle)){score+=2;reasons.push('title_full');}
  else if(title&&sanitized.includes(title)){score+=2;reasons.push('title_in_path');}
  for(const segment of segments){
    const value=alnum(segment);
    if(artist&&title&&value.includes(artist)&&value.includes(title)){score+=2;reasons.push('folder_segment');break;}
    if(album&&value.includes(album)){score+=1;reasons.push('album_folder');break;}
  }
  if(target&&length){
    const delta=Math.abs(target-length),strict=Math.min(STRICT_DURATION_SECONDS,Number(settings.duration_tolerance_seconds)||10);
    if(delta<=strict){score+=3;reasons.push('duration_3s');}
    else if(delta<=(Number(settings.duration_tolerance_seconds)||10)){score+=1;reasons.push('duration_10s');}
  }
  if(album&&sanitized.includes(album)){score+=1;reasons.push('album');}
  if(title&&!base.includes(title)&&PATH_PENALTIES.some((word)=>filename.toLocaleLowerCase().includes(word))){score-=1;reasons.push('path_penalty');}
  const bitrate=Number(file.bitRate??file.bitrate??0);
  if(bitrate>=320){score+=1;reasons.push('bitrate_320');}
  else if(bitrate>=192){score+=1;reasons.push('bitrate_192');}
  return {score,reasons};
}

export function rankSlskdCandidates(
  song: SlskdSongMetadata,
  responses: SlskdSearchResponseGroup[],
  settings: SlskdMatchSettings = {},
  options: { includeBusy?: boolean; allowMixVariants?: boolean } = {},
): SlskdCandidate[] {
  const ranked: SlskdCandidate[] = [];
  for (const response of responses) {
    if (Number(response.fileCount ?? 0) <= 0) continue;
    if (!options.includeBusy && response.hasFreeUploadSlot !== true) continue;
    const username = String(response.username ?? response.userName ?? '').trim();
    if (!username) continue;
    const lockedNames = new Set((response.lockedFiles ?? []).map(fileName).filter(Boolean).map((name) => name.toLocaleLowerCase()));
    for (const file of response.files ?? []) {
      const filename = fileName(file);
      if (!filename || locked(file) || lockedNames.has(filename.toLocaleLowerCase())) continue;
      const ext = extension(filename);
      if (ext && !AUDIO_EXTENSIONS.has(ext)) continue;
      if (hasUnwantedVariant(song, filename, Boolean(options.allowMixVariants))) continue;
      const scored = scoreCandidate(song, filename, file, settings, Boolean(options.allowMixVariants));
      if (!scored) continue;
      ranked.push({ ...file, username, filename, match_score: scored.score, match_reasons: scored.reasons });
    }
  }
  return ranked.sort((a, b) => b.match_score - a.match_score || Number(b.bitRate ?? b.bitrate ?? 0) - Number(a.bitRate ?? a.bitrate ?? 0));
}

const FORMAT_EXTENSIONS: Record<string,string[]> = {
  flac:['flac'],wav:['wav'],aiff:['aiff','aif'],ape:['ape'],wv:['wv'],
  m4a:['m4a','mp4','aac'],ogg:['ogg','oga'],opus:['opus'],
};
const FORMAT_OF_EXTENSION: Record<string,string> = Object.fromEntries(
  Object.entries(FORMAT_EXTENSIONS).flatMap(([format,extensions])=>extensions.map((ext)=>[ext,format])),
);
function bitrateValue(value: unknown): number {
  const parsed=Number.parseInt(String(value??''),10);
  return Number.isFinite(parsed)?Math.min(10000,Math.max(0,parsed)):0;
}
export function selectSlskdDownloadCandidates(
  ranked: SlskdCandidate[],
  settings: SlskdMatchSettings = {},
): SlskdCandidate[] {
  const rawExtensions=settings.extensions?.length?settings.extensions:['mp3','flac'];
  const extensions=[...new Set(rawExtensions.map((value)=>value.trim().toLowerCase().replace(/^\./,'')).filter(Boolean))];
  const avoidedFormats=new Set((settings.avoid_formats??[]).map((value)=>value.trim().toLowerCase().replace(/^\./,'')).map((value)=>FORMAT_OF_EXTENSION[value]??value));
  const avoid=new Set([...avoidedFormats].flatMap((format)=>FORMAT_EXTENSIONS[format]??[]));
  const whitelist=Boolean(settings.extensions_whitelist);
  const candidates=ranked.filter((row)=>{
    const ext=extension(row.filename);
    return !avoid.has(ext)&&(!whitelist||extensions.includes(ext));
  });
  const advanced=Boolean(settings.advanced);
  const rawUnknown=settings.unknown_bitrate??'auto';
  const unknown=advanced&&['auto','allow','reject'].includes(rawUnknown)?rawUnknown:'auto';
  const floors:Record<string,number>={};
  if(advanced&&settings.format_min_bitrate){
    for(const [rawExt,value] of Object.entries(settings.format_min_bitrate)){
      const ext=rawExt.trim().toLowerCase().replace(/^\./,'');
      if(ext)floors[ext]=bitrateValue(value);
    }
  }
  const maxBitrate=advanced?bitrateValue(settings.max_bitrate):0;
  const minBitrate=Math.max(0,Math.trunc(Number(settings.min_bitrate)||0));
  const preferBitrate=advanced&&Boolean(settings.prefer_bitrate);
  const strict=Boolean(settings.strict_format_priority);
  const maxFiles=Math.max(1,Math.trunc(Number(settings.download_attempts)||5));
  const bitrateOf=(row:SlskdCandidate)=>Math.max(0,Math.trunc(Number(row.bitRate??row.bitrate??0)||0));
  const passes=(row:SlskdCandidate)=>{
    const bitrate=bitrateOf(row),ext=extension(row.filename);
    if(maxBitrate&&bitrate>maxBitrate)return false;
    if(strict&&ext==='flac')return true;
    const floor=Object.prototype.hasOwnProperty.call(floors,ext)?floors[ext]:minBitrate;
    if(!bitrate){
      if(unknown==='allow')return true;
      if(unknown==='reject')return false;
      return !(strict&&floor);
    }
    return row.isVariableBitRate&&floor?bitrate>=floor*VBR_FLOOR_SHARE:bitrate>=floor;
  };
  const rankKey=(a:SlskdCandidate,b:SlskdCandidate)=>preferBitrate
    ?bitrateOf(b)-bitrateOf(a)||b.match_score-a.match_score
    :b.match_score-a.match_score||bitrateOf(b)-bitrateOf(a);
  if(strict){
    const selected:SlskdCandidate[]=[];
    const tiers=extensions.map((ext)=>candidates.filter((row)=>extension(row.filename)===ext));
    if(!whitelist)tiers.push(candidates.filter((row)=>!extensions.includes(extension(row.filename))));
    for(const tier of tiers)selected.push(...tier.filter(passes).sort(rankKey).slice(0,maxFiles));
    return selected;
  }
  const sorted=[...candidates].sort(rankKey);
  const groups=new Map<number,SlskdCandidate[]>();
  for(const row of sorted){
    const key=preferBitrate?bitrateOf(row):row.match_score;
    groups.set(key,[...(groups.get(key)??[]),row]);
  }
  const selected:SlskdCandidate[]=[];
  for(const key of [...groups.keys()].sort((a,b)=>b-a)){
    const bucket=groups.get(key)??[];
    for(const ext of extensions){
      for(const row of bucket){
        if(extension(row.filename)!==ext||!passes(row))continue;
        selected.push(row);
        if(selected.length>=maxFiles)return selected;
      }
    }
    for(const row of bucket){
      if(selected.includes(row)||!passes(row))continue;
      selected.push(row);
      if(selected.length>=maxFiles)return selected;
    }
  }
  return selected;
}

export function slskdMinimumMatchScore(settings: SlskdMatchSettings = {}): number {
  const value = Number(settings.match_min_score) || DEFAULT_MIN_SCORE;
  return Math.max(0, Math.floor(value));
}
