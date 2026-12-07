import { describe, expect, it } from 'vitest';
import {
  backspaceSearchTextAtCursor,
  insertSearchTextAtCursor,
  KEYBOARD_BOT_ALPHA_ROW,
  KEYBOARD_MID_ALPHA_ROW,
  KEYBOARD_NUMBER_ROW,
  KEYBOARD_TOP_ALPHA_ROW,
} from '../../apps/client/src/components/CompactSearchKeyboard';

describe('OG-compatible Add Song mini keyboard', () => {
  it('retains the full number and QWERTY key layout', () => {
    expect(KEYBOARD_NUMBER_ROW).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']);
    expect([
      ...KEYBOARD_TOP_ALPHA_ROW,
      ...KEYBOARD_MID_ALPHA_ROW,
      ...KEYBOARD_BOT_ALPHA_ROW,
    ]).toHaveLength(26);
    expect(new Set([
      ...KEYBOARD_TOP_ALPHA_ROW,
      ...KEYBOARD_MID_ALPHA_ROW,
      ...KEYBOARD_BOT_ALPHA_ROW,
    ]).size).toBe(26);
  });

  it('inserts characters at the cursor, replaces a selection, and appends without a selection', () => {
    expect(insertSearchTextAtCursor('snoze', 'o', 3, 3)).toEqual({
      value: 'snooze',
      nextCursor: 4,
    });
    expect(insertSearchTextAtCursor('hello world', '!', 5, 11)).toEqual({
      value: 'hello!',
      nextCursor: 6,
    });
    expect(insertSearchTextAtCursor('sza', ' ', null, null)).toEqual({
      value: 'sza ',
      nextCursor: 4,
    });
  });

  it('backspaces at the cursor and removes selected text without deleting before the start', () => {
    expect(backspaceSearchTextAtCursor('snooze', 3, 3)).toEqual({
      value: 'snoze',
      nextCursor: 2,
    });
    expect(backspaceSearchTextAtCursor('snooze', 1, 5)).toEqual({
      value: 'se',
      nextCursor: 1,
    });
    expect(backspaceSearchTextAtCursor('snooze', 0, 0)).toEqual({
      value: 'snooze',
      nextCursor: 0,
    });
    expect(backspaceSearchTextAtCursor('sza', null, null)).toEqual({
      value: 'sz',
      nextCursor: 2,
    });
    expect(backspaceSearchTextAtCursor('', null, null)).toEqual({
      value: '',
      nextCursor: 0,
    });
  });
});
