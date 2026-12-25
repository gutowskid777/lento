// .mxl files are zips. Read one with the browser's own inflate, and write one (stored, which every reader accepts).
import { parseXml, textOf } from './xml.js';
async function inflate(raw) { return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }
export async function unzip(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), dv = new DataView(b.buffer, b.byteOffset, b.byteLength), out = {};
  let e = b.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This file is damaged: it does not open as a zip.');
  let o = dv.getUint32(e + 16, true); const n = dv.getUint16(e + 10, true); let total = 0;
  for (let i = 0; i < n && dv.getUint32(o, true) === 0x02014b50; i++) {
    const method = dv.getUint16(o + 10, true), size = dv.getUint32(o + 20, true), full = dv.getUint32(o + 24, true), nl = dv.getUint16(o + 28, true), xl = dv.getUint16(o + 30, true), cl = dv.getUint16(o + 32, true), at = dv.getUint32(o + 42, true), name = new TextDecoder().decode(b.subarray(o + 46, o + 46 + nl));
    total += full; if (total > 2e8) throw new Error('This file unpacks to something far too large to be a score.');
    if (!name.endsWith('/') && /\.(xml|musicxml)$/i.test(name)) { const s = at + 30 + dv.getUint16(at + 26, true) + dv.getUint16(at + 28, true), raw = b.subarray(s, s + size); out[name] = method === 0 ? raw : method === 8 ? await inflate(raw) : null; }
    o += 46 + nl + xl + cl;
  }
  return out;
}
export async function readMxl(bytes) {
  const files = await unzip(bytes), box = files['META-INF/container.xml']; let path = null;
  if (box) { let c; try { c = parseXml(textOf(box)); } catch { /* fall through */ } if (c) c.walk((e) => { if (!path && e.tag === 'rootfile' && e.attrs['full-path']) path = e.attrs['full-path']; }); }
  const main = (path && files[path]) || files[Object.keys(files).find((f) => !f.startsWith('META-INF'))]; if (!main) throw new Error('There is no score inside this .mxl file.');
  return textOf(main);
}
const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function writeMxl(xml) {
  const enc = new TextEncoder(), files = [['mimetype', enc.encode('application/vnd.recordare.musicxml')], ['META-INF/container.xml', enc.encode('<?xml version="1.0" encoding="UTF-8"?><container><rootfiles><rootfile full-path="score.musicxml" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>')], ['score.musicxml', enc.encode(xml)]];
  const parts = [], dir = []; let at = 0; const u = (n, v) => { const a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = v >>> (8 * i) & 255; return a; }, cat = (l) => { const o = new Uint8Array(l.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of l) { o.set(x, p); p += x.length; } return o; };
  for (const [name, data] of files) { const nm = enc.encode(name), meta = [u(2, 20), u(2, 0x800), u(2, 0), u(2, 0), u(2, 0x5b97), u(4, crc(data)), u(4, data.length), u(4, data.length), u(2, nm.length), u(2, 0)]; parts.push(u(4, 0x04034b50), ...meta, nm, data); dir.push(u(4, 0x02014b50), u(2, 20), ...meta, u(2, 0), u(2, 0), u(2, 0), u(4, 0), u(4, at), nm); at += 30 + nm.length + data.length; }
  const d = cat(dir); return cat([...parts, d, u(4, 0x06054b50), u(2, 0), u(2, 0), u(2, files.length), u(2, files.length), u(4, d.length), u(4, at), u(2, 0)]);
}
