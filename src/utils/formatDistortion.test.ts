import { describe, expect, it } from 'vitest';
import { formatDistortion } from './formatDistortion';

describe('formatDistortion', () => {
  it('keeps one decimal place for small non-zero values', () => {
    expect(formatDistortion(0.1)).toBe('0.1');
    expect(formatDistortion(0.49)).toBe('0.5');
    expect(formatDistortion(0.5)).toBe('0.5');
    expect(formatDistortion(9.9)).toBe('9.9');
  });

  it('rounds large values to integers', () => {
    expect(formatDistortion(10)).toBe('10');
    expect(formatDistortion(214.3)).toBe('214');
  });

  it('handles non-finite input safely', () => {
    expect(formatDistortion(Number.NaN)).toBe('0');
    expect(formatDistortion(Number.POSITIVE_INFINITY)).toBe('0');
  });
});
