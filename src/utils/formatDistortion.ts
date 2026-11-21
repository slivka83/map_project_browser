/**
 * Format an area-distortion percentage for the 2D map label.
 * Non-finite values fall back to "0". Values below 10 % keep one decimal
 * place so small but non-zero distortions are not hidden.
 */
export function formatDistortion(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (value < 10) return value.toFixed(1);
  return String(Math.round(value));
}
