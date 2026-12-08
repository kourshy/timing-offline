'use strict';
// آیکون‌های PNG اپ آفلاین «ساعت کار» را از لوگوی «ti» می‌سازد:
//   node tools/make_icons.js [پوشه‌ی خروجی] [--svg <مسیرِ icon.svg>]
// طرح: کاشیِ گردِ زمردی (#0f766e) با «ti» سفیدِ ایتالیک (متمایز از نسخه‌ی آنلاین).
// بدون هیچ وابستگی؛ لبه‌ها با پیمایشِ خطی (scanline) و انتگرالِ دقیق در x نرم می‌شوند.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const args = process.argv.slice(2);
const OUT = args.find((a, idx) => !a.startsWith('--') && args[idx - 1] !== '--svg') || path.join(__dirname, '..', 'icons');
const SVG_OUT = args.includes('--svg') ? args[args.indexOf('--svg') + 1] : path.join(__dirname, '..', 'brand', 'icon.svg');
fs.mkdirSync(OUT, { recursive: true });
if (SVG_OUT) fs.mkdirSync(path.dirname(SVG_OUT), { recursive: true });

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
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const png = Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
  fs.writeFileSync(file, png);
  return png.length;
}

// ---------- لوگو ----------
const TILE_HEX = '#0f766e';
const TILE = [0x0f, 0x76, 0x6e]; // #0f766e — زمردی/آبی‌نفتیِ نسخه‌ی آفلاین
const MARK = [255, 255, 255];

const LOGO = { size: 165, radius: 46.5, font: 96.83, upm: 2048, advance: 1126, x: 31.53, baseline: 110.19 };

const GLYPHS = {
  italic: [
    'M885 14Q822 -1 760.5 -7.5Q699 -14 651 -14Q549 -14 476.5 8.5Q404 31 362.0 80.0Q320 129 309.5 206.5Q299 284 322 395L414 858H133L162 1004H442L498 1280L682 1325L616 1004H1067L1038 858H588L494 389Q480 320 483.0 271.5Q486 223 507.0 192.0Q528 161 568.0 147.0Q608 133 670 133Q707 133 763.0 140.5Q819 148 885 164Z',
    'M543 1282Q543 1313 554.0 1339.0Q565 1365 584.5 1384.0Q604 1403 630.0 1414.0Q656 1425 686 1425Q715 1425 739.0 1414.5Q763 1404 780.5 1386.5Q798 1369 807.5 1345.0Q817 1321 817 1294Q817 1263 806.0 1237.0Q795 1211 775.5 1192.0Q756 1173 730.0 1162.0Q704 1151 674 1151Q645 1151 620.5 1161.5Q596 1172 579.0 1189.5Q562 1207 552.5 1231.0Q543 1255 543 1282ZM956 63Q887 25 810.5 3.5Q734 -18 647 -18Q576 -18 528.0 2.0Q480 22 454.5 65.5Q429 109 426.0 177.0Q423 245 442 342L510 678Q522 735 521.5 773.5Q521 812 511.0 835.0Q501 858 481.5 867.5Q462 877 436 877Q368 877 302.0 850.5Q236 824 168 786V940Q237 978 313.5 1000.0Q390 1022 477 1022Q548 1022 596.0 1002.0Q644 982 669.5 938.5Q695 895 698.0 827.0Q701 759 682 662L614 326Q603 268 603.0 230.0Q603 192 613.5 169.0Q624 146 643.0 136.5Q662 127 688 127Q756 127 822.0 153.5Q888 180 956 217Z',
  ],
  bold: [
    'M897 14Q828 -3 759.5 -13.0Q691 -23 631 -23Q531 -23 459.5 -1.0Q388 21 346.0 69.0Q304 117 293.5 194.0Q283 271 305 381L395 826H123L160 1016H432L485 1276L748 1341L682 1016H1077L1040 826H645L555 379Q545 328 545.5 289.5Q546 251 560.5 227.0Q575 203 604.0 189.5Q633 176 680 176Q736 176 791.0 186.0Q846 196 897 208Z',
    'M655 340Q637 245 656.0 206.5Q675 168 731 168Q778 168 835.0 188.5Q892 209 965 244V57Q900 22 825.5 -0.5Q751 -23 674 -23Q503 -23 436.0 65.5Q369 154 408 348L473 676Q492 771 472.0 809.5Q452 848 397 848Q351 848 293.5 827.5Q236 807 164 772V959Q229 995 303.0 1017.0Q377 1039 455 1039Q625 1039 692.0 950.0Q759 861 721 668ZM856 1303Q856 1267 842.0 1236.0Q828 1205 804.5 1182.5Q781 1160 750.5 1147.5Q720 1135 686 1135Q651 1135 622.0 1147.5Q593 1160 572.0 1180.5Q551 1201 539.5 1228.5Q528 1256 528 1286Q528 1322 542.0 1352.5Q556 1383 580.0 1405.5Q604 1428 635.0 1441.0Q666 1454 700 1454Q736 1454 764.5 1441.5Q793 1429 813.5 1408.0Q834 1387 845.0 1360.0Q856 1333 856 1303Z',
  ],
};

function parsePath(d) {
  const contours = [];
  let cur = null, x = 0, y = 0, sx = 0, sy = 0;
  const tok = d.match(/[MLQHVZ]|-?[\d.]+/gi) || [];
  let i = 0, cmd = '';
  const num = () => parseFloat(tok[i++]);
  const close = () => { if (cur && cur.length > 2) contours.push(cur); cur = null; };
  while (i < tok.length) {
    if (/[A-Za-z]/.test(tok[i])) cmd = tok[i++].toUpperCase();
    if (cmd === 'M') { close(); x = sx = num(); y = sy = num(); cur = [[x, y]]; cmd = 'L'; }
    else if (cmd === 'L') { x = num(); y = num(); cur.push([x, y]); }
    else if (cmd === 'H') { x = num(); cur.push([x, y]); }
    else if (cmd === 'V') { y = num(); cur.push([x, y]); }
    else if (cmd === 'Q') {
      const cx = num(), cy = num(), ex = num(), ey = num();
      const N = 16;
      for (let k = 1; k <= N; k++) {
        const t = k / N, u = 1 - t;
        cur.push([u * u * x + 2 * u * t * cx + t * t * ex, u * u * y + 2 * u * t * cy + t * t * ey]);
      }
      x = ex; y = ey;
    } else if (cmd === 'Z') { close(); x = sx; y = sy; cmd = ''; }
    else throw new Error('unknown path command: ' + cmd);
  }
  close();
  return contours;
}

function textContours(set, s, ox, oy) {
  const out = [];
  GLYPHS[set].forEach((d, g) => {
    parsePath(d).forEach((c) => out.push(c.map(([px, py]) => [ox + (px + g * LOGO.advance) * s, oy - py * s])));
  });
  return out;
}

function tileContours(size, radius) {
  if (!radius) return [[[0, 0], [size, 0], [size, size], [0, size]]];
  const r = radius, pts = [];
  const corner = (cx, cy, from) => {
    const N = Math.max(8, Math.ceil(r / 2));
    for (let k = 0; k <= N; k++) {
      const a = (from + (90 * k) / N) * Math.PI / 180;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  };
  corner(size - r, r, -90); corner(size - r, size - r, 0); corner(r, size - r, 90); corner(r, r, 180);
  return [pts];
}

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
      for (let a = 1; a < n; a++) {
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
        else if (winding === 0) {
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

function compose(size, radius, text, full) {
  const tile = full ? null : coverage(tileContours(size, radius), size, 32);
  const mark = coverage(text, size, 32);
  const img = Buffer.alloc(size * size * 4);
  for (let p = 0; p < size * size; p++) {
    const a = tile ? Math.min(1, tile[p]) : 1;
    const m = Math.min(a, mark[p]);
    img[p * 4] = Math.round(TILE[0] * (a - m) + MARK[0] * m);
    img[p * 4 + 1] = Math.round(TILE[1] * (a - m) + MARK[1] * m);
    img[p * 4 + 2] = Math.round(TILE[2] * (a - m) + MARK[2] * m);
    img[p * 4 + 3] = Math.round(a * 255);
  }
  return img;
}

function render(file, size, opts) {
  const k = size / LOGO.size;
  const text = textContours(opts.glyphs, opts.fontScale * k, opts.x * k, opts.baseline * k);
  const bytes = writePng(path.join(OUT, file), size, size, compose(size, opts.full ? 0 : LOGO.radius * k, text, !!opts.full));
  console.log(file + '  ' + size + 'x' + size + '  ' + bytes + ' bytes');
}

const AS_IS = { glyphs: 'italic', fontScale: LOGO.font / LOGO.upm, x: LOGO.x, baseline: LOGO.baseline };

function textBox(set) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  textContours(set, 1, 0, 0).forEach((c) => c.forEach(([x, y]) => {
    box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
  }));
  return box;
}
function centered(set, width) {
  const b = textBox(set);
  const s = (width * LOGO.size) / (b[2] - b[0]);
  return { glyphs: set, fontScale: s, x: LOGO.size / 2 - ((b[0] + b[2]) / 2) * s, baseline: LOGO.size / 2 - ((b[1] + b[3]) / 2) * s };
}

render('icon-192.png', 192, AS_IS);
render('icon-512.png', 512, AS_IS);
render('icon-maskable-512.png', 512, Object.assign({}, AS_IS, { full: true }));
render('apple-touch-icon.png', 180, Object.assign({}, AS_IS, { full: true }));
render('favicon-48.png', 48, AS_IS);
render('favicon-16.png', 16, centered('bold', 0.82));
console.log('done -> ' + OUT);

function textPathD() {
  return GLYPHS.italic.map((d, g) => '<path transform="translate(' + (LOGO.x + g * LOGO.advance * LOGO.font / LOGO.upm).toFixed(2) + ' ' + LOGO.baseline +
    ') scale(' + (LOGO.font / LOGO.upm).toFixed(5) + ' ' + (-LOGO.font / LOGO.upm).toFixed(5) + ')" d="' + d + '"/>').join('');
}
function logoSvg() {
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 165 165" width="165" height="165" role="img" aria-label="ساعت کار">\n' +
    '  <!-- آیکون اپ آفلاین «ساعت کار»: «ti» سفید روی کاشیِ زمردی (#0f766e). -->\n' +
    '  <rect width="165" height="165" rx="46.5" fill="' + TILE_HEX + '"/>\n' +
    '  <g fill="#fff">' + textPathD() + '</g>\n' +
    '</svg>\n';
}
if (SVG_OUT) { fs.writeFileSync(SVG_OUT, logoSvg()); console.log('svg -> ' + SVG_OUT); }
