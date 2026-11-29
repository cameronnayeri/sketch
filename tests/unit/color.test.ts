import { describe, expect, it } from 'vitest';
import { hexToHsv, hsvToHex, normalizeHex, parsePalette } from '../../src/color/color';
import { crc32, makeZip } from '../../src/export/zip';

describe('colour', () => {
  it('round-trips hex through hsv', () => {
    for (const h of ['#E3241B', '#7CC7B6', '#000000', '#FFFFFF', '#808080']) expect(hsvToHex(hexToHsv(h))).toBe(h);
  });
  it('normalises short hex', () => {
    expect(normalizeHex('f0a')).toBe('#FF00AA');
    expect(normalizeHex('nope')).toBeNull();
  });
});

describe('palette import', () => {
  it('reads GIMP palettes', () => {
    const r = parsePalette('GIMP Palette\nName: Dusk\nColumns: 4\n#\n255   0   0\tRed\n  0 128 255 Blue\n');
    expect(r.name).toBe('Dusk');
    expect(r.colors).toEqual(['#FF0000', '#0080FF']);
  });
  it('reads .hex files and pasted lists', () => {
    expect(parsePalette('ff0000\n00ff00\n').colors).toEqual(['#FF0000', '#00FF00']);
    expect(parsePalette('#E3241B, #ECE6CC; and #abc').colors).toEqual(['#E3241B', '#ECE6CC', '#AABBCC']);
  });
});

describe('zip', () => {
  it('computes the standard crc32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
  it('writes a valid end-of-central-directory record', async () => {
    const z = makeZip([{ name: 'a.txt', data: new TextEncoder().encode('hi') }]);
    const buf = new Uint8Array(await z.arrayBuffer());
    const v = new DataView(buf.buffer);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    expect(v.getUint32(buf.length - 22, true)).toBe(0x06054b50);
    expect(v.getUint16(buf.length - 12, true)).toBe(1); // entries
    expect(v.getUint32(buf.length - 10, true)).toBe(46 + 5); // central dir size
  });
});
