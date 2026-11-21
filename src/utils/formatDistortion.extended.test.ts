import { describe, expect, it } from 'vitest';
import { formatDistortion } from './formatDistortion';

describe('formatDistortion extended', () => {
  it('returns "0" for NaN', () => {
    expect(formatDistortion(Number.NaN)).toBe('0');
  });

  it('returns "0" for positive infinity', () => {
    expect(formatDistortion(Number.POSITIVE_INFINITY)).toBe('0');
  });

  it('returns "0" for negative infinity', () => {
    expect(formatDistortion(Number.NEGATIVE_INFINITY)).toBe('0');
  });

  it('returns "0" for negative values', () => {
    expect(formatDistortion(-5)).toBe('-5.0');
  });

  it('keeps one decimal place below 10', () => {
    expect(formatDistortion(0)).toBe('0.0');
    expect(formatDistortion(0.05)).toBe('0.1');
    expect(formatDistortion(9.99)).toBe('10.0');
  });

  it('rounds to an integer at and above 10', () => {
    expect(formatDistortion(10)).toBe('10');
    expect(formatDistortion(10.4)).toBe('10');
    expect(formatDistortion(10.5)).toBe('11');
    expect(formatDistortion(214)).toBe('214');
  });

  it('handles very small positive values', () => {
    expect(formatDistortion(0.0001)).toBe('0.0');
  });

  it('handles values just below 10', () => {
    expect(formatDistortion(9.949)).toBe('9.9');
  });
});
