import { describe, expect, it } from 'vitest';
import {
  getAppExperienceBasePath,
  resolveAppExperienceFromInputs,
  resolveAppExperienceFromPathname,
} from '../../apps/client/src/lib/app-identity.ts';

describe('AI Studio app path selection', () => {
  it('recognises the Yimly root and nested routes', () => {
    expect(resolveAppExperienceFromPathname('/yimly')).toBe('yimly');
    expect(resolveAppExperienceFromPathname('/yimly/discover')).toBe('yimly');
  });

  it('recognises the Yimsta root and nested routes', () => {
    expect(resolveAppExperienceFromPathname('/yimsta')).toBe('yimsta');
    expect(resolveAppExperienceFromPathname('/yimsta/rooms')).toBe('yimsta');
  });

  it('does not reinterpret ordinary application routes as preview prefixes', () => {
    expect(resolveAppExperienceFromPathname('/')).toBeNull();
    expect(resolveAppExperienceFromPathname('/library')).toBeNull();
    expect(resolveAppExperienceFromPathname('/yimstaging')).toBeNull();
  });

  it('uses the app prefix ahead of a shared preview hostname or stored selection', () => {
    expect(resolveAppExperienceFromInputs({
      host: 'preview.run.app',
      hostname: 'preview.run.app',
      pathname: '/yimly/discover',
      storedExperience: 'yimzo',
    })).toBe('yimly');
    expect(resolveAppExperienceFromInputs({
      host: 'yimzo.robinhort.link',
      hostname: 'yimzo.robinhort.link',
      pathname: '/yimsta',
    })).toBe('yimsta');
  });

  it('keeps React Router routes rooted beneath the selected prefix', () => {
    expect(getAppExperienceBasePath('/yimly')).toBe('/yimly');
    expect(getAppExperienceBasePath('/yimsta/rooms')).toBe('/yimsta');
    expect(getAppExperienceBasePath('/')).toBe('/');
  });
});
