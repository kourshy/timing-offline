'use strict';
// آیکون‌های PNG اپ آفلاین «ساعت کار» را از لوگوی جدید (brand/icon.svg) می‌سازد:
//   node tools/make_icons.js [پوشه‌ی خروجی]
// طرح: دایره‌ی نارنجی (#f69520)، موجِ سفید و نقطه‌ی زمردی (#0f766e) — همان «Asset 4.svg».
// بدون هیچ وابستگی؛ لبه‌ها با پیمایشِ خطی (scanline) و انتگرالِ دقیق در x نرم می‌شوند.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT = process.argv.slice(2).find((a) => !a.startsWith('--')) || path.join(__dirname, '..', 'icons');
fs.mkdirSync(OUT, { recursive: true });

// ---------- PNG ----------
const CRC_TABLE = (() => {
  const t = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function writePng(file, width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // فیلتر «هیچ»
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const png = Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
  fs.writeFileSync(file, png);
  return png.length;
}

// ---------- لوگو: دایره، مسیر و نقطه به ترتیبِ رسم در فایل ----------
const SVG = fs.readFileSync(path.join(__dirname, '..', 'brand', 'icon.svg'), 'utf8');
function attr(tag, name) {
  const m = new RegExp('\\b' + name + '="([^"]*)"').exec(tag);
  return m ? m[1] : '';
}
// «#fff» یا «#f69520» → [r, g, b]
function hexColor(value) {
  let h = String(value).trim().replace(/^#/, '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
const BOX = attr(/<svg[^>]*>/.exec(SVG)[0], 'viewBox').split(/[\s,]+/).map(Number); // x y w h
const SHAPES = Array.from(SVG.matchAll(/<(path|circle)\b([^>]*)>/g), (m) => ({
  kind: m[1],
  d: attr(m[2], 'd'),
  cx: Number(attr(m[2], 'cx')),
  cy: Number(attr(m[2], 'cy')),
  r: Number(attr(m[2], 'r')),
  rgb: hexColor(attr(m[2], 'fill')),
}));

// مسیرِ SVG («M L H V C S Z»، مطلق و نسبی) → فهرستِ کانتورها؛ هر کانتور آرایه‌ی نقطه‌ی [x, y]
function parsePath(d) {
  const contours = [];
  const tok = d.match(/[MmZzLlHhVvCcSs]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [];
  const N = 28; // هر منحنیِ درجه‌سوم به این تعداد پاره‌خط تقسیم می‌شود
  let cur = null, x = 0, y = 0, sx = 0, sy = 0;
  let i = 0, cmd = '', px = 0, py = 0; // px, py: نقطه‌ی کنترلِ دومِ منحنیِ قبلی (برای S)
  const num = () => parseFloat(tok[i++]);
  const rel = (nx, ny) => (cmd === cmd.toLowerCase() ? [x + nx, y + ny] : [nx, ny]);
  const cubic = (x1, y1, x2, y2, x3, y3) => {
    for (let k = 1; k <= N; k++) {
      const t = k / N, u = 1 - t;
      cur.push([u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
        u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3]);
    }
  };
  const close = () => { if (cur && cur.length > 2) contours.push(cur); cur = null; };
  while (i < tok.length) {
    if (/^[A-Za-z]$/.test(tok[i])) cmd = tok[i++];
    const lower = cmd.toLowerCase();
    if (lower === 'm') {
      close();
      [x, y] = rel(num(), num());
      sx = x; sy = y;
      cur = [[x, y]];
      cmd = lower === cmd ? 'l' : 'L';
    } else if (lower === 'l') { [x, y] = rel(num(), num()); cur.push([x, y]); }
    else if (lower === 'h') { x = rel(num(), 0)[0]; cur.push([x, y]); }
    else if (lower === 'v') { y = rel(0, num())[1]; cur.push([x, y]); }
    else if (lower === 'c') {
      const a = rel(num(), num()), b = rel(num(), num()), c = rel(num(), num());
      cubic(a[0], a[1], b[0], b[1], c[0], c[1]);
      px = b[0]; py = b[1]; x = c[0]; y = c[1];
    } else if (lower === 's') {
      const b = rel(num(), num()), c = rel(num(), num());
      cubic(2 * x - px, 2 * y - py, b[0], b[1], c[0], c[1]);
      px = b[0]; py = b[1]; x = c[0]; y = c[1];
    } else if (lower === 'z') { close(); x = sx; y = sy; cmd = ''; }
    else throw new Error('unsupported path command: ' + cmd);
  }
  close();
  return contours;
}

// دایره به‌صورت کانتور؛ تعدادِ ضلع‌ها با مقیاسِ پیکسلی تنظیم می‌شود
function circle(cx, cy, r, k) {
  const n = Math.max(32, Math.ceil(2 * r * k));
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

// پوششِ هر پیکسل (۰..۱) با قاعده‌ی غیرصفر: در هر ردیفِ زیرنمونه، هم‌پوشانیِ دقیقِ بازه‌ها با ستون‌ها جمع می‌شود
function coverage(contours, size, SS) {
  const cov = new Float64Array(size * size);
  const edges = [];
  for (const c of contours) {
    for (let i = 0; i < c.length; i++) {
      const a = c[i], b = c[(i + 1) % c.length];
      if (a[1] !== b[1]) edges.push([a[0], a[1], b[0], b[1]]);
    }
  }
  const xs = new Float64Array(edges.length), dirs = new Int8Array(edges.length), order = new Int32Array(edges.length);
  for (let py = 0; py < size; py++) {
    const row = py * size;
    for (let s = 0; s < SS; s++) {
      const y = py + (s + 0.5) / SS;
      let n = 0;
      for (let e = 0; e < edges.length; e++) {
        const [x0, y0, x1, y1] = edges[e];
        if (y0 <= y && y < y1) { xs[n] = x0 + (y - y0) * (x1 - x0) / (y1 - y0); dirs[n++] = 1; }
        else if (y1 <= y && y < y0) { xs[n] = x0 + (y - y0) * (x1 - x0) / (y1 - y0); dirs[n++] = -1; }
      }
      for (let k = 0; k < n; k++) order[k] = k;
      for (let a = 1; a < n; a++) { // درجِ ساده: تعدادِ برش‌ها در هر خط کم است
        const v = order[a];
        let b = a - 1;
        while (b >= 0 && xs[order[b]] > xs[v]) { order[b + 1] = order[b]; b--; }
        order[b + 1] = v;
      }
      let winding = 0, start = 0;
      for (let k = 0; k < n; k++) {
        const prev = winding;
        winding += dirs[order[k]];
        if (prev === 0) start = xs[order[k]];
        else if (winding === 0) { // بازه‌ی [start, end) پُر است
          const end = xs[order[k]];
          let cx = Math.max(0, Math.floor(start)), pos = Math.max(start, cx);
          const last = Math.min(size, Math.ceil(end));
          for (; cx < last && pos < end; cx++) {
            const next = Math.min(cx + 1, end);
            cov[row + cx] += (next - pos) / SS;
            pos = next;
          }
        }
      }
    }
  }
  return cov;
}

// یک بوم: پس‌زمینه‌ی شفاف (یا مربعِ کامل به رنگِ دایره) + شکل‌ها به ترتیبِ سند (source-over).
// zoom: بزرگ‌نماییِ نشان حول مرکزِ بوم؛ full → مربعِ کاملِ بی‌شفافیت (برای ماسکِ سیستم و iOS)
function compose(size, opts) {
  const k = (size / BOX[2]) * (opts.zoom || 1);
  const cx = BOX[0] + BOX[2] / 2;
  const cy = BOX[1] + BOX[3] / 2;
  const to = (p) => [size / 2 + (p[0] - cx) * k, size / 2 + (p[1] - cy) * k];
  const masks = SHAPES.map((s) => coverage(
    (s.kind === 'circle' ? [circle(s.cx, s.cy, s.r, k)] : parsePath(s.d)).map((c) => c.map(to)), size, 32));

  const img = Buffer.alloc(size * size * 4);
  const bg = SHAPES[0].rgb;
  for (let p = 0; p < size * size; p++) {
    let a = opts.full ? 1 : 0;
    let r = bg[0], g = bg[1], b = bg[2];
    SHAPES.forEach((s, i) => {
      const m = Math.min(1, masks[i][p]);
      const da = a * (1 - m);
      const oa = m + da;
      if (oa > 0) {
        r = (s.rgb[0] * m + r * da) / oa;
        g = (s.rgb[1] * m + g * da) / oa;
        b = (s.rgb[2] * m + b * da) / oa;
      }
      a = oa;
    });
    img[p * 4] = Math.round(r);
    img[p * 4 + 1] = Math.round(g);
    img[p * 4 + 2] = Math.round(b);
    img[p * 4 + 3] = Math.round(a * 255);
  }
  return img;
}

function render(file, size, opts) {
  const bytes = writePng(path.join(OUT, file), size, size, compose(size, opts));
  console.log(file + '  ' + size + 'x' + size + '  ' + bytes + ' bytes');
}

// آیکونِ نصب (اندروید/دسکتاپ): خودِ لوگو — دایره با گوشه‌های شفاف
render('icon-192.png', 192, {});
render('icon-512.png', 512, {});
// ماسک‌پذیر (اندروید) و iOS: مربعِ کامل و بی‌شفافیت؛ خودِ سیستم گوشه/شکل می‌دهد
render('icon-maskable-512.png', 512, { full: true });
render('apple-touch-icon.png', 180, { full: true });
// فاویکون: ۴۸ و ۳۲ خودِ لوگو؛ در ۱۶px نشان کمی بزرگ‌تر تا خوانا بماند
render('favicon-48.png', 48, {});
render('favicon-32.png', 32, {});
render('favicon-16.png', 16, { full: true, zoom: 1.3 });
console.log('done -> ' + OUT);
