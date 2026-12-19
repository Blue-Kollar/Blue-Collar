import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { colors } from '@/design-system/tokens';

function rgb(hex: string): number[] {
  const channels = hex.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i);
  if (!channels) throw new Error(`Expected a six-digit color: ${hex}`);
  return channels.slice(1).map((channel) => parseInt(channel, 16) / 255);
}

function luminance(hex: string): number {
  const [red, green, blue] = rgb(hex).map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return red! * 0.2126 + green! * 0.7152 + blue! * 0.0722;
}

function contrast(foreground: string, background: string): number {
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0]! + 0.05) / (values[1]! + 0.05);
}

describe('design system colors (#2003)', () => {
  it('uses semantic or brand tokens in component variants', () => {
    const source = readFileSync(resolve(__dirname, '../design-system/component-styles.ts'), 'utf8');
    const rawPaletteClass =
      /\b(?:bg|text|border|ring|placeholder:text)-(?:white|black|gray|slate|zinc|red|green|yellow|blue|orange|emerald)-?(?:\d{2,3})?\b/g;
    expect(source.match(rawPaletteClass) ?? []).toEqual([]);
    expect(source).toMatch(
      /(?:bg|text|border)-(?:brand|neutral|success|warning|error|info|primary|secondary|foreground|background)/,
    );
  });

  it.each([
    ['light body', colors.neutral[900], colors.neutral[50]],
    ['dark body', colors.neutral[50], colors.neutral[900]],
    ['light primary action', colors.neutral[50], colors.brand[700]],
    ['dark primary action', colors.neutral[900], colors.brand[200]],
  ] as const)('%s meets WCAG AA normal-text contrast', (_theme, foreground, background) => {
    expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
  });
});
