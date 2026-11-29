export interface RGB {
  r: number;
  g: number;
  b: number;
}
export interface HSV {
  h: number; // 0..360
  s: number; // 0..1
  v: number; // 0..1
}

export function hexToRgb(hex: string): RGB {
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3) h = h.replace(/./g, (c) => c + c);
  const n = parseInt(h.slice(0, 6), 16) || 0;
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export const rgbToHex = ({ r, g, b }: RGB) =>
  '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('').toUpperCase();

export function normalizeHex(input: string): string | null {
  const m = input.trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  return m ? rgbToHex(hexToRgb(m[1])) : null;
}

export function rgbToHsv({ r, g, b }: RGB): HSV {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}

export function hsvToRgb({ h, s, v }: HSV): RGB {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0,
    g = 0,
    b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

export const hexToHsv = (hex: string) => rgbToHsv(hexToRgb(hex));
export const hsvToHex = (hsv: HSV) => rgbToHex(hsvToRgb(hsv));

/** Relative luminance, for choosing legible legend colours on a swatch. */
export function luma(hex: string) {
  const { r, g, b } = hexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** Parse palette files: GIMP .gpl, .hex (one per line) or any pasted text containing hex codes. */
export function parsePalette(text: string): { name?: string; colors: string[] } {
  const colors: string[] = [];
  let name: string | undefined;
  const lines = text.split(/\r?\n/);
  const isGpl = /^GIMP Palette/i.test(lines[0] ?? '');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (isGpl) {
      const nm = line.match(/^Name:\s*(.+)$/i);
      if (nm) {
        name = nm[1].trim();
        continue;
      }
      const m = line.match(/^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})/);
      if (m) colors.push(rgbToHex({ r: +m[1], g: +m[2], b: +m[3] }));
      continue;
    }
    for (const m of line.matchAll(/#?\b([0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
      const hex = normalizeHex(m[1]);
      if (hex) colors.push(hex);
    }
  }
  return { name, colors };
}
