import { describe, expect, it } from 'vitest';
import { loadConfig } from '@yimsta/config';

describe('slskd worker environment configuration',()=>{
  it('keeps Soulseek disabled when credentials are absent',()=>{
    expect(loadConfig({NODE_ENV:'test'}).slskd).toBeUndefined();
    expect(loadConfig({NODE_ENV:'test',SLSKD_BASE_URL:'',SLSKD_API_KEY:''}).slskd).toBeUndefined();
  });

  it('loads credentials privately and resolves only explicitly configured local roots',()=>{
    const config=loadConfig({
      NODE_ENV:'test',
      SLSKD_BASE_URL:'http://slskd:5030',
      SLSKD_API_KEY:'secret-key',
      SLSKD_DOWNLOAD_ROOTS:'/mnt/slskd/downloads, /mnt/slskd/incomplete',
      SLSKD_REQUEST_TIMEOUT_MS:'30000',
    });
    expect(config.slskd).toEqual({
      baseUrl:'http://slskd:5030',
      apiKey:'secret-key',
      downloadRoots:['/mnt/slskd/downloads','/mnt/slskd/incomplete'],
      timeoutMs:30000,
    });
  });

  it('fails closed when only one credential is configured or the base URL is invalid',()=>{
    expect(()=>loadConfig({NODE_ENV:'test',SLSKD_BASE_URL:'http://slskd:5030'}))
      .toThrow(/must be configured together/);
    expect(()=>loadConfig({NODE_ENV:'test',SLSKD_API_KEY:'secret-key'}))
      .toThrow(/must be configured together/);
    expect(()=>loadConfig({
      NODE_ENV:'test',SLSKD_BASE_URL:'file:///tmp/slskd',SLSKD_API_KEY:'secret-key',
    })).toThrow();
  });
});
