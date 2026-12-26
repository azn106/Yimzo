import { readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { SlskdTransferFile } from './slskd-client.js';
import { rememberSlskdFailure, type SlskdFailureKind } from './slskd-failure-memory.js';

const AUDIO_EXTENSIONS = new Set(['mp3','flac','m4a','ogg','opus']);
const DISK_SCAN_MAX_SIZE_SHARE = 1.05;

export interface SlskdTransferLookupPort {
  findTransfer(username: string, filename: string, signal?: AbortSignal): Promise<SlskdTransferFile | null>;
  cancelDownload?(username: string, transferId: string, signal?: AbortSignal): Promise<void>;
}

export interface SlskdTransferWaitSettings {
  poll_interval_seconds?: number;
  poll_max_attempts?: number;
  queued_timeout_seconds?: number;
}

export interface SlskdTransferProgress {
  (percent: number, message: string, source?: string): void;
}

export interface FindSlskdFileOptions {
  roots: string[];
  songTitle: string;
  soulseekFilename: string;
  remoteRoots?: string[];
  username?: string;
  expectedSize?: number;
  extensions?: string[];
  deepScan?: boolean;
  skip?: (filePath: string) => boolean;
}

export interface WaitForSlskdFileOptions extends FindSlskdFileOptions {
  client: SlskdTransferLookupPort;
  settings?: SlskdTransferWaitSettings;
  deadline?: number;
  signal?: AbortSignal;
  onProgress?: SlskdTransferProgress;
  now?: () => number;
}

function numberValue(value: unknown): number {
  const parsed=Number(value??0);
  return Number.isFinite(parsed)?Math.max(0,Math.floor(parsed)):0;
}

function normalizeRemotePath(value: string): string {
  return value.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
}

function relativeRemoteFilename(filename: string, remoteRoots: string[] = []): string {
  const normalized = normalizeRemotePath(filename);
  const roots = remoteRoots.map(normalizeRemotePath).filter(Boolean).sort((a, b) => b.length - a.length);
  const matchingRoot = roots.find((root) => normalized === root || normalized.startsWith(root + '/'));
  return matchingRoot ? normalized.slice(matchingRoot.length).replace(/^\/+/, '') : normalized;
}

function parsePath(filename: string): { basename: string; parentSegments: string[] } {
  const normalized=filename.replace(/\\/g,'/');
  const parts=normalized.split('/').filter(Boolean);
  return { basename: parts.at(-1)??'', parentSegments: parts.slice(0,-1) };
}

function extension(filename: string): string {
  return path.posix.extname(filename.replace(/\\/g,'/')).toLowerCase().replace(/^\./,'');
}

function normalizeToken(value: string,replaceUnderscores=false): string {
  const source=replaceUnderscores?value.replace(/_/g,' '):value;
  return source.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').toLocaleLowerCase().replace(/ß/g,'ss').replace(/ς/g,'σ').trim();
}

function diskComplete(size: number,expectedSize: number): boolean {
  if(expectedSize>0)return size>=Math.floor(expectedSize*0.95);
  return size>50_000;
}

function renamedPattern(basename: string): RegExp {
  const parsed=path.parse(basename);
  const escape=(value:string)=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  return new RegExp(`^${escape(parsed.name)}_\\d+${escape(parsed.ext)}$`);
}

async function safeCandidate(root: string,segments: string[]): Promise<string|null> {
  const rootAbsolute=path.resolve(root);
  const candidate=path.resolve(rootAbsolute,...segments);
  if(candidate!==rootAbsolute&&!candidate.startsWith(rootAbsolute+path.sep))return null;
  try {
    const [realRoot,realCandidate]=await Promise.all([realpath(rootAbsolute),realpath(candidate)]);
    if(realCandidate!==realRoot&&!realCandidate.startsWith(realRoot+path.sep))return null;
    const info=await stat(realCandidate);
    return info.isFile()?realCandidate:null;
  } catch {
    return null;
  }
}

async function safeDirectory(root: string,segments: string[]): Promise<string|null> {
  const rootAbsolute=path.resolve(root);
  const candidate=path.resolve(rootAbsolute,...segments);
  if(candidate!==rootAbsolute&&!candidate.startsWith(rootAbsolute+path.sep))return null;
  try{
    const [realRoot,realCandidate]=await Promise.all([realpath(rootAbsolute),realpath(candidate)]);
    if(realCandidate!==realRoot&&!realCandidate.startsWith(realRoot+path.sep))return null;
    return (await stat(realCandidate)).isDirectory()?realCandidate:null;
  }catch{return null;}
}

async function newestFile(paths: string[],minSize: number,skip?: (filePath:string)=>boolean): Promise<string|null> {
  let best:string|null=null,bestMtime=0;
  for(const candidate of paths){
    try{
      const info=await stat(candidate);
      if(!info.isFile()||info.size<minSize||(skip&&skip(candidate)))continue;
      if(info.mtimeMs>=bestMtime){best=candidate;bestMtime=info.mtimeMs;}
    }catch{/* a disappearing or unreadable peer file is not a candidate */}
  }
  return best;
}

async function firstFile(paths: string[],minSize: number,skip?: (filePath:string)=>boolean): Promise<string|null> {
  for(const candidate of paths){
    try{
      const info=await stat(candidate);
      if(info.isFile()&&info.size>=minSize&&!(skip&&skip(candidate)))return candidate;
    }catch{/* a disappearing or unreadable peer file is not a candidate */}
  }
  return null;
}

async function walkFiles(root: string): Promise<string[]> {
  const found:string[]=[];
  const pending=[root];
  while(pending.length){
    const directory=pending.pop()!;
    let entries;
    try{entries=await readdir(directory,{withFileTypes:true});}catch{continue;}
    for(const entry of entries){
      const full=path.join(directory,entry.name);
      if(entry.isDirectory())pending.push(full);
      else if(entry.isFile())found.push(full);
    }
  }
  return found;
}

/**
 * Search only explicitly configured local roots. Remote slskd directory hints
 * are deliberately not accepted here: the caller must first validate the
 * worker's actual shared-volume mount and pass that local mount path.
 */
export async function findSlskdDownloadedFile(options: FindSlskdFileOptions): Promise<string|null> {
  const relativeFilename=relativeRemoteFilename(options.soulseekFilename,options.remoteRoots);
  const { basename, parentSegments }=parsePath(relativeFilename);
  if(!basename)return null;
  const username=String(options.username??'').trim();
  const minSize=options.expectedSize?Math.max(1,Math.floor(options.expectedSize*0.95)):1;
  const roots=[...new Set(options.roots.map((root)=>path.resolve(root)))];
  const relativeCandidates:string[][]=[[basename]];
  if(parentSegments.length)relativeCandidates.push([...parentSegments,basename]);
  if(username)relativeCandidates.push([username,basename]);
  if(username&&parentSegments.length)relativeCandidates.push([username,...parentSegments,basename]);

  for(const root of roots){
    for(const segments of relativeCandidates){
      const candidate=await safeCandidate(root,segments);
      if(!candidate)continue;
      try{
        const info=await stat(candidate);
        if(info.size>=minSize&&!(options.skip&&options.skip(candidate)))return candidate;
      }catch{/* ignore stale directory entries */}
    }
  }

  if(options.deepScan===false)return null;
  const rename=options.skip?renamedPattern(basename):null;
  if(rename){
    const beside:string[]=[];
    for(const root of roots){
      for(const segments of relativeCandidates){
        const folder=await safeDirectory(root,segments.slice(0,-1));
        if(!folder)continue;
        let entries;
        try{entries=await readdir(folder,{withFileTypes:true});}catch{continue;}
        for(const entry of entries)if(entry.isFile()&&rename.test(entry.name))beside.push(path.join(folder,entry.name));
      }
    }
    const found=await newestFile(beside,minSize,options.skip);
    if(found)return found;
    const anywhere:string[]=[];
    for(const root of roots){
      for(const candidate of await walkFiles(root)){
        const name=path.basename(candidate);
        if(name===basename||rename.test(name))anywhere.push(candidate);
      }
    }
    const renamed=await newestFile(anywhere,minSize,options.skip);
    if(renamed)return renamed;
  }else{
    for(const root of roots){
      const matches=(await walkFiles(root)).filter((candidate)=>path.basename(candidate)===basename);
      const found=await newestFile(matches,minSize,options.skip);
      if(found)return found;
    }
  }

  const title=normalizeToken(options.songTitle,Boolean(options.skip));
  if(title.length<3)return null;
  const requestedExtension=extension(options.soulseekFilename);
  let allowed=new Set(options.extensions?.length?options.extensions.map((value)=>value.toLowerCase().replace(/^\./,'')):AUDIO_EXTENSIONS);
  if(requestedExtension)allowed=new Set(allowed.has(requestedExtension)?[requestedExtension]:[]);
  if(!allowed.size)return null;
  const maxSize=options.expectedSize?Math.floor(options.expectedSize*DISK_SCAN_MAX_SIZE_SHARE):0;
  let best:string|null=null,bestMtime=0;
  for(const root of roots){
    for(const candidate of await walkFiles(root)){
      if(!allowed.has(extension(candidate)))continue;
      if(!normalizeToken(path.basename(candidate),Boolean(options.skip)).includes(title))continue;
      try{
        const info=await stat(candidate);
        if(info.size<minSize||(maxSize&&info.size>maxSize)||(options.skip&&options.skip(candidate)))continue;
        if(info.mtimeMs>=bestMtime){best=candidate;bestMtime=info.mtimeMs;}
      }catch{/* ignore */}
    }
  }
  return best;
}

/** Remember a failed candidate and cancel it if slskd is still waiting on it. */
export async function giveUpOnSlskdCandidate(params: {
  client: SlskdTransferLookupPort;
  username: string;
  filename: string;
  signal?: AbortSignal;
}): Promise<SlskdFailureKind> {
  let transfer:SlskdTransferFile|null=null;
  try{transfer=await params.client.findTransfer(params.username,params.filename,params.signal);}catch{/* retain a slow-failure record even if status lookup failed */}
  const kind=rememberSlskdFailure(params.username,params.filename,transfer);
  const state=String(transfer?.state??'');
  const id=String(transfer?.id??'').trim();
  if(transfer&&id&&!state.includes('Completed')&&params.client.cancelDownload){
    await params.client.cancelDownload(params.username,id,params.signal).catch(()=>undefined);
  }
  return kind;
}

export function isSlskdTransferFailed(transfer: SlskdTransferFile): boolean {
  const state=String(transfer.state??'');
  return ['Errored','Cancelled','Aborted','Rejected','TimedOut'].some((flag)=>state.includes(flag));
}

export function isSlskdTransferSucceeded(transfer: SlskdTransferFile): boolean {
  const state=String(transfer.state??'');
  return numberValue(transfer.bytesRemaining)===0
    ||Number(transfer.percentComplete??0)>=100
    ||state.includes('Succeeded')
    ||state.includes('Completed');
}

export function isSlskdTransferUnfinished(transfer: SlskdTransferFile): boolean {
  const state=String(transfer.state??'');
  if(isSlskdTransferFailed(transfer)||state.includes('Succeeded')||state.includes('Completed'))return false;
  const parseInteger=(value:unknown):number|null=>{
    if(value===undefined||value===null||value==='')return 0;
    if(typeof value==='number')return Number.isInteger(value)?value:null;
    if(typeof value==='string'){
      const text=value.trim(),digits=text.startsWith('-')?text.slice(1):text;
      if(digits.length&&[...digits].every((char)=>char>='0'&&char<='9'))return Number(text);
      return null;
    }
    return null;
  };
  const size=parseInteger(transfer.size),transferred=parseInteger(transfer.bytesTransferred);
  if(size===null||transferred===null)return false;
  return size>0&&transferred<size*0.95;
}

export function slskdTransferProgressPercent(params: {
  transfer?: SlskdTransferFile|null;
  onDiskBytes?: number;
  expectedSize?: number;
  pollAttempt?: number;
}): { percent: number; message: string } {
  const low=40,high=92,span=high-low,transfer=params.transfer;
  if(transfer){
    const pct=Number(transfer.percentComplete??0);
    if(pct>0&&pct<=100)return {percent:low+span*(pct/100),message:'Downloading'};
    const transferred=numberValue(transfer.bytesTransferred);
    const size=numberValue(transfer.size)||numberValue(params.expectedSize);
    if(size>0)return {percent:low+span*Math.min(1,transferred/size),message:'Downloading'};
  }
  const disk=numberValue(params.onDiskBytes),expected=numberValue(params.expectedSize);
  if(expected>0&&disk>0)return {percent:low+span*Math.min(1,disk/expected),message:'Downloading'};
  const fallback=low+Math.min(span*0.12,Math.max(0,params.pollAttempt??0)*0.4);
  return {percent:Math.min(high-4,fallback),message:'Waiting for slskd'};
}

function envInteger(name: string,fallback: number,min: number,max: number): number {
  const raw=process.env[name];
  if(raw===undefined||raw.trim()==='')return fallback;
  const value=Number(raw);
  return Number.isInteger(value)?Math.min(max,Math.max(min,value)):fallback;
}

function settingInteger(value: unknown,fallback: number,min: number,max: number): number {
  if(value===undefined||value===null||value==='')return fallback;
  const parsed=Number(value);
  return Number.isFinite(parsed)?Math.min(max,Math.max(min,Math.trunc(parsed))):fallback;
}

function abortError(): Error {
  return Object.assign(new Error('Soulseek transfer wait was cancelled'),{name:'AbortError'});
}

async function sleepCancellable(milliseconds: number,signal?: AbortSignal): Promise<void> {
  let remaining=Math.max(0,milliseconds);
  while(remaining>0){
    if(signal?.aborted)throw abortError();
    const step=Math.min(1000,remaining);
    await new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},step);
      const abort=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(abortError());};
      signal?.addEventListener('abort',abort,{once:true});
    });
    remaining-=step;
  }
}

class PollSchedule {
  readonly intervalMs: number;
  readonly idleIntervalMs: number;
  readonly deepScanEvery: number;
  readonly attempts: number;
  readonly started: number;
  remainingSleepMs: number;
  lastDeepScan: number;

  constructor(settings: SlskdTransferWaitSettings,now:number){
    this.intervalMs=envInteger('DOWNTIFY_POLL_INTERVAL',Math.min(30,Math.max(1,Number(settings.poll_interval_seconds)||5)),1,30)*1000;
    this.idleIntervalMs=envInteger('DOWNTIFY_POLL_IDLE_INTERVAL',60,1,60)*1000;
    this.deepScanEvery=envInteger('DOWNTIFY_POLL_DEEP_SCAN_EVERY',12,1,300);
    this.attempts=Math.min(300,Math.max(1,Math.trunc(Number(settings.poll_max_attempts)||60)));
    this.started=now;
    this.remainingSleepMs=this.attempts*this.intervalMs;
    this.lastDeepScan=now-60_000;
  }

  shouldScan(attempt:number,transfer:SlskdTransferFile|null,now:number):boolean{
    const scan=attempt%this.deepScanEvery===0
      ||Boolean(transfer&&!isSlskdTransferUnfinished(transfer))
      ||now-this.lastDeepScan>=60_000;
    if(scan)this.lastDeepScan=now;
    return scan;
  }

  async sleep(
    transfer:SlskdTransferFile|null,
    lastProgress:number,
    queuedTimeoutMs:number,
    deadline:number|undefined,
    now:()=>number,
    signal?:AbortSignal,
  ):Promise<void>{
    const current=now();
    const timeoutAt=(transfer?lastProgress:this.started)+queuedTimeoutMs;
    let delay=Math.min(
      transfer?this.intervalMs:this.idleIntervalMs,
      Math.max(1000,timeoutAt-current),
      this.remainingSleepMs,
    );
    if(deadline!==undefined)delay=Math.min(delay,Math.max(0,deadline-now()));
    await sleepCancellable(delay,signal);
    this.remainingSleepMs-=delay;
  }
}

/** Poll slskd and the explicitly mounted local roots until the completed file is safe to hand off. */
export async function waitForSlskdFile(options: WaitForSlskdFileOptions): Promise<string|null> {
  const now=options.now??(()=>performance.now());
  const poll=new PollSchedule(options.settings??{},now());
  const queuedTimeoutMs=settingInteger(options.settings?.queued_timeout_seconds,180,15,3600)*1000;
  let expectedSize=numberValue(options.expectedSize);
  let lastBytes=-1,lastProgress=poll.started,lastReported=-1;
  for(let attempt=0;attempt<poll.attempts;attempt++){
    if(options.signal?.aborted)throw abortError();
    if(options.deadline!==undefined&&now()>=options.deadline)return null;
    if(attempt&&poll.remainingSleepMs<=0)break;
    const transfer=await options.client.findTransfer(options.username??'',options.soulseekFilename,options.signal);
    // Downtify checks terminal failures before accepting an on-disk candidate.
    if(transfer&&isSlskdTransferFailed(transfer))return null;
    const found=await findSlskdDownloadedFile({
      ...options,
      expectedSize,
      deepScan:poll.shouldScan(attempt,transfer,now()),
    });
    let onDiskBytes=0;
    if(found){
      try{onDiskBytes=(await stat(found)).size;}catch{/* file may have been moved */}
      if(diskComplete(onDiskBytes,expectedSize)){
        try{options.onProgress?.(92,'slskd · downloading','slskd');}catch{/* progress is best-effort */}
        return found;
      }
    }

    if(transfer){
      expectedSize=Math.max(expectedSize,numberValue(transfer.size));
      const transferred=numberValue(transfer.bytesTransferred);
      if(transferred>lastBytes){lastBytes=transferred;lastProgress=now();}
      else if(now()-lastProgress>queuedTimeoutMs)return null;
    }else if(now()-poll.started>queuedTimeoutMs){
      return null;
    }

    const progress=slskdTransferProgressPercent({transfer,onDiskBytes,expectedSize,pollAttempt:attempt});
    if(progress.percent>lastReported||attempt===0){
      lastReported=progress.percent;
      try{options.onProgress?.(progress.percent,progress.message,'slskd');}catch{/* progress is best-effort */}
    }
    await poll.sleep(transfer,lastProgress,queuedTimeoutMs,options.deadline,now,options.signal);
  }

  return findSlskdDownloadedFile({
    ...options,
    expectedSize,
    deepScan:true,
  });
}
