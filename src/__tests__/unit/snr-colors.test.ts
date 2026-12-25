import { describe, expect, it } from 'vite-plus/test';
import { fade, isDark, makeReadable } from '../../chart/snr-colors.ts';

describe('makeReadable', () => {
  it('should leave a colour that reads on the surface as it is', () => {
    const surface = { fill: '#080b12', ground: '#131722', transparency: 8 };
    expect(makeReadable('#ffb347', surface)).toBe('rgb(255, 179, 71)');
  });

  it('should darken a pale colour on white', () => {
    const surface = { fill: '#ffffff', ground: '#ffffff', transparency: 0 };
    const [red, green, blue] = makeReadable('#00f5d4', surface).match(/\d+/g)?.map(Number) ?? [];
    expect(green).toBeLessThan(160);
    expect(green).toBeGreaterThan(red);
    expect(green).toBeGreaterThan(blue - 1);
  });

  it('should judge the surface by the ground that shows through it', () => {
    const readOn = (ground: string): string =>
      makeReadable('#808080', { fill: '#808080', ground, transparency: 95 });
    expect(readOn('#ffffff')).not.toBe(readOn('#000000'));
  });
});

describe('fade', () => {
  it('should turn a transparency into an opacity', () => {
    expect(fade('#ff8000', 25)).toBe('rgba(255, 128, 0, 0.75)');
  });

  it('should hide a colour at 100', () => {
    expect(fade('#ff8000', 100)).toBe('rgba(255, 128, 0, 0)');
  });

  it('should keep a colour whole at 0', () => {
    expect(fade('#ff8000', 0)).toBe('rgba(255, 128, 0, 1)');
  });
});

describe('isDark', () => {
  it('should tell the grounds of both themes apart', () => {
    expect(isDark('#131722')).toBe(true);
    expect(isDark('#ffffff')).toBe(false);
  });

  it('should weigh the channels as the eye does', () => {
    expect(isDark('#0000ff')).toBe(true);
    expect(isDark('#00ff00')).toBe(false);
  });

  it('should call black dark', () => {
    expect(isDark('#000000')).toBe(true);
  });
});
