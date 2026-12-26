export const SLSKD_BAD_FILE_TTL_MS = 24 * 60 * 60 * 1000;
export const SLSKD_SLOW_FILE_TTL_MS = 60 * 60 * 1000;
export const SLSKD_BUSY_PEER_TTL_MS = 15 * 60 * 1000;

export interface SlskdFailureTransfer {
  exception?: unknown;
  state?: unknown;
  stateDescription?: unknown;
}

export interface SlskdFailureCandidate {
  username?: string;
  filename?: string;
}

export type SlskdFailureKind = 'bad_file' | 'busy_peer' | 'slow';

const BAD_FILE_ERRORS = ['not shared','does not match expected size','file read error','rejected'];
const BUSY_PEER_ERRORS = ['overwhelmed','too many'];
const failedFiles = new Map<string, number>();
const busyPeers = new Map<string, number>();

function key(username: string, filename: string): string {
  return `${username}\u0000${filename}`;
}

function transferError(transfer?: SlskdFailureTransfer | null): string {
  if (!transfer) return '';
  return [transfer.exception,transfer.state,transfer.stateDescription]
    .map((value)=>String(value??'').trim())
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase();
}

export function rememberSlskdFailure(
  username: string,
  filename: string,
  transfer?: SlskdFailureTransfer | null,
  now = performance.now(),
): SlskdFailureKind {
  const error=transferError(transfer);
  if(BUSY_PEER_ERRORS.some((word)=>error.includes(word))){
    busyPeers.set(username,now+SLSKD_BUSY_PEER_TTL_MS);
    return 'busy_peer';
  }
  const fileKey=key(username,filename);
  if(BAD_FILE_ERRORS.some((word)=>error.includes(word))){
    failedFiles.set(fileKey,now+SLSKD_BAD_FILE_TTL_MS);
    return 'bad_file';
  }
  failedFiles.set(fileKey,Math.max(failedFiles.get(fileKey)??0,now+SLSKD_SLOW_FILE_TTL_MS));
  return 'slow';
}

function recentlyFailed(username: string,filename: string,now: number): boolean {
  const fileKey=key(username,filename),until=failedFiles.get(fileKey);
  if(until===undefined)return false;
  if(until<=now){failedFiles.delete(fileKey);return false;}
  return true;
}

function peerBusy(username: string,now: number): boolean {
  const until=busyPeers.get(username);
  if(until===undefined)return false;
  if(until<=now){busyPeers.delete(username);return false;}
  return true;
}

/** Exclude recently failed copies and move recently busy peers behind available peers. */
export function orderSlskdCandidatesByPastFailures<T extends SlskdFailureCandidate>(
  candidates: T[],
  now = performance.now(),
): T[] {
  return candidates
    .filter((candidate)=>!recentlyFailed(String(candidate.username??''),String(candidate.filename??''),now))
    .sort((left,right)=>Number(peerBusy(String(left.username??''),now))-Number(peerBusy(String(right.username??''),now)));
}

export function forgetSlskdFailures(): void {
  failedFiles.clear();
  busyPeers.clear();
}
