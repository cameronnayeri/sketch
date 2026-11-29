// Turns the single-file build into an artifact page: the host adds its own
// doctype/head/body skeleton, so keep only what goes inside them.
import { readFileSync, writeFileSync } from 'node:fs';

const html = readFileSync('dist-artifact/index.html', 'utf8');
const head = html.match(/<head>([\s\S]*?)<\/head>/i)?.[1] ?? '';
const body = html.match(/<body>([\s\S]*?)<\/body>/i)?.[1] ?? '';
const cleanHead = head
  .replace(/<meta charset[^>]*>/i, '')
  .replace(/<meta name="viewport"[^>]*>/i, '')
  .replace(/<link rel="(icon|apple-touch-icon|manifest)"[^>]*>/gi, '');
const titleMatch = cleanHead.match(/<title>[\s\S]*?<\/title>/i)?.[0] ?? '<title>sketch</title>';
const out = `${titleMatch}\n${cleanHead.replace(titleMatch, '').trim()}\n${body.trim()}\n`;
writeFileSync('dist-artifact/sketch.html', out);
console.log('dist-artifact/sketch.html', (out.length / 1024).toFixed(0) + ' KB');
