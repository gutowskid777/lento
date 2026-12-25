// A small, forgiving XML reader and writer. Just enough for MusicXML, and it runs anywhere (page, worker, Node).
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m);
const encode = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
export class El {
  constructor(tag, attrs = {}, kids = []) { this.tag = tag; this.attrs = attrs; this.kids = kids; this.text = ''; }
  get(tag) { return this.kids.find((k) => k.tag === tag); }
  all(tag) { return this.kids.filter((k) => k.tag === tag); }
  find(...path) { let e = this; for (const t of path) { e = e && e.get(t); } return e; }
  val(tag) { const k = this.get(tag); return k ? k.text.trim() : undefined; }
  num(tag, d) { const v = parseFloat(this.val(tag)); return Number.isFinite(v) ? v : d; }
  drop(tag) { this.kids = this.kids.filter((k) => k.tag !== tag); return this; }
  add(tag, text, attrs) { const e = new El(tag, attrs || {}); if (text !== undefined && text !== null) e.text = String(text); this.kids.push(e); return e; }
  clone() { const e = new El(this.tag, { ...this.attrs }, this.kids.map((k) => k.clone())); e.text = this.text; return e; }
  walk(fn) { fn(this); for (const k of this.kids) k.walk(fn); }
  toString() { const a = Object.entries(this.attrs).map(([k, v]) => ` ${k}="${encode(v)}"`).join(''); return this.kids.length || this.text ? `<${this.tag}${a}>${encode(this.text)}${this.kids.join('')}</${this.tag}>` : `<${this.tag}${a}/>`; }
}
export function parseXml(src) {
  if (src.charCodeAt(0) === 0xfeff) src = src.slice(1);
  const root = new El('#'), stack = [root]; let i = 0; const n = src.length;
  while (i < n) {
    const lt = src.indexOf('<', i); if (lt < 0) break;
    if (lt > i) { const t = src.slice(i, lt); if (t.trim()) stack[stack.length - 1].text += decode(t); }
    if (src.startsWith('<!--', lt)) { const e = src.indexOf('-->', lt); i = e < 0 ? n : e + 3; continue; }
    if (src.startsWith('<![CDATA[', lt)) { const e = src.indexOf(']]>', lt); stack[stack.length - 1].text += src.slice(lt + 9, e < 0 ? n : e); i = e < 0 ? n : e + 3; continue; }
    if (src[lt + 1] === '?') { const e = src.indexOf('?>', lt); i = e < 0 ? n : e + 2; continue; }
    if (src[lt + 1] === '!') { let d = 0, k = lt; for (; k < n; k++) { if (src[k] === '[') d++; else if (src[k] === ']') d--; else if (src[k] === '>' && d <= 0) break; } i = k + 1; continue; }
    let k = lt + 1, q = ''; for (; k < n; k++) { const c = src[k]; if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if (c === '>') break; }
    const body = src.slice(lt + 1, k); i = k + 1;
    if (body[0] === '/') { const tag = body.slice(1).trim(); let s = stack.length - 1; while (s > 0 && stack[s].tag !== tag) s--; if (s > 0) stack.length = s; continue; }
    const self = body.endsWith('/'), m = /^([^\s/>]+)/.exec(body); if (!m) continue;
    const el = new El(m[1].replace(/^.*:/, '')); for (const a of body.matchAll(/([^\s=/]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) el.attrs[a[1]] = decode(a[3] ?? a[4] ?? '');
    stack[stack.length - 1].kids.push(el); if (!self) stack.push(el);
  }
  return root.kids[0] || root;
}
// UTF-8 or UTF-16 bytes to text, as MusicXML files come in both.
export function textOf(bytes) { const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes); return new TextDecoder(b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8').decode(b); }
