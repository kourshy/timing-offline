/* سازنده‌ی فایل اکسل (.xlsx) دو‌شیته کاملاً داخل مرورگر (بدون هیچ وابستگی)
   - شیت ۱ (گزارش روزانه): هر روز یک ردیف با ساعت شروع/اتمام/فرمول کارکرد، پروژه‌ها، شرح اقدامات تفکیک‌شده و ردیف جمع کل
   - شیت ۲ (تفکیک پروژه‌ها): هر (روز × پروژه) یک ردیف با AutoFilter برای فیلتر سریع روی پروژه‌ها
   - ارسال مستقیم روی موبایل با Web Share API و دانلود خودکار روی دسکتاپ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./jalali.js'));
  } else {
    root.XlsxExport = factory(root.Jalali);
  }
})(typeof self !== 'undefined' ? self : this, function (J) {
  'use strict';

  var XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  var XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) {
        var lo = str.charCodeAt(++i);
        c = 0x10000 + ((c - 0xD800) << 10) + (lo - 0xDC00);
      }
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return new Uint8Array(out);
  }

  // بایگانی ZIP با روش ذخیره (STORE)؛ ساختار پایه فایل .xlsx
  function zipStore(files) {
    var parts = [];
    var central = [];
    var offset = 0;

    function u16(arr, v) { arr.push(v & 255, (v >> 8) & 255); }
    function u32(arr, v) { arr.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255); }

    files.forEach(function (f) {
      var name = utf8Bytes(f.name);
      var data = f.data;
      var crc = crc32(data);

      var loc = [0x50, 0x4b, 3, 4, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      u32(loc, crc); u32(loc, data.length); u32(loc, data.length); u16(loc, name.length); u16(loc, 0);
      parts.push(new Uint8Array(loc), name, data);

      var cd = [0x50, 0x4b, 1, 2, 20, 0, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      u32(cd, crc); u32(cd, data.length); u32(cd, data.length); u16(cd, name.length);
      u16(cd, 0); u16(cd, 0); u16(cd, 0); u16(cd, 0); u32(cd, 0); u32(cd, offset);
      central.push(new Uint8Array(cd), name);

      offset += loc.length + name.length + data.length;
    });

    var centralSize = central.reduce(function (a, x) { return a + x.length; }, 0);
    var eocd = [0x50, 0x4b, 5, 6, 0, 0, 0, 0];
    u16(eocd, files.length); u16(eocd, files.length); u32(eocd, centralSize); u32(eocd, offset); u16(eocd, 0);
    parts = parts.concat(central, [new Uint8Array(eocd)]);

    var totalLen = parts.reduce(function (a, x) { return a + x.length; }, 0);
    var out = new Uint8Array(totalLen);
    var pos = 0;
    parts.forEach(function (a) { out.set(a, pos); pos += a.length; });
    return out;
  }

  // پاک‌سازی نویسه‌های کنترلی غیرمجاز در XML 1.0 و ایمن‌سازی برای اکسل
  function xmlSafe(str) {
    return String(str === undefined || str === null ? '' : str)
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  }

  function xmlEscape(str) {
    return xmlSafe(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // جلوگیری از اجرای ناخواسته‌ی فرمول در اکسل وقتی متن کاربر با = + - @ شروع شود
  function safeCellText(str) {
    var t = xmlSafe(str);
    return /^[=+\-@\t]/.test(t) ? ' ' + t : t;
  }

  function strCell(ref, text, style) {
    var safe = safeCellText(text);
    var preserve = /^\s|\s$|\n/.test(safe) ? ' xml:space="preserve"' : '';
    return '<c r="' + ref + '" t="inlineStr"' + (style !== undefined ? ' s="' + style + '"' : '') +
      '><is><t' + preserve + '>' + xmlEscape(safe) + '</t></is></c>';
  }

  function timeCell(ref, hhmm, style) {
    if (!/^\d{1,2}:\d{2}$/.test(String(hhmm || ''))) {
      return '<c r="' + ref + '"' + (style !== undefined ? ' s="' + style + '"' : '') + '/>';
    }
    return '<c r="' + ref + '" s="' + style + '"><v>' + (J.toMin(hhmm) / 1440).toFixed(8) + '</v></c>';
  }

  // محاسبه ارتفاع تقریبی ردیف با توجه به خطوط متن و عرض ستون (برای نمایش تمیز در اکسل)
  function estimateRowHeight(textsWithWidths) {
    var maxLines = 1;
    textsWithWidths.forEach(function (pair) {
      var text = String(pair[0] || '');
      var charsPerLine = pair[1] || 40;
      if (!text) return;
      var lines = 0;
      text.split('\n').forEach(function (seg) {
        lines += Math.max(1, Math.ceil(seg.length / charsPerLine));
      });
      if (lines > maxLines) maxLines = lines;
    });
    return Math.min(260, Math.max(21, maxLines * 17 + 6));
  }

  function formatDayProjectsText(entry) {
    var items = entry.items || [];
    if (!items.length) return entry.generalNote ? 'عمومی / متفرقه' : '';
    return items.map(function (it) { return it.project; }).join('\n');
  }

  function formatDayDetailsText(entry) {
    var lines = [];
    var items = entry.items || [];
    items.forEach(function (it) {
      if (it.note) lines.push('• ' + it.project + ': ' + it.note);
      else lines.push('• ' + it.project);
    });
    if (entry.generalNote) {
      if (items.length) lines.push('• توضیحات کلی: ' + entry.generalNote);
      else lines.push(entry.generalNote);
    }
    return lines.join('\n');
  }

  /**
   * ساخت بایت‌های فایل .xlsx دو‌شیته
   * @param {Array} rows رکوردهای مرتب‌شده در بازه
   * @param {Object} opts { from, to, profile, today }
   */
  function buildXlsx(rows, opts) {
    opts = opts || {};
    var sorted = (rows || []).slice().sort(function (a, b) { return J.num(a) - J.num(b); });
    var profile = opts.profile || {};
    var who = profile.name ? (profile.position ? profile.name + ' (' + profile.position + ')' : profile.name) : '';
    var rangeText = (opts.from && opts.to)
      ? 'از ' + J.keyOf(opts.from) + ' تا ' + J.keyOf(opts.to)
      : (sorted.length ? 'از ' + sorted[0].key + ' تا ' + sorted[sorted.length - 1].key : '');
    var genDate = J.keyOf(opts.today || J.tehranToday());

    // آمار خلاصه بازه برای سطرهای عنوان و جمع کل
    var workedDays = 0;
    var totalMins = 0;
    var uniqueProjects = [];
    var seenProj = Object.create(null);
    sorted.forEach(function (d) {
      var m = d.start && d.end ? J.workedMinutes(d.start, d.end) : 0;
      if (m > 0) { workedDays++; totalMins += m; }
      (d.items || []).forEach(function (it) {
        if (it.project && !seenProj[it.project]) {
          seenProj[it.project] = true;
          uniqueProjects.push(it.project);
        }
      });
    });

    // ---------- شیت ۱: گزارش روزانه ----------
    var title1 = 'گزارش ساعت کاری' + (who ? ' — ' + who : '') + (rangeText ? ' | ' + rangeText : '');
    var meta1 = 'روزهای ثبت‌شده: ' + sorted.length + ' روز  |  روزهای دارای ساعت: ' + workedDays + ' روز  |  تاریخ تهیه گزارش: ' + genDate;
    var head1 = ['تاریخ', 'روز', 'ساعت شروع', 'ساعت اتمام', 'میزان کارکرد', 'پروژه‌ها', 'شرح اقدامات'];

    var dataStartRow = 4;
    var lastDataRow = dataStartRow + Math.max(sorted.length, 1) - 1;
    var totalRow = lastDataRow + 1;

    var s1 = XML_HEAD + '\n' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<dimension ref="A1:G' + totalRow + '"/>' +
      '<sheetViews><sheetView rightToLeft="1" tabSelected="1" workbookViewId="0">' +
      '<pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/>' +
      '</sheetView></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="21"/>' +
      '<cols>' +
      '<col min="1" max="1" width="14" customWidth="1"/>' +
      '<col min="2" max="2" width="13" customWidth="1"/>' +
      '<col min="3" max="4" width="13" customWidth="1"/>' +
      '<col min="5" max="5" width="15" customWidth="1"/>' +
      '<col min="6" max="6" width="26" customWidth="1"/>' +
      '<col min="7" max="7" width="56" customWidth="1"/>' +
      '</cols>' +
      '<sheetData>' +
      '<row r="1" ht="28" customHeight="1">' + strCell('A1', title1, 6) + '<c r="B1" s="6"/><c r="C1" s="6"/><c r="D1" s="6"/><c r="E1" s="6"/><c r="F1" s="6"/><c r="G1" s="6"/></row>' +
      '<row r="2" ht="21" customHeight="1">' + strCell('A2', meta1, 7) + '<c r="B2" s="7"/><c r="C2" s="7"/><c r="D2" s="7"/><c r="E2" s="7"/><c r="F2" s="7"/><c r="G2" s="7"/></row>' +
      '<row r="3" ht="26" customHeight="1">' + head1.map(function (h, i) {
        return strCell(String.fromCharCode(65 + i) + '3', h, 1);
      }).join('') + '</row>';

    if (!sorted.length) {
      s1 += '<row r="4" ht="24" customHeight="1">' + strCell('A4', 'رکوردی در این بازه ثبت نشده است.', 4) +
        '<c r="B4" s="4"/><c r="C4" s="4"/><c r="D4" s="4"/><c r="E4" s="4"/><c r="F4" s="4"/><c r="G4" s="4"/></row>';
    } else {
      sorted.forEach(function (d, idx) {
        var r = dataStartRow + idx;
        var hasRange = /^\d{1,2}:\d{2}$/.test(d.start || '') && /^\d{1,2}:\d{2}$/.test(d.end || '');
        var mins = hasRange ? J.workedMinutes(d.start, d.end) : 0;
        var projText = formatDayProjectsText(d);
        var detailsText = formatDayDetailsText(d);
        var ht = estimateRowHeight([[projText, 22], [detailsText, 48]]);
        var durFormula = 'IF(OR(C' + r + '="",D' + r + '=""),"",MOD(D' + r + '-C' + r + ',1))';
        var durCell = hasRange
          ? '<c r="E' + r + '" s="3"><f>' + xmlEscape(durFormula) + '</f><v>' + (mins / 1440).toFixed(8) + '</v></c>'
          : '<c r="E' + r + '" s="3"><f>' + xmlEscape(durFormula) + '</f></c>';

        s1 += '<row r="' + r + '" ht="' + ht + '" customHeight="1">' +
          strCell('A' + r, d.key, 4) +
          strCell('B' + r, J.WEEKDAYS[J.weekday(d)], 4) +
          timeCell('C' + r, d.start, 2) +
          timeCell('D' + r, d.end, 2) +
          durCell +
          strCell('F' + r, projText, 5) +
          strCell('G' + r, detailsText, 5) +
          '</row>';
      });
    }

    // ردیف جمع کل
    var sumCell = sorted.length
      ? '<c r="E' + totalRow + '" s="9"><f>SUM(E' + dataStartRow + ':E' + lastDataRow + ')</f><v>' + (totalMins / 1440).toFixed(8) + '</v></c>'
      : '<c r="E' + totalRow + '" s="9"><v>0</v></c>';
    var projSummary = uniqueProjects.length ? 'پروژه‌های این بازه: ' + uniqueProjects.join('، ') : '';
    var totalHt = estimateRowHeight([[projSummary, 48]]);
    s1 += '<row r="' + totalRow + '" ht="' + Math.max(25, totalHt) + '" customHeight="1">' +
      strCell('A' + totalRow, 'جمع کل', 8) +
      '<c r="B' + totalRow + '" s="8"/><c r="C' + totalRow + '" s="8"/><c r="D' + totalRow + '" s="8"/>' +
      sumCell +
      strCell('F' + totalRow, workedDays + ' روز کاری', 8) +
      strCell('G' + totalRow, projSummary, 10) +
      '</row>';

    s1 += '</sheetData>' +
      '<mergeCells count="3">' +
      '<mergeCell ref="A1:G1"/>' +
      '<mergeCell ref="A2:G2"/>' +
      '<mergeCell ref="A' + totalRow + ':D' + totalRow + '"/>' +
      '</mergeCells>' +
      '</worksheet>';

    // ---------- شیت ۲: تفکیک پروژه‌ها ----------
    var detailRows = [];
    sorted.forEach(function (d) {
      var wd = J.WEEKDAYS[J.weekday(d)];
      var hasRange = /^\d{1,2}:\d{2}$/.test(d.start || '') && /^\d{1,2}:\d{2}$/.test(d.end || '');
      var dayMins = hasRange ? J.workedMinutes(d.start, d.end) : null;
      var items = d.items || [];
      items.forEach(function (it) {
        detailRows.push({
          key: d.key,
          day: wd,
          project: it.project,
          note: it.note || '',
          dayMins: dayMins,
        });
      });
      if (d.generalNote) {
        detailRows.push({
          key: d.key,
          day: wd,
          project: 'عمومی / بدون پروژه',
          note: d.generalNote,
          dayMins: dayMins,
        });
      }
    });

    var title2 = 'تفکیک اقدامات بر اساس پروژه' + (who ? ' — ' + who : '') + (rangeText ? ' | ' + rangeText : '');
    var head2 = ['تاریخ', 'روز', 'نام پروژه', 'شرح اقدام', 'کارکرد کل روز'];
    var s2LastRow = 2 + Math.max(detailRows.length, 1);

    var s2 = XML_HEAD + '\n' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<dimension ref="A1:E' + s2LastRow + '"/>' +
      '<sheetViews><sheetView rightToLeft="1" workbookViewId="0">' +
      '<pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/>' +
      '</sheetView></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="21"/>' +
      '<cols>' +
      '<col min="1" max="1" width="14" customWidth="1"/>' +
      '<col min="2" max="2" width="13" customWidth="1"/>' +
      '<col min="3" max="3" width="26" customWidth="1"/>' +
      '<col min="4" max="4" width="56" customWidth="1"/>' +
      '<col min="5" max="5" width="15" customWidth="1"/>' +
      '</cols>' +
      '<sheetData>' +
      '<row r="1" ht="28" customHeight="1">' + strCell('A1', title2, 6) + '<c r="B1" s="6"/><c r="C1" s="6"/><c r="D1" s="6"/><c r="E1" s="6"/></row>' +
      '<row r="2" ht="26" customHeight="1">' + head2.map(function (h, i) {
        return strCell(String.fromCharCode(65 + i) + '2', h, 1);
      }).join('') + '</row>';

    if (!detailRows.length) {
      s2 += '<row r="3" ht="24" customHeight="1">' + strCell('A3', 'پروژه یا توضیحی در این بازه ثبت نشده است.', 4) +
        '<c r="B3" s="4"/><c r="C3" s="4"/><c r="D3" s="4"/><c r="E3" s="4"/></row>';
    } else {
      detailRows.forEach(function (item, idx) {
        var r = idx + 3;
        var ht = estimateRowHeight([[item.project, 22], [item.note, 48]]);
        var dur = item.dayMins !== null
          ? '<c r="E' + r + '" s="3"><v>' + (item.dayMins / 1440).toFixed(8) + '</v></c>'
          : '<c r="E' + r + '" s="3"/>';
        s2 += '<row r="' + r + '" ht="' + ht + '" customHeight="1">' +
          strCell('A' + r, item.key, 4) +
          strCell('B' + r, item.day, 4) +
          strCell('C' + r, item.project, 5) +
          strCell('D' + r, item.note, 5) +
          dur +
          '</row>';
      });
    }

    s2 += '</sheetData>' +
      '<autoFilter ref="A2:E' + s2LastRow + '"/>' +
      '<mergeCells count="1"><mergeCell ref="A1:E1"/></mergeCells>' +
      '</worksheet>';

    // ---------- استایل‌ها (پالتِ برند: نارنجی #F69520 با متنِ تیره؛ خوانا و تمیز در اکسل) ----------
    // s=0 پیش‌فرض | s=1 هدر جدول | s=2 ساعت hh:mm | s=3 مدت [h]:mm
    // s=4 متن وسط‌چین با حاشیه | s=5 متن چندخطی راست‌چین با حاشیه
    // s=6 نوار عنوان بالا | s=7 نوار اطلاعات متا | s=8 جمع کل متن وسط | s=9 جمع کل زمان | s=10 جمع کل متن راست
    var stylesXml = XML_HEAD +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<numFmts count="2">' +
      '<numFmt numFmtId="164" formatCode="hh:mm"/>' +
      '<numFmt numFmtId="165" formatCode="[h]:mm"/>' +
      '</numFmts>' +
      '<fonts count="4">' +
      '<font><sz val="11"/><color rgb="FF1C2725"/><name val="Tahoma"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FF231A08"/><name val="Tahoma"/></font>' +
      '<font><b/><sz val="12"/><color rgb="FF1C2725"/><name val="Tahoma"/></font>' +
      '<font><sz val="10"/><color rgb="FF5B6B68"/><name val="Tahoma"/></font>' +
      '</fonts>' +
      '<fills count="5">' +
      '<fill><patternFill patternType="none"/></fill>' +
      '<fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFF69520"/><bgColor indexed="64"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFFDF0DC"/><bgColor indexed="64"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFFBF4E8"/><bgColor indexed="64"/></patternFill></fill>' +
      '</fills>' +
      '<borders count="2">' +
      '<border><left/><right/><top/><bottom/><diagonal/></border>' +
      '<border>' +
      '<left style="thin"><color rgb="FFF0DCC0"/></left>' +
      '<right style="thin"><color rgb="FFF0DCC0"/></right>' +
      '<top style="thin"><color rgb="FFF0DCC0"/></top>' +
      '<bottom style="thin"><color rgb="FFF0DCC0"/></bottom>' +
      '<diagonal/>' +
      '</border>' +
      '</borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="11">' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
      '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
      '<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>' +
      '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
      '<xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
      '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
      '<xf numFmtId="165" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' +
      '<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>' +
      '</cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>';

    var files = [
      {
        name: '[Content_Types].xml',
        data: utf8Bytes(XML_HEAD +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
          '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
          '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
          '</Types>'),
      },
      {
        name: '_rels/.rels',
        data: utf8Bytes(XML_HEAD +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
          '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
          '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
          '</Relationships>'),
      },
      {
        name: 'docProps/core.xml',
        data: utf8Bytes(XML_HEAD +
          '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
          'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
          'xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
          '<dc:title>' + xmlEscape(title1) + '</dc:title>' +
          '<dc:creator>' + xmlEscape(profile.name || 'ساعت کار') + '</dc:creator>' +
          '</cp:coreProperties>'),
      },
      {
        name: 'docProps/app.xml',
        data: utf8Bytes(XML_HEAD +
          '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">' +
          '<Application>SaatKar Offline</Application></Properties>'),
      },
      {
        name: 'xl/workbook.xml',
        data: utf8Bytes(XML_HEAD +
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
          '<sheets>' +
          '<sheet name="' + xmlEscape('گزارش روزانه') + '" sheetId="1" r:id="rId1"/>' +
          '<sheet name="' + xmlEscape('تفکیک پروژه‌ها') + '" sheetId="2" r:id="rId2"/>' +
          '</sheets></workbook>'),
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        data: utf8Bytes(XML_HEAD +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
          '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>' +
          '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
          '</Relationships>'),
      },
      { name: 'xl/styles.xml', data: utf8Bytes(stylesXml) },
      { name: 'xl/worksheets/sheet1.xml', data: utf8Bytes(s1) },
      { name: 'xl/worksheets/sheet2.xml', data: utf8Bytes(s2) },
    ];

    return zipStore(files);
  }

  function buildFilename(from, to, who) {
    var cleanWho = String(who || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
    var f = J.keyOf(from).replace(/\//g, '-');
    var t = J.keyOf(to).replace(/\//g, '-');
    var name = 'ساعت-کاری' + (cleanWho ? '_' + cleanWho : '') + '_' + f + '_تا_' + t + '.xlsx';
    return name.replace(/[\\/:*?"<>|]+/g, ' ').trim();
  }

  function downloadBytes(bytes, filename, mime) {
    var blob = new Blob([bytes], { type: mime || XLSX_MIME });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 30000);
  }

  function canShareXlsx() {
    if (typeof navigator === 'undefined' || typeof File === 'undefined') return false;
    if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false;
    try {
      var probe = new File([new Uint8Array([80, 75])], 'test.xlsx', { type: XLSX_MIME });
      return !!navigator.canShare({ files: [probe] });
    } catch (err) {
      return false;
    }
  }

  // mode: 'share' (ارسال مستقیم موبایل با fallback دانلود) | 'download'
  function exportExcel(from, to, list, profile, mode) {
    var rows = (list || []).filter(function (d) {
      return J.num(d) >= J.num(from) && J.num(d) <= J.num(to);
    }).sort(function (a, b) { return J.num(a) - J.num(b); });

    if (!rows.length) {
      return Promise.resolve({ ok: false, empty: true, error: 'در این بازه رکوردی برای خروجی گرفتن نیست.' });
    }

    var bytes;
    var filename = buildFilename(from, to, profile && profile.name);
    try {
      bytes = buildXlsx(rows, { from: from, to: to, profile: profile, today: J.tehranToday() });
    } catch (err) {
      return Promise.resolve({ ok: false, error: 'ساخت فایل اکسل انجام نشد.' });
    }

    if (mode === 'share' && canShareXlsx()) {
      try {
        var file = new File([bytes], filename, { type: XLSX_MIME });
        return navigator.share({
          files: [file],
          title: filename.replace(/\.xlsx$/i, ''),
          text: 'گزارش ساعت کاری' + (profile && profile.name ? ' — ' + profile.name : ''),
        }).then(function () {
          return { ok: true, method: 'share', filename: filename, count: rows.length };
        }).catch(function (err) {
          if (err && err.name === 'AbortError') return { ok: false, cancelled: true };
          downloadBytes(bytes, filename, XLSX_MIME);
          return { ok: true, method: 'download', filename: filename, count: rows.length };
        });
      } catch (err) {
        downloadBytes(bytes, filename, XLSX_MIME);
        return Promise.resolve({ ok: true, method: 'download', filename: filename, count: rows.length });
      }
    }

    downloadBytes(bytes, filename, XLSX_MIME);
    return Promise.resolve({ ok: true, method: 'download', filename: filename, count: rows.length });
  }

  return {
    XLSX_MIME: XLSX_MIME,
    buildXlsx: buildXlsx,
    buildFilename: buildFilename,
    formatDayProjectsText: formatDayProjectsText,
    formatDayDetailsText: formatDayDetailsText,
    downloadBytes: downloadBytes,
    canShareXlsx: canShareXlsx,
    exportExcel: exportExcel,
  };
});
