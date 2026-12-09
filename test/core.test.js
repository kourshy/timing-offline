'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const J = require('../js/jalali.js');
const DB = require('../js/db.js');
const X = require('../js/xlsx.js');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (err) {
    failed++;
    console.error('FAIL:', name);
    console.error('  ', err && err.stack ? err.stack : err);
  }
}

// ---------- تقویم جلالی و زمان ----------
test('Jalali round-trip across leap and non-leap years', () => {
  assert.strictEqual(J.monthLength(1403, 12), 30); // 1403 کبیسه است
  assert.strictEqual(J.monthLength(1404, 12), 29);
  assert.strictEqual(J.monthLength(1405, 12), 29);
  const start = J.j2d(1403, 1, 1);
  for (let i = 0; i < 1200; i++) {
    const j = J.d2j(start + i);
    assert.strictEqual(J.j2d(j.jy, j.jm, j.jd), start + i);
  }
});

test('Tehran offline date matches known UTC timestamps', () => {
  // 2026-03-21 00:00 UTC -> 2026-03-21 03:30 Tehran -> 1405/01/01
  const nowruz = J.tehranToday(new Date('2026-03-21T00:00:00Z'));
  assert.deepStrictEqual(nowruz, { jy: 1405, jm: 1, jd: 1 });
  // 2026-03-20 21:00 UTC -> 2026-03-21 00:30 Tehran -> 1405/01/01!
  const justAfterMidnightTehran = J.tehranToday(new Date('2026-03-20T21:00:00Z'));
  assert.deepStrictEqual(justAfterMidnightTehran, { jy: 1405, jm: 1, jd: 1 });
});

test('Worked minutes handles normal and overnight shifts', () => {
  assert.strictEqual(J.workedMinutes('09:15', '17:45'), 510);
  assert.strictEqual(J.workedMinutes('22:00', '01:30'), 210);
  assert.strictEqual(J.normalizeTime('9:5'), '09:05');
  assert.strictEqual(J.normalizeTime('24:00'), null);
  assert.strictEqual(J.normalizeTime(''), '');
});

test('Preset ranges cover all presets including all-time', () => {
  const today = { jy: 1405, jm: 9, jd: 18 };
  const week = J.presetRange('week', today);
  assert.strictEqual(J.weekday(week.from), 6); // شنبه
  assert.deepStrictEqual(week.to, today);

  const lastMonth = J.presetRange('lastMonth', { jy: 1405, jm: 1, jd: 10 });
  assert.deepStrictEqual(lastMonth.from, { jy: 1404, jm: 12, jd: 1 });
  assert.deepStrictEqual(lastMonth.to, { jy: 1404, jm: 12, jd: 29 });

  const all = J.presetRange('all', today, { jy: 1404, jm: 5, jd: 3 });
  assert.deepStrictEqual(all.from, { jy: 1404, jm: 5, jd: 3 });
  assert.deepStrictEqual(all.to, today);
});

// ---------- اعتبارسنجی و نرمال‌سازی رکورد ----------
test('validateEntry enforces date, time, and content rules', () => {
  const today = { jy: 1405, jm: 9, jd: 18 };
  assert.ok(DB.validateEntry({ jy: 1405, jm: 9, jd: 19, start: '09:00' }, today).includes('آینده'));
  assert.ok(DB.validateEntry({ jy: 1405, jm: 9, jd: 18, end: '17:00' }, today).includes('شروع'));
  assert.ok(DB.validateEntry({ jy: 1405, jm: 9, jd: 18 }, today).includes('حداقل'));

  // روز فقط ساعت شروع
  assert.strictEqual(DB.validateEntry({ jy: 1405, jm: 9, jd: 18, start: '09:00' }, today), '');
  // روز فقط پروژه بدون ساعت
  assert.strictEqual(DB.validateEntry({ jy: 1405, jm: 9, jd: 18, items: [{ project: 'درگاه پرداخت', note: '' }] }, today), '');
  // روز مرخصی (فقط توضیح کلی)
  assert.strictEqual(DB.validateEntry({ jy: 1405, jm: 9, jd: 18, generalNote: 'مرخصی استحقاقی' }, today), '');
});

test('normalizeEntry deduplicates project names and merges notes cleanly', () => {
  const e = DB.normalizeEntry({
    jy: 1405, jm: 9, jd: 18,
    start: '9:5', end: '17:30',
    items: [
      { projectId: 'p1', project: 'درگاه پرداخت', note: 'بخش اول' },
      { projectId: 'p2', project: 'درگاه  پرداخت', note: 'بخش دوم' },
      { projectId: 'p3', project: 'هوش مصنوعی', note: '' },
    ],
    generalNote: 'جلسه عمومی',
  });
  assert.strictEqual(e.key, '1405/09/18');
  assert.strictEqual(e.start, '09:05');
  assert.strictEqual(e.items.length, 2);
  assert.strictEqual(e.items[0].note, 'بخش اول\nبخش دوم');
  assert.strictEqual(e.items[1].project, 'هوش مصنوعی');
  assert.strictEqual(e.generalNote, 'جلسه عمومی');
});

// ---------- ادغام هوشمند پشتیبان JSON ----------
test('planBackupMerge merges entries by updatedAt and deduplicates projects by Persian normalized name', () => {
  const current = {
    profile: { name: 'علی رضایی', position: 'پژوهشگر', createdAt: 100 },
    projects: [
      { id: 'p_local_1', name: 'درگاه پرداخت', color: '#0f766e', archived: false, lastUsedAt: 200 },
    ],
    entries: [
      {
        key: '1405/09/10', jy: 1405, jm: 9, jd: 10, start: '09:00', end: '17:00',
        items: [{ projectId: 'p_local_1', project: 'درگاه پرداخت', note: 'نسخه جدید محلی' }],
        generalNote: '', updatedAt: 500,
      },
      {
        key: '1405/09/11', jy: 1405, jm: 9, jd: 11, start: '10:00', end: '16:00',
        items: [], generalNote: 'قدیمی', updatedAt: 100,
      },
    ],
  };

  const incoming = {
    app: 'saatkar-offline',
    version: 1,
    profile: { name: 'نام دیگر', position: '' },
    projects: [
      // نام مشابه با ي عربی و id متفاوت -> باید به p_local_1 نگاشت شود
      { id: 'p_other_1', name: 'درگاه پرداخت', color: '#2563eb', archived: false, lastUsedAt: 300 },
      { id: 'p_other_2', name: 'پروژه جدید', color: '#7c3aed', archived: false, lastUsedAt: 350 },
    ],
    entries: [
      // قدیمی‌تر از نسخه محلی -> نباید روی نسخه محلی بنشیند
      {
        key: '1405/09/10', jy: 1405, jm: 9, jd: 10, start: '08:00', end: '14:00',
        items: [], generalNote: 'قدیمی‌تر', updatedAt: 200,
      },
      // جدیدتر از نسخه محلی -> باید به‌روز شود
      {
        key: '1405/09/11', jy: 1405, jm: 9, jd: 11, start: '09:00', end: '18:00',
        items: [{ projectId: 'p_other_1', project: 'درگاه پرداخت', note: 'آپدیت از لپ‌تاپ' }],
        generalNote: '', updatedAt: 600,
      },
      // روز جدید -> باید اضافه شود
      {
        key: '1405/09/12', jy: 1405, jm: 9, jd: 12, start: '09:30', end: '17:30',
        items: [{ projectId: 'p_other_2', project: 'پروژه جدید', note: 'شروع فاز ۱' }],
        generalNote: '', updatedAt: 700,
      },
    ],
  };

  const plan = DB.planBackupMerge(current, incoming, 'merge');
  assert.strictEqual(plan.ok, true);
  assert.strictEqual(plan.profile.name, 'علی رضایی'); // پروفایل فعلی حفظ شد
  assert.strictEqual(plan.projects.length, 2); // تکرار پروژه ایجاد نشد
  assert.strictEqual(plan.entries.length, 3);
  assert.strictEqual(plan.stats.addedEntries, 1);
  assert.strictEqual(plan.stats.updatedEntries, 1);
  assert.strictEqual(plan.stats.keptEntries, 1);

  const byKey = new Map(plan.entries.map((e) => [e.key, e]));
  assert.strictEqual(byKey.get('1405/09/10').items[0].note, 'نسخه جدید محلی');
  assert.strictEqual(byKey.get('1405/09/11').items[0].projectId, 'p_local_1');
  assert.strictEqual(byKey.get('1405/09/12').items[0].project, 'پروژه جدید');

  // فایل نامعتبر
  assert.strictEqual(DB.planBackupMerge(current, { app: 'other-app' }, 'merge').ok, false);
});

// ---------- تولید و اعتبارسنجی فایل اکسل ۲ شیته ----------
test('buildXlsx produces valid 2-sheet OOXML with formulas, totals, project breakdown, and injection protection', () => {
  const rows = [
    {
      key: '1405/09/15', jy: 1405, jm: 9, jd: 15,
      start: '09:00', end: '17:30',
      items: [
        { projectId: 'p1', project: 'درگاه پرداخت', note: 'تکمیل مستند <فنی> & بررسی API' },
        { projectId: 'p2', project: 'بنچمارک هوش مصنوعی', note: '=SUM(A1:A5) تست محافظت فرمول' },
      ],
      generalNote: 'جلسه هفتگی تیم',
    },
    {
      key: '1405/09/16', jy: 1405, jm: 9, jd: 16,
      start: '', end: '',
      items: [],
      generalNote: 'مرخصی استحقاقی\u0000با کاراکتر کنترلی',
    },
    {
      key: '1405/09/17', jy: 1405, jm: 9, jd: 17,
      start: '22:00', end: '01:00',
      items: [
        { projectId: 'p1', project: 'درگاه پرداخت', note: 'استقرار شبانه' },
      ],
      generalNote: '',
    },
  ];

  const bytes = X.buildXlsx(rows, {
    from: { jy: 1405, jm: 9, jd: 1 },
    to: { jy: 1405, jm: 9, jd: 30 },
    profile: { name: 'علی رضایی', position: 'پژوهشگر' },
    today: { jy: 1405, jm: 9, jd: 18 },
  });

  assert.ok(bytes instanceof Uint8Array);
  assert.strictEqual(bytes[0], 0x50); // P
  assert.strictEqual(bytes[1], 0x4b); // K

  // ذخیره در پوشه موقت و بررسی کامل با Python zipfile + ElementTree (و openpyxl در صورت وجود)
  const tmpFile = path.join(os.tmpdir(), 'saatkar-test-' + Date.now() + '.xlsx');
  fs.writeFileSync(tmpFile, Buffer.from(bytes));
  try {
    const pyScript = [
      'import sys, zipfile, xml.etree.ElementTree as ET',
      'p = sys.argv[1]',
      'with zipfile.ZipFile(p, "r") as z:',
      '    bad = z.testzip()',
      '    assert bad is None, f"CRC error in {bad}"',
      '    names = set(z.namelist())',
      '    for req in ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]:',
      '        assert req in names, f"missing {req}"',
      '    for name in names:',
      '        ET.fromstring(z.read(name))',
      '    s1 = z.read("xl/worksheets/sheet1.xml").decode("utf-8")',
      '    s2 = z.read("xl/worksheets/sheet2.xml").decode("utf-8")',
      '    wb = z.read("xl/workbook.xml").decode("utf-8")',
      '    assert "گزارش روزانه" in wb and "تفکیک پروژه‌ها" in wb',
      '    assert "علی رضایی (پژوهشگر)" in s1',
      '    assert "SUM(E4:E6)" in s1',
      '    assert "جمع کل" in s1',
      '    assert "\\x00" not in s1 and "\\x00" not in s2',
      '    assert "> =SUM(A1:A5)" in s2, "formula injection must be neutralized in sheet2"',
      '    assert "autoFilter" in s2',
      '    # مجموع کارکرد: 8:30 (510m) + 3:00 (180m) = 690m = 0.47916667 روز',
      '    assert "0.47916667" in s1, "total duration mismatch"',
      '    try:',
      '        import openpyxl',
      '        book = openpyxl.load_workbook(p, data_only=False)',
      '        assert book.sheetnames == ["گزارش روزانه", "تفکیک پروژه‌ها"]',
      '        ws1 = book["گزارش روزانه"]',
      '        ws2 = book["تفکیک پروژه‌ها"]',
      '        assert ws1["A4"].value == "1405/09/15"',
      '        assert ws1["E7"].value == "=SUM(E4:E6)"',
      '        assert ws2.max_row == 7  # 2 header + 5 detail rows (2 proj + 1 gen + 1 gen + 1 proj)',
      '        print("OPENPYXL_OK")',
      '    except ImportError:',
      '        print("STDLIB_OK")',
    ].join('\n');

    const pyCmd = process.platform === 'win32' ? 'python' : 'python3';
    const out = execFileSync(pyCmd, ['-I', '-c', pyScript, tmpFile], { encoding: 'utf8' }).trim();
    assert.ok(out === 'OPENPYXL_OK' || out === 'STDLIB_OK', 'unexpected validator output: ' + out);
  } finally {
    try { fs.unlinkSync(tmpFile); } catch (e) { /* ignore */ }
  }
});

test('buildFilename formats Persian name safely without invalid path chars', () => {
  const fn = X.buildFilename({ jy: 1405, jm: 9, jd: 1 }, { jy: 1405, jm: 9, jd: 30 }, 'علی / رضایی*');
  assert.strictEqual(fn, 'ساعت-کاری_علی رضایی_1405-09-01_تا_1405-09-30.xlsx');
});

// ---------- لوگو و آیکون‌های برند ----------
test('In-app logo matches brand/mark.svg and generated icons carry the brand colors', () => {
  const root = path.join(__dirname, '..');
  const mark = fs.readFileSync(path.join(root, 'brand', 'mark.svg'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js', 'app.js'), 'utf8');
  // هر خطِ داخل نشانِ SVG باید عیناً در ثابتِ LOGO باشد
  const inner = mark.replace(/<!--[\s\S]*?-->/, '').replace(/<svg[^>]*>/, '').replace(/<\/svg>/, '')
    .split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  assert.ok(inner.length >= 2);
  inner.forEach((line) => assert.ok(app.includes("'" + line + "'"), 'LOGO is missing: ' + line));

  // آیکون‌ها با فیلترِ «هیچ» نوشته می‌شوند؛ پیکسل‌ها مستقیم از داده‌ی بازشده خوانده می‌شوند
  function pixels(name) {
    const buf = fs.readFileSync(path.join(root, 'icons', name));
    assert.strictEqual(buf.readUInt32BE(0), 0x89504e47, name + ' is not a PNG');
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    const idat = [];
    for (let pos = 8; pos + 12 <= buf.length;) {
      const len = buf.readUInt32BE(pos);
      if (buf.toString('ascii', pos + 4, pos + 8) === 'IDAT') idat.push(buf.subarray(pos + 8, pos + 8 + len));
      pos += 12 + len;
    }
    const raw = zlib.inflateSync(Buffer.concat(idat));
    const row = 1 + w * 4;
    return { w, h, at: (x, y) => Array.from(raw.subarray(y * row + 1 + x * 4, y * row + 5 + x * 4)) };
  }

  const ORANGE = [246, 149, 32, 255]; // #f69520
  const icon = pixels('icon-512.png');
  assert.deepStrictEqual([icon.w, icon.h], [512, 512]);
  assert.deepStrictEqual(icon.at(256, 460), ORANGE);            // پس‌زمینه‌ی نارنجی
  assert.deepStrictEqual(icon.at(153, 235), [255, 255, 255, 255]); // موجِ سفید
  assert.deepStrictEqual(icon.at(304, 141), [15, 118, 110, 255]);  // نقطه‌ی زمردی
  assert.strictEqual(icon.at(0, 0)[3], 0);                      // بیرونِ دایره شفاف است

  const square = pixels('icon-maskable-512.png');
  assert.deepStrictEqual(square.at(0, 0), ORANGE);              // ماسک‌پذیر: مربعِ کاملِ بی‌شفافیت

  [['icon-192.png', 192], ['apple-touch-icon.png', 180], ['favicon-48.png', 48], ['favicon-32.png', 32], ['favicon-16.png', 16]]
    .forEach(([name, size]) => {
      const p = pixels(name);
      assert.deepStrictEqual([p.w, p.h], [size, size], name);
    });
});

console.log('Tests finished: ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exit(1);
