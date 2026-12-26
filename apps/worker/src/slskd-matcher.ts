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
const VERSION_WORDS = ['remix', 'live', 'acoustic', 'instrumental', 'demo', 'unplugged', 'karaoke', 'acapella', 'sped up', 'slowed', 'nightcore', 'reprise', 'orchestral'];
const SPAM_WORDS = ['audiobook', 'audio book', 'audiolibro', 'unabridged', 'abridged', 'narrated by', 'read by', 'full book', 'ebook', 'e-book', 'chapter 1', 'chapter 2', 'chapitre', 'podcast', 'spoken word', 'complete book', ' hour ', ' hours ', ' hrs ', ' part 1 of', ' part 2 of', '1 hour', '2 hour'];
const UNWANTED_VARIANTS = ['karaoke', 'instrumental', 'acapella', 'a cappella', 'cover ', 'cover)', 'tribute', 'guitar lesson', 'sped up', 'slowed', 'reverb', 'nightcore', '8d audio', 'bass boosted', ' remix', '(remix', 'remix)', 'extended', ' clean', 'clean version', ' live', '- live', '(live', 'live)', 'live version', 'live at', 'live from'];
const OTHER_VERSION_WORDS = new Set(['mix', 'edit', 'version', 'dub', 'rework', 'bootleg', 'mashup', 'vip', 'flip', 'live', 'demo', 'session', 'acoustic', 'unplugged', 'cover', 'remix', 'instrumental', 'karaoke']);
const SAME_VERSION_PHRASES = ['original mix', 'album version', 'original version', 'deluxe version', 'expanded version', 'special version', 'explicit version', 'track version', 'remastered', 'remaster'];
const MIX_MARKERS = ['extended mix', 'radio mix', 'radio edit', 'club mix', 'original mix'];
const PATH_PENALTIES = ['unreleased', 'bootleg', 'mixtape', 'discography'];
const DEFAULT_MIN_SCORE = 5;
const STRICT_DURATION_SECONDS = 3;
const VBR_FLOOR_SHARE = 0.85;

function foldAccents(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

function alnum(value: string): string {
  const folded = foldAccents(value.normalize('NFKC')).toLocaleLowerCase();
  const joined = folded.replace(/(?<!\w)(?:and|&|\+)(?!\w)/g, ' ');
  const normalized = joined.replace(/\b(?:pt|part|vol|volume|chapter)\b\.?\s*(iv|iii|ii|i|viii|vii|vi|v|ix|x|\d+)\b/g, (_m, n: string) => ` pt ${({ i: '1', ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10' } as Record<string, string>)[n] ?? n} `);
  return normalized.replace(/[\W_]+/gu, '');
}

function basename(value: string): string {
  return value.replace(/\\/g, '/').split('/').pop() ?? '';
}

function pathSegments(value: string): string[] {
  return value.replace(/\\/g, '/').split('/').slice(0, -1).filter(Boolean);
}

function extension(value: string): string {
  return (basename(value).match(/\.([^.]+)$/)?.[1] ?? '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, '');
}

function coreTitle(value: string): string {
  const primary=value.trim().replace(/\s*[-–—]\s*(?:radio\s+(?:mix|edit)|extended\s+mix|club\s+mix|original\s+mix|clean\s+version|explicit\s+version|remix)\s*$/i,'').trim();
  const head=primary.includes(' - ')?primary.split(' - ',1)[0].trim():primary;
  const credit=/\s*[([]\s*(?:feat\.?|ft\.?|featuring|with|from)\s[^)\]]*[)\]]|\s+(?:feat\.?|ft\.?|featuring)\s.*$/i;
  return head.replace(credit,'').trim()||head;
}
function artistKey(value: string): string {
  return alnum(value.replace(/^\s*the\s+/i, '')) || alnum(value);
}

function artistInPath(artists: string[], path: string): string {
  const flat = alnum(path);
  const keys = artists.slice(0, 3).map(artistKey).filter(Boolean);
  const found = keys.find((key) => flat.includes(key));
  if (found) return found;
  for (const artist of artists.slice(0, 3)) {
    const members = artist.split(/\s*(?:,|&|\+|\band\b)\s*/i).filter(Boolean);
    if (members.length < 2) continue;
    const surnames = members.map((member) => alnum(member.split(/\s+/).pop() ?? ''));
    if (surnames.every((name) => name.length >= 3 && flat.includes(name))) return surnames[0];
  }
  return keys[0] ?? '';
}

function hasUnwantedVariant(song: SlskdSongMetadata, filename: string, allowMix: boolean): boolean {
  if (downtifyOtherVersionWord(song,filename,allowMix)) return true;
  const parts=filename.replace(/\\/g,'/').split('/');
  const haystacks=[basename(filename),...(parts.length>1?[parts.at(-2) ?? '']:[])];
  return haystacks.some((text)=>downtifyRemoteTextUnacceptable(song,text,allowMix));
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
  const album=downtifyAlnum(song.album_name ?? ''), rawTitle=song.name;
  let title=downtifyAlnum(coreTitle(rawTitle));
  const fullTitle=downtifyAlnum(rawTitle), sanitized=downtifyAlnum(filename);
  const baseName=basename(filename), base=downtifyAlnum(baseName), segments=pathSegments(filename);
  const keys=song.artists.slice(0,3).flatMap((artist)=>[...new Set([downtifyArtistKey(artist),downtifyArtistKey(downtifyPlainName(artist))])]).filter(Boolean);
  const artist=keys.find((key)=>sanitized.includes(key))
    ?? song.artists.slice(0,3).map((value)=>downtifyDuoSurname(value,sanitized)).find(Boolean)
    ?? keys[0] ?? '';
  if(!artist&&!title&&!fullTitle) return null;
  const bare=downtifyAlnum(downtifyBareTitle(rawTitle));
  let titleOk=Boolean(title&&downtifyTitleInBasename(filename,title));
  if(!titleOk&&fullTitle&&fullTitle!==title) titleOk=downtifyTitleInBasename(filename,fullTitle);
  if(!titleOk&&bare&&downtifyTitleInBasename(filename,bare)){titleOk=true;title=bare;}
  else if(!titleOk&&downtifyCensoredTitleIn(coreTitle(rawTitle),base)){titleOk=true;title='';}
  if((title||fullTitle)&&!titleOk) return null;
  if(downtifyHasMissingVersionWord(song,filename)) return null;
  const artistInLeaf=Boolean(artist&&base.includes(artist));
  const artistInPath=Boolean(artist&&segments.some((part)=>downtifyAlnum(part).includes(artist)));
  if(artist&&!artistInLeaf&&!artistInPath) return null;

  const length=parseLength(file.length??file.duration), target=durationSeconds(song);
  if(title.length<5){
    if(!(target&&length&&Math.abs(target-length)<=STRICT_DURATION_SECONDS)) return null;
  } else if(target&&length&&!durationMatches(song,length,settings,mix)) return null;

  let score=0; const reasons:string[]=[];
  if(artist&&(base.startsWith(artist)||base.startsWith(`the${artist}`))){score+=3;reasons.push('artist_prefix');}
  else if(artist&&base.includes(artist)){score+=1;reasons.push('artist');}
  else if(artist&&sanitized.includes(artist)){score+=2;reasons.push('artist_in_path');}
  if(title&&downtifyTitleInBasename(filename,title)){
    score+=2;reasons.push('title');
    const artistPos=artist?base.indexOf(artist):-1,titlePos=base.indexOf(title);
    if(artistPos>=0&&artistPos<titlePos){score+=2;reasons.push('artist_before_title');}
  } else if(fullTitle&&fullTitle!==title&&downtifyTitleInBasename(filename,fullTitle)){score+=2;reasons.push('title_full');}
  else if(title&&sanitized.includes(title)){score+=2;reasons.push('title_in_path');}
  for(const segment of segments){
    const value=downtifyAlnum(segment);
    if(artist&&title&&value.includes(artist)&&value.includes(title)){score+=2;reasons.push('folder_segment');break;}
    if(album&&value.includes(album)){score+=1;reasons.push('album_folder');break;}
  }
  if(target&&length){
    const delta=Math.abs(target-length), strict=Math.min(STRICT_DURATION_SECONDS,Number(settings.duration_tolerance_seconds)||10);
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

export function selectSlskdDownloadCandidates(
  ranked: SlskdCandidate[],
  settings: SlskdMatchSettings = {},
): SlskdCandidate[] {
  const rawExtensions = settings.extensions?.length ? settings.extensions : ['mp3', 'flac'];
  const extensions = [...new Set(rawExtensions.map((value) => value.trim().toLowerCase().replace(/^\./, '')).filter(Boolean))];
  const avoid = new Set((settings.avoid_formats ?? []).map((value) => value.trim().toLowerCase().replace(/^\./, '')).filter(Boolean));
  const whitelist = Boolean(settings.extensions_whitelist);
  const candidates = ranked.filter((row) => {
    const ext = extension(row.filename);
    return !avoid.has(ext) && (!whitelist || extensions.includes(ext));
  });
  const advanced = Boolean(settings.advanced);
  const unknown = advanced ? (settings.unknown_bitrate ?? 'auto') : 'auto';
  const floors = advanced ? settings.format_min_bitrate ?? {} : {};
  const maxBitrate = advanced ? Math.max(0, Number(settings.max_bitrate) || 0) : 0;
  const minBitrate = Math.max(0, Number(settings.min_bitrate) || 0);
  const preferBitrate = advanced && Boolean(settings.prefer_bitrate);
  const strict = Boolean(settings.strict_format_priority);
  const maxFiles = Math.max(1, Math.min(50, Number(settings.download_attempts) || 5));
  const bitrateOf = (row: SlskdCandidate) => Math.max(0, Number(row.bitRate ?? row.bitrate ?? 0));
  const passes = (row: SlskdCandidate) => {
    const bitrate = bitrateOf(row);
    const ext = extension(row.filename);
    if (maxBitrate && bitrate > maxBitrate) return false;
    if (strict && ext === 'flac') return true;
    const floor = Math.max(0, Number(floors[ext]) || minBitrate);
    if (!bitrate) {
      if (unknown === 'allow') return true;
      if (unknown === 'reject') return false;
      return !(strict && floor);
    }
    return row.isVariableBitRate && floor ? bitrate >= floor * VBR_FLOOR_SHARE : bitrate >= floor;
  };
  const rankKey = (a: SlskdCandidate, b: SlskdCandidate) => preferBitrate
    ? bitrateOf(b) - bitrateOf(a) || b.match_score - a.match_score
    : b.match_score - a.match_score || bitrateOf(b) - bitrateOf(a);
  if (strict) {
    const selected: SlskdCandidate[] = [];
    const tiers = extensions.map((ext) => candidates.filter((row) => extension(row.filename) === ext));
    if (!whitelist) tiers.push(candidates.filter((row) => !extensions.includes(extension(row.filename))));
    for (const tier of tiers) selected.push(...tier.filter(passes).sort(rankKey).slice(0, maxFiles));
    return selected;
  }
  const sorted = [...candidates].sort(rankKey);
  const groups = new Map<number, SlskdCandidate[]>();
  for (const row of sorted) {
    const key = preferBitrate ? bitrateOf(row) : row.match_score;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const selected: SlskdCandidate[] = [];
  for (const key of [...groups.keys()].sort((a, b) => b - a)) {
    const bucket = groups.get(key) ?? [];
    for (const ext of extensions) {
      for (const row of bucket) {
        if (extension(row.filename) === ext && passes(row)) {
          selected.push(row);
          if (selected.length >= maxFiles) return selected;
        }
      }
    }
    for (const row of bucket) {
      if (!selected.includes(row) && passes(row)) {
        selected.push(row);
        if (selected.length >= maxFiles) return selected;
      }
    }
  }
  return selected;
}

export function slskdMinimumMatchScore(settings: SlskdMatchSettings = {}): number {
  const value = Number(settings.match_min_score) || DEFAULT_MIN_SCORE;
  return Math.max(0, Math.floor(value));
}
