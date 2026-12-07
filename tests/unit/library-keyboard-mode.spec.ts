import { describe, expect, it } from 'vitest';
import {
  detectLibraryKeyboardMode,
  type LibraryKeyboardCapabilities,
} from '../../apps/client/src/utils/libraryKeyboardMode';

describe('detectLibraryKeyboardMode', () => {
  it('uses the UI keyboard on Android TV and Smart TVs', () => {
    expect(detectLibraryKeyboardMode({ userAgent: 'Mozilla/5.0 (Linux; Android 11; Android TV) AppleWebKit/537.36' })).toBe('ui');
    expect(detectLibraryKeyboardMode({ userAgent: 'Mozilla/5.0 (SMART-TV; Tizen 7.0)' })).toBe('ui');
    expect(detectLibraryKeyboardMode({ userAgent: 'Mozilla/5.0 (Web0S; Linux/SmartTV)' })).toBe('ui');
  });

  it('uses the UI keyboard on iPadOS, including desktop-mode Safari', () => {
    expect(detectLibraryKeyboardMode({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', platform: 'iPad', maxTouchPoints: 5 })).toBe('ui');
    expect(detectLibraryKeyboardMode({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X)', platform: 'MacIntel', maxTouchPoints: 5 })).toBe('ui');
  });

  it('uses the UI keyboard on Android tablets', () => {
    expect(detectLibraryKeyboardMode({ userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-X900) AppleWebKit/537.36' })).toBe('ui');
    expect(detectLibraryKeyboardMode({ userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-X900) Mobile Safari/537.36' })).toBe('ui');
  });

  it('uses the UI keyboard for pointerless remote-only browsers', () => {
    expect(detectLibraryKeyboardMode({
      userAgent: 'Mozilla/5.0 (Linux; U; EmbeddedBrowser)',
      maxTouchPoints: 0,
      noPointer: true,
      coarsePointer: false,
      finePointer: false,
    })).toBe('ui');
  });

  it('uses the system keyboard on phones', () => {
    expect(detectLibraryKeyboardMode({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' })).toBe('system');
    expect(detectLibraryKeyboardMode({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36' })).toBe('system');
  });

  it('uses the UI keyboard on touch-only Windows tablets', () => {
    expect(detectLibraryKeyboardMode({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; ARM64; Touch)',
      platform: 'Win32',
      maxTouchPoints: 10,
      coarsePointer: true,
      finePointer: false,
    })).toBe('ui');
  });

  it('keeps Windows touch laptops on the physical/system keyboard path', () => {
    const capabilities: LibraryKeyboardCapabilities = {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      platform: 'Win32',
      maxTouchPoints: 10,
      coarsePointer: true,
      finePointer: true,
    };
    expect(detectLibraryKeyboardMode(capabilities)).toBe('system');
  });

  it('uses the system keyboard on desktop browsers, including pointerless desktops', () => {
    expect(detectLibraryKeyboardMode({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36', platform: 'Linux x86_64' })).toBe('system');
    expect(detectLibraryKeyboardMode({
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
      platform: 'Linux x86_64',
      maxTouchPoints: 0,
      noPointer: true,
      coarsePointer: false,
      finePointer: false,
    })).toBe('system');
  });
});
