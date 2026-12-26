import { describe, expect, it } from 'vitest';
import { DownloadSourcesSettingsSchema } from '@yimsta/contracts';
import { getImplementedDownloadSourceOrder } from '../../apps/worker/src/download-processor.js';

describe('Soulseek worker provider gating',()=>{
  it('keeps Soulseek unavailable without credentials and a configured local shared root',()=>{
    const settings=DownloadSourcesSettingsSchema.parse({
      providers:[{id:'soulseek',enabled:true}],
    });
    expect(getImplementedDownloadSourceOrder(settings)).toEqual([]);
    expect(getImplementedDownloadSourceOrder(settings,{soulseekConfigured:true})).toEqual(['soulseek']);
  });

  it('preserves the user priority when Soulseek is configured',()=>{
    const settings=DownloadSourcesSettingsSchema.parse({
      providers:[
        {id:'soulseek',enabled:true},
        {id:'youtube',enabled:true},
        {id:'youtube_music',enabled:false},
      ],
    });
    expect(getImplementedDownloadSourceOrder(settings,{soulseekConfigured:true}))
      .toEqual(['soulseek','youtube']);
  });
});
