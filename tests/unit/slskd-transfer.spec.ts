import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  findSlskdDownloadedFile,
  giveUpOnSlskdCandidate,
  isSlskdTransferFailed,
  isSlskdTransferSucceeded,
  isSlskdTransferUnfinished,
  slskdTransferProgressPercent,
  waitForSlskdFile,
  type SlskdTransferLookupPort,
} from '../../apps/worker/src/slskd-transfer.js';
import { forgetSlskdFailures } from '../../apps/worker/src/slskd-failure-memory.js';
import type { SlskdTransferFile } from '../../apps/worker/src/slskd-client.js';

const roots:string[]=[];
async function tempRoot():Promise<string>{
  const root=await mkdtemp(path.join(os.tmpdir(),'yimzo-slskd-'));
  roots.push(root);
  return root;
}
afterEach(async()=>{
  forgetSlskdFailures();
  await Promise.all(roots.splice(0).map((root)=>rm(root,{recursive:true,force:true})));
});

describe('Soulseek local file discovery',()=>{
  it('finds a file in the peer/album shared-volume layout and enforces the 95% size floor',async()=>{
    const root=await tempRoot(),file=path.join(root,'peer','Album','Song.mp3');
    await mkdir(path.dirname(file),{recursive:true});
    await writeFile(file,Buffer.alloc(1000));
    await expect(findSlskdDownloadedFile({
      roots:[root],songTitle:'Song',soulseekFilename:'Album/Song.mp3',
      username:'peer',expectedSize:1000,
    })).resolves.toBe(file);
    await expect(findSlskdDownloadedFile({
      roots:[root],songTitle:'Song',soulseekFilename:'Album/Song.mp3',
      username:'peer',expectedSize:1100,
    })).resolves.toBeNull();
  });

  it('strips slskd remote directory prefixes while resolving only inside configured local mounts',async()=>{
    const root=await tempRoot();
    const file=path.join(root,'peer','Album','Song.mp3');
    await mkdir(path.dirname(file),{recursive:true});
    await writeFile(file,Buffer.alloc(1000));
    await expect(findSlskdDownloadedFile({
      roots:[root],
      remoteRoots:['/downloads','/downloads/incomplete'],
      songTitle:'Song',
      soulseekFilename:'/downloads/peer/Album/Song.mp3',
      username:'peer',
      expectedSize:1000,
      deepScan:false,
    })).resolves.toBe(file);
    await expect(findSlskdDownloadedFile({
      roots:[root],
      songTitle:'Song',
      soulseekFilename:'/downloads/peer/Album/Song.mp3',
      username:'peer',
      expectedSize:1000,
      deepScan:false,
    })).resolves.toBeNull();
  });

  it('returns the first exact root/relative-path match rather than a newer lower-priority copy',async()=>{
    const firstRoot=await tempRoot(),secondRoot=await tempRoot();
    const first=path.join(firstRoot,'Album','Song.mp3');
    const newer=path.join(secondRoot,'Song.mp3');
    await mkdir(path.dirname(first),{recursive:true});
    await writeFile(first,Buffer.alloc(1000));
    await writeFile(newer,Buffer.alloc(1000));
    const later=new Date(Date.now()+10_000);
    await utimes(newer,later,later);
    await expect(findSlskdDownloadedFile({
      roots:[firstRoot,secondRoot],
      songTitle:'Song',
      soulseekFilename:'Album/Song.mp3',
      username:'peer',
      expectedSize:1000,
      deepScan:false,
    })).resolves.toBe(first);
  });

  it('rejects path traversal outside the explicitly configured root',async()=>{
    const root=await tempRoot();
    const outside=path.join(path.dirname(root),'outside.mp3');
    await writeFile(outside,Buffer.alloc(1000));
    try{
      await expect(findSlskdDownloadedFile({
        roots:[root],songTitle:'outside',soulseekFilename:'../../outside.mp3',
        expectedSize:1000,deepScan:false,
      })).resolves.toBeNull();
    }finally{await rm(outside,{force:true});}
  });

  it('uses bounded deep title scans with requested extension and 105% maximum size',async()=>{
    const root=await tempRoot();
    const good=path.join(root,'renamed','Artist - Song Title.mp3');
    const tooLarge=path.join(root,'old','Song Title.mp3');
    await mkdir(path.dirname(good),{recursive:true});
    await mkdir(path.dirname(tooLarge),{recursive:true});
    await writeFile(good,Buffer.alloc(1000));
    await writeFile(tooLarge,Buffer.alloc(1200));
    await expect(findSlskdDownloadedFile({
      roots:[root],songTitle:'Song Title',soulseekFilename:'peer/path/original.mp3',
      expectedSize:1000,deepScan:true,
    })).resolves.toBe(good);
  });

  it('finds slskd renamed copies when the exact basename is an existing library file',async()=>{
    const root=await tempRoot();
    const original=path.join(root,'Song.mp3'),renamed=path.join(root,'Song_1.mp3');
    await writeFile(original,Buffer.alloc(1000));
    await writeFile(renamed,Buffer.alloc(1100));
    await expect(findSlskdDownloadedFile({
      roots:[root],songTitle:'Song',soulseekFilename:'Song.mp3',
      expectedSize:1000,deepScan:true,skip:(candidate)=>candidate===original,
    })).resolves.toBe(renamed);
  });
});

describe('Soulseek transfer state and polling',()=>{
  it('prioritizes failure states over completed text and recognizes terminal success',()=>{
    expect(isSlskdTransferFailed({state:'Completed, Errored'} as SlskdTransferFile)).toBe(true);
    expect(isSlskdTransferSucceeded({state:'Completed',bytesRemaining:0} as SlskdTransferFile)).toBe(true);
    expect(isSlskdTransferUnfinished({state:'InProgress',size:1000,bytesTransferred:900} as SlskdTransferFile)).toBe(true);
    expect(isSlskdTransferUnfinished({state:'InProgress',size:1000,bytesTransferred:960} as SlskdTransferFile)).toBe(false);
    expect(isSlskdTransferUnfinished({state:'Completed',size:1000,bytesTransferred:0} as SlskdTransferFile)).toBe(false);
  });

  it('maps transfer bytes and disk bytes to the Downtify progress range',()=>{
    expect(slskdTransferProgressPercent({
      transfer:{percentComplete:50} as SlskdTransferFile,
    }).percent).toBe(66);
    expect(slskdTransferProgressPercent({onDiskBytes:500,expectedSize:1000}).percent).toBe(66);
    expect(slskdTransferProgressPercent({pollAttempt:0}).percent).toBe(40);
  });

  it('returns a complete local file and stops immediately on a failed transfer',async()=>{
    const root=await tempRoot(),file=path.join(root,'Song.mp3');
    await writeFile(file,Buffer.alloc(1000));
    const completeClient:SlskdTransferLookupPort={findTransfer:async()=>null};
    await expect(waitForSlskdFile({
      client:completeClient,roots:[root],songTitle:'Song',soulseekFilename:'Song.mp3',
      expectedSize:1000,settings:{poll_max_attempts:1},
    })).resolves.toBe(file);

    const failedClient:SlskdTransferLookupPort={
      findTransfer:async()=>({id:'t1',state:'Errored',size:1000,bytesTransferred:200} as SlskdTransferFile),
    };
    await expect(waitForSlskdFile({
      client:failedClient,roots:[root],songTitle:'Missing Song',soulseekFilename:'Missing.mp3',
      expectedSize:1000,settings:{poll_max_attempts:1},
    })).resolves.toBeNull();
  });

  it('remembers failed candidates and cancels transfers that are still queued or active',async()=>{
    let cancelled='';
    const client:SlskdTransferLookupPort={
      findTransfer:async()=>({id:'transfer-1',state:'InProgress',size:1000,bytesTransferred:10} as SlskdTransferFile),
      cancelDownload:async(_username,id)=>{cancelled=id;},
    };
    await expect(giveUpOnSlskdCandidate({
      client,username:'peer',filename:'Song.mp3',
    })).resolves.toBe('slow');
    expect(cancelled).toBe('transfer-1');

    const completed:SlskdTransferLookupPort={
      findTransfer:async()=>({id:'transfer-2',state:'Completed'} as SlskdTransferFile),
      cancelDownload:async(_username,id)=>{cancelled=id;},
    };
    await giveUpOnSlskdCandidate({client:completed,username:'peer',filename:'Song2.mp3'});
    expect(cancelled).toBe('transfer-1');
  });
});
