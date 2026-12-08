/* تقویم جلالی، تاریخ امروز تهران (آفلاین) و ابزارهای زمان/عدد فارسی */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Jalali = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TIME_ZONE = 'Asia/Tehran';
  var FRI = 5; // نمایه جمعه مطابق Date.getDay (یکشنبه = 0)
  var WEEKDAYS = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه', 'شنبه'];
  var MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  var DOW = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];
  var WEEK_ORDER = [6, 0, 1, 2, 3, 4, 5]; // شنبه تا جمعه
  var FA = '۰۱۲۳۴۵۶۷۸۹';

  function div(a, b) { return Math.trunc(a / b); }
  function mod(a, b) { return a - Math.trunc(a / b) * b; }

  // شماره روز ژولین (JDN) از تاریخ میلادی
  function g2d(gy, gm, gd) {
    var d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4)
      + div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408;
    return d - div(div(gy + div(gm - 8, 6) + 100100, 100) * 3, 4) + 752;
  }

  // تاریخ میلادی از شماره روز ژولین
  function d2g(jdn) {
    var j = 4 * jdn + 139361631;
    j += div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
    var i = div(mod(j, 1461), 4) * 5 + 308;
    var gm = mod(div(i, 153), 12) + 1;
    return {
      gy: div(j, 1461) - 100100 + div(8 - gm, 6),
      gm: gm,
      gd: div(mod(i, 153), 5) + 1,
    };
  }

  // روز مارس که اول فروردین است + وضعیت کبیسه (الگوریتم jalaali-js)
  function jalCal(jy, withoutLeap) {
    var breaks = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210,
      1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
    var gy = jy + 621;
    var leapJ = -14;
    var jp = breaks[0];
    var jump = 0;
    var n = 0;
    if (jy < jp || jy >= breaks[breaks.length - 1]) throw new Error('Invalid Jalali year: ' + jy);

    for (var i = 1; i < breaks.length; i++) {
      jump = breaks[i] - jp;
      if (jy < breaks[i]) break;
      leapJ += div(jump, 33) * 8 + div(mod(jump, 33), 4);
      jp = breaks[i];
    }
    n = jy - jp;
    leapJ += div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
    if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;

    var leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
    var march = 20 + leapJ - leapG;
    if (withoutLeap) return { gy: gy, march: march };

    if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
    var leap = mod(mod(n + 1, 33) - 1, 4);
    if (leap === -1) leap = 4;
    return { leap: leap, gy: gy, march: march };
  }

  function j2d(jy, jm, jd) {
    var r = jalCal(jy, true);
    return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
  }

  function d2j(jdn) {
    var g = d2g(jdn);
    var jy = g.gy - 621;
    var r = jalCal(jy, false);
    var k = jdn - g2d(g.gy, 3, r.march);
    if (k >= 0) {
      if (k <= 185) return { jy: jy, jm: 1 + div(k, 31), jd: mod(k, 31) + 1 };
      k -= 186;
    } else {
      jy -= 1;
      k += 179;
      if (r.leap === 1) k += 1;
    }
    return { jy: jy, jm: 7 + div(k, 30), jd: mod(k, 30) + 1 };
  }

  function monthLength(jy, jm) {
    if (jm <= 6) return 31;
    if (jm <= 11) return 30;
    return jalCal(jy, false).leap === 0 ? 30 : 29;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function fa(value) { return String(value).replace(/\d/g, function (d) { return FA[d]; }); }
  function keyOf(d) { return pad(d.jy) + '/' + pad(d.jm) + '/' + pad(d.jd); }
  function num(d) { return d.jy * 10000 + d.jm * 100 + d.jd; }
  function jdnOf(d) { return j2d(d.jy, d.jm, d.jd); }
  function weekday(d) { return mod(jdnOf(d) + 1, 7); }
  function weekStart(d) { return d2j(jdnOf(d) - mod(weekday(d) + 1, 7)); }
  function addDays(d, n) { return d2j(jdnOf(d) + n); }
  function longDate(d) { return fa(d.jd) + ' ' + MONTHS[d.jm - 1] + ' ' + fa(d.jy); }

  function parseDate(d) {
    if (!d || typeof d !== 'object') return null;
    var jy = Number(d.jy), jm = Number(d.jm), jd = Number(d.jd);
    if (![jy, jm, jd].every(Number.isInteger)) return null;
    if (jy < 1200 || jy > 1600 || jm < 1 || jm > 12 || jd < 1 || jd > monthLength(jy, jm)) return null;
    return { jy: jy, jm: jm, jd: jd };
  }

  function parseKey(key) {
    var m = /^\s*(\d{4})\/(\d{1,2})\/(\d{1,2})\s*$/.exec(String(key || ''));
    if (!m) return null;
    return parseDate({ jy: +m[1], jm: +m[2], jd: +m[3] });
  }

  // امروز به وقت تهران (کاملاً آفلاین، مستقل از تنظیم منطقه زمانی دستگاه)
  function tehranToday(nowDate) {
    var dt = nowDate instanceof Date ? nowDate : new Date();
    try {
      var parts = new Intl.DateTimeFormat('en-US', {
        timeZone: TIME_ZONE,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
      }).formatToParts(dt);
      var gy = 0, gm = 0, gd = 0;
      parts.forEach(function (p) {
        if (p.type === 'year') gy = Number(p.value);
        else if (p.type === 'month') gm = Number(p.value);
        else if (p.type === 'day') gd = Number(p.value);
      });
      if (gy && gm && gd) return d2j(g2d(gy, gm, gd));
    } catch (err) {
      // اگر Intl منطقه زمانی را نشناسد، از تاریخ محلی دستگاه استفاده می‌شود
    }
    return d2j(g2d(dt.getFullYear(), dt.getMonth() + 1, dt.getDate()));
  }

  // ساعت فعلی به وقت تهران در قالب HH:MM
  function tehranNowHHMM(nowDate) {
    var dt = nowDate instanceof Date ? nowDate : new Date();
    try {
      var parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: TIME_ZONE,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(dt);
      var hh = '', mm = '';
      parts.forEach(function (p) {
        if (p.type === 'hour') hh = p.value;
        else if (p.type === 'minute') mm = p.value;
      });
      if (hh === '24') hh = '00';
      if (hh && mm) return pad(Number(hh)) + ':' + pad(Number(mm));
    } catch (err) {
      // fallback به ساعت دستگاه
    }
    return pad(dt.getHours()) + ':' + pad(dt.getMinutes());
  }

  // «9:5» یا «09:05» -> «09:05»؛ برای خالی '' و برای نامعتبر null
  function normalizeTime(value) {
    if (value === undefined || value === null || value === '') return '';
    var m = /^\s*(\d{1,2})\s*:\s*(\d{1,2})\s*$/.exec(String(value));
    if (!m || +m[1] > 23 || +m[2] > 59) return null;
    return pad(+m[1]) + ':' + pad(+m[2]);
  }

  function toMin(t) {
    if (!t) return 0;
    var p = String(t).split(':');
    return (+p[0] || 0) * 60 + (+p[1] || 0);
  }

  function workedMinutes(start, end) {
    if (!start || !end) return 0;
    return mod(toMin(end) - toMin(start) + 1440, 1440);
  }

  function minsText(mins) {
    var total = Math.round(mins || 0);
    var h = Math.floor(total / 60);
    var m = total % 60;
    if (!h && !m) return '۰ دقیقه';
    if (!h) return fa(m) + ' دقیقه';
    return m ? fa(h) + ' ساعت و ' + fa(m) + ' دقیقه' : fa(h) + ' ساعت';
  }

  function fmtHM(mins) {
    var total = Math.round(mins || 0);
    return fa(Math.floor(total / 60)) + ':' + fa(pad(total % 60));
  }

  function durationText(start, end) { return minsText(workedMinutes(start, end)); }
  function compactDuration(start, end) { return fmtHM(workedMinutes(start, end)); }

  function presetRange(name, today, earliestDate) {
    var monthStart = { jy: today.jy, jm: today.jm, jd: 1 };
    if (name === 'week') return { from: weekStart(today), to: today };
    if (name === 'lastWeek') {
      var prevEnd = addDays(weekStart(today), -1);
      return { from: addDays(prevEnd, -6), to: prevEnd };
    }
    if (name === 'month') return { from: monthStart, to: today };
    if (name === 'lastMonth') {
      var pm = today.jm === 1 ? 12 : today.jm - 1;
      var py = today.jm === 1 ? today.jy - 1 : today.jy;
      return { from: { jy: py, jm: pm, jd: 1 }, to: { jy: py, jm: pm, jd: monthLength(py, pm) } };
    }
    if (name === 'days30') return { from: addDays(today, -29), to: today };
    if (name === 'year') return { from: { jy: today.jy, jm: 1, jd: 1 }, to: today };
    if (name === 'all') {
      var from = earliestDate && num(earliestDate) <= num(today) ? earliestDate : addDays(today, -29);
      return { from: from, to: today };
    }
    return { from: addDays(today, -29), to: today };
  }

  return {
    TIME_ZONE: TIME_ZONE,
    FRI: FRI,
    WEEKDAYS: WEEKDAYS,
    MONTHS: MONTHS,
    DOW: DOW,
    WEEK_ORDER: WEEK_ORDER,
    div: div,
    mod: mod,
    g2d: g2d,
    d2g: d2g,
    jalCal: jalCal,
    j2d: j2d,
    d2j: d2j,
    monthLength: monthLength,
    pad: pad,
    fa: fa,
    keyOf: keyOf,
    num: num,
    jdnOf: jdnOf,
    weekday: weekday,
    weekStart: weekStart,
    addDays: addDays,
    longDate: longDate,
    parseDate: parseDate,
    parseKey: parseKey,
    tehranToday: tehranToday,
    tehranNowHHMM: tehranNowHHMM,
    normalizeTime: normalizeTime,
    toMin: toMin,
    workedMinutes: workedMinutes,
    minsText: minsText,
    fmtHM: fmtHM,
    durationText: durationText,
    compactDuration: compactDuration,
    presetRange: presetRange,
  };
});
