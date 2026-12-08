/* منطق کامل اپ آفلاین «ساعت کار» */
(function () {
  'use strict';

  var J = window.Jalali;
  var DB = window.LocalDB;
  var X = window.XlsxExport;

  var PAGE_SIZE = 14;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var REMINDER_DAYS = 14;
  var START_BUCKETS = ['قبل از ۸', '۸ تا ۹', '۹ تا ۱۰', '۱۰ تا ۱۱', '۱۱ به بعد'];
  var PRESETS = [
    ['week', 'این هفته'],
    ['lastWeek', 'هفته قبل'],
    ['month', 'این ماه'],
    ['lastMonth', 'ماه قبل'],
    ['days30', '۳۰ روز اخیر'],
    ['year', 'امسال'],
    ['all', 'همه'],
  ];

  /* ---------- لوگوی زمردی (#0f766e)؛ بدون وابستگی به فونت ---------- */
  var LOGO = '<svg viewBox="0 0 165 165" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    '<rect width="165" height="165" rx="46.5" fill="#0f766e"/>' +
    '<g fill="#fff">' +
    '<path transform="translate(31.53 110.19) scale(0.04728 -0.04728)" d="M885 14Q822 -1 760.5 -7.5Q699 -14 651 -14Q549 -14 476.5 8.5Q404 31 362.0 80.0Q320 129 309.5 206.5Q299 284 322 395L414 858H133L162 1004H442L498 1280L682 1325L616 1004H1067L1038 858H588L494 389Q480 320 483.0 271.5Q486 223 507.0 192.0Q528 161 568.0 147.0Q608 133 670 133Q707 133 763.0 140.5Q819 148 885 164Z"/>' +
    '<path transform="translate(84.77 110.19) scale(0.04728 -0.04728)" d="M543 1282Q543 1313 554.0 1339.0Q565 1365 584.5 1384.0Q604 1403 630.0 1414.0Q656 1425 686 1425Q715 1425 739.0 1414.5Q763 1404 780.5 1386.5Q798 1369 807.5 1345.0Q817 1321 817 1294Q817 1263 806.0 1237.0Q795 1211 775.5 1192.0Q756 1173 730.0 1162.0Q704 1151 674 1151Q645 1151 620.5 1161.5Q596 1172 579.0 1189.5Q562 1207 552.5 1231.0Q543 1255 543 1282ZM956 63Q887 25 810.5 3.5Q734 -18 647 -18Q576 -18 528.0 2.0Q480 22 454.5 65.5Q429 109 426.0 177.0Q423 245 442 342L510 678Q522 735 521.5 773.5Q521 812 511.0 835.0Q501 858 481.5 867.5Q462 877 436 877Q368 877 302.0 850.5Q236 824 168 786V940Q237 978 313.5 1000.0Q390 1022 477 1022Q548 1022 596.0 1002.0Q644 982 669.5 938.5Q695 895 698.0 827.0Q701 759 682 662L614 326Q603 268 603.0 230.0Q603 192 613.5 169.0Q624 146 643.0 136.5Q662 127 688 127Q756 127 822.0 153.5Q888 180 956 217Z"/>' +
    '</g></svg>';

  var SHARE_SVG = '<svg class="i" viewBox="0 0 24 24"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.59 13.51l6.83 3.98M15.41 6.51l-6.82 3.98"/></svg>';
  var DL_SVG = '<svg class="i" viewBox="0 0 24 24"><path d="M12 4v12M6 10l6 6 6-6M5 20h14"/></svg>';

  /* ---------- ابزارهای DOM ---------- */
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }
  function sum(list, pick) { return list.reduce(function (a, x) { return a + pick(x); }, 0); }

  /* ---------- وضعیت برنامه ---------- */
  var storage = null;
  var persistInfo = { supported: false, persisted: false };
  var profile = null;
  var meta = {};
  var entries = new Map();   // key -> entry
  var projects = new Map();  // id -> project
  var drafts = new Map();    // key -> { start, end, items, generalNote }

  var today = J.tehranToday();
  var sel = today;
  var view = 'log';
  var listCount = PAGE_SIZE;
  var filterProjectId = '';

  // وضعیت فرم فعلی روز انتخاب‌شده
  var formItems = []; // [{ projectId, project, note }]
  var draftTimer = null;
  var deleteArmed = false;
  var deleteTimer = null;
  var toastTimer = null;

  // آمار
  var stat = { preset: 'days30', from: null, to: null, bucket: null, openProjectKey: null };

  // تنظیمات
  var selectedNewColor = DB.PROJECT_COLORS[0];
  var showArchivedProjects = false;
  var editingProjectId = null;
  var pendingBackup = null;
  var restoreFromOnboard = false;

  // PWA install
  var deferredInstall = null;
  var desktopMedia = window.matchMedia ? window.matchMedia('(min-width: 1024px)') : { matches: false };

  /* ---------- المنت‌های پرتکرار ---------- */
  var inStart = $('in-start');
  var inEnd = $('in-end');
  var inGeneral = $('in-general');
  var btnSave = $('btn-save');
  var btnDelete = $('btn-delete');
  var formStatus = $('form-status');
  var calendars = [];

  function toast(message) {
    var node = $('toast');
    node.textContent = message;
    node.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { node.classList.remove('show'); }, 2700);
  }

  function setStatus(message, isError) {
    formStatus.textContent = message || '';
    formStatus.className = 'status' + (isError ? ' error' : '');
  }

  /* ---------- چیدمان زبانه‌ها بین موبایل و دسکتاپ ---------- */
  function placeSeg() {
    var seg = $('seg');
    var target = desktopMedia.matches ? $('side-nav') : $('page');
    if (seg.parentNode === target) return;
    if (desktopMedia.matches) target.appendChild(seg);
    else target.insertBefore(seg, $('view-onboard'));
  }

  function showTab(name) {
    view = name;
    var tabs = ['log', 'stats', 'settings'];
    tabs.forEach(function (n) {
      var active = n === name;
      $('tab-' + n).classList.toggle('on', active);
      $('tab-' + n).setAttribute('aria-selected', active ? 'true' : 'false');
      $('view-' + n).hidden = !active;
    });
    $('view-onboard').hidden = true;
    calendars.forEach(function (c) { c.close(); });
    renderTodayButtons(J.keyOf(sel) === J.keyOf(today));
    if (name === 'stats') {
      if (!stat.from) {
        var r = J.presetRange(stat.preset, today, earliestEntryDate());
        setRange(r.from, r.to, stat.preset);
      } else {
        renderStats();
      }
    } else if (name === 'settings') {
      renderSettings();
    }
  }

  /* ---------- نصب PWA و بنرهای راهنما ---------- */
  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;
  }

  function isIOS() {
    return /iP(hone|ad|od)/.test(navigator.userAgent || '') ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function refreshInstallButtons() {
    var canShow = !!deferredInstall && !isStandalone();
    $('btn-install').hidden = !canShow;
    $('btn-install-desk').hidden = !canShow;
  }

  function refreshBanners() {
    // بنر iOS (فقط وقتی در مرورگر سافاری است و هنوز نصب نشده)
    var iosDismissed = false;
    try { iosDismissed = localStorage.getItem('saatkar_ios_hint_closed') === '1'; } catch (e) { /* */ }
    $('ios-banner').hidden = !(isIOS() && !isStandalone() && !iosDismissed);

    // یادآور ملایم خروجی/پشتیبان (اگر کاربر حداقل ۷ رکورد دارد و بیش از ۱۴ روز از آخرین اکسل/بکاپ گذشته)
    var reminderDismissed = false;
    try { reminderDismissed = sessionStorage.getItem('saatkar_rem_closed') === '1'; } catch (e) { /* */ }
    var lastSaveOut = Math.max(Number(meta.lastExportAt) || 0, Number(meta.lastBackupAt) || 0);
    var daysSince = lastSaveOut ? Math.floor((Date.now() - lastSaveOut) / 86400000) : null;
    if (!profile || entries.size < 7 || reminderDismissed) {
      $('backup-banner').hidden = true;
      return;
    }
    if (daysSince === null) {
      $('backup-banner-text').textContent = 'اطلاعات شما فقط روی این دستگاه ذخیره می‌شود — هر از گاهی یک خروجی اکسل یا پشتیبان بگیرید.';
      $('backup-banner').hidden = false;
    } else if (daysSince >= REMINDER_DAYS) {
      $('backup-banner-text').textContent = 'از آخرین خروجی یا پشتیبان شما ' + J.fa(daysSince) + ' روز گذشته است. برای اطمینان یک خروجی جدید بگیرید.';
      $('backup-banner').hidden = false;
    } else {
      $('backup-banner').hidden = true;
    }
  }

  function startInstall() {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    deferredInstall.userChoice.then(function (choice) {
      if (choice && choice.outcome === 'accepted') toast('اپ با موفقیت نصب شد');
      deferredInstall = null;
      refreshInstallButtons();
    }).catch(function () {
      deferredInstall = null;
      refreshInstallButtons();
    });
  }

  /* ---------- پروفایل و هدر ---------- */
  function setWho() {
    if (!profile) {
      $('who').hidden = true;
      $('who-side').hidden = true;
      return;
    }
    var shortWho = profile.position ? profile.name + ' · ' + profile.position : profile.name;
    $('who').textContent = shortWho;
    $('who').hidden = false;
    var side = $('who-side');
    side.textContent = '';
    side.appendChild(el('b', null, profile.name));
    if (profile.position) side.appendChild(document.createTextNode(profile.position));
    side.hidden = false;
  }

  function showOnboarding() {
    document.body.classList.add('onboarding');
    $('seg').hidden = true;
    ['view-log', 'view-stats', 'view-settings'].forEach(function (id) { $(id).hidden = true; });
    $('view-onboard').hidden = false;
    $('ob-error').hidden = true;
    $('ob-name').focus();
  }

  function enterApp() {
    document.body.classList.remove('onboarding');
    $('seg').hidden = false;
    setWho();
    refreshBanners();
    renderLogFilter();
    selectDay(sel, true);
    showTab(view);
  }

  /* ---------- ابزار پروژه‌ها ---------- */
  function projectColor(projectId, projectName) {
    if (projectId && projects.has(projectId)) return projects.get(projectId).color;
    var norm = DB.normalizeProjectKey(projectName || '');
    var found = null;
    projects.forEach(function (p) {
      if (!found && DB.normalizeProjectKey(p.name) === norm) found = p;
    });
    return found ? found.color : DB.PROJECT_COLORS[0];
  }

  function activeProjectsSorted() {
    return Array.from(projects.values())
      .filter(function (p) { return !p.archived; })
      .sort(function (a, b) { return (b.lastUsedAt || 0) - (a.lastUsedAt || 0); });
  }

  function allProjectsSorted() {
    return Array.from(projects.values())
      .sort(function (a, b) {
        if (a.archived !== b.archived) return a.archived ? 1 : -1;
        return (b.lastUsedAt || 0) - (a.lastUsedAt || 0);
      });
  }

  function projectUsageCount(projectId) {
    var c = 0;
    entries.forEach(function (e) {
      if ((e.items || []).some(function (it) { return it.projectId === projectId; })) c++;
    });
    return c;
  }

  function ensureProjectByName(name, preferredColor) {
    var clean = DB.cleanSingleLine(name, DB.MAX_PROJECT_NAME);
    if (!clean) return Promise.resolve(null);
    var norm = DB.normalizeProjectKey(clean);
    var existing = null;
    projects.forEach(function (p) {
      if (!existing && DB.normalizeProjectKey(p.name) === norm) existing = p;
    });
    if (existing) {
      existing.archived = false;
      existing.lastUsedAt = Date.now();
      return storage.putProject(existing).then(function () { return existing; });
    }
    var p = DB.normalizeProject({
      id: DB.makeId('p'),
      name: clean,
      color: preferredColor || DB.pickColor(projects.size),
      archived: false,
      createdAt: Date.now(),
      lastUsedAt: Date.now(),
    }, projects.size);
    projects.set(p.id, p);
    return storage.putProject(p).then(function () { return p; });
  }

  function earliestEntryDate() {
    var minD = null;
    entries.forEach(function (e) {
      if (!minD || J.num(e) < J.num(minD)) minD = { jy: e.jy, jm: e.jm, jd: e.jd };
    });
    return minD;
  }

  /* ---------- تقویم شمسی ---------- */
  function makeCalendar(mount) {
    var cal = { ym: { jy: today.jy, jm: today.jm }, sel: today, onPick: null, anchor: null };
    var head = el('div', 'cal-head');
    var prev = el('button', 'cal-nav');
    prev.type = 'button';
    prev.setAttribute('aria-label', 'ماه قبل');
    prev.innerHTML = '<svg class="i" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>';
    var next = el('button', 'cal-nav');
    next.type = 'button';
    next.setAttribute('aria-label', 'ماه بعد');
    next.innerHTML = '<svg class="i" viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>';
    var title = el('b');
    head.appendChild(prev); head.appendChild(title); head.appendChild(next);
    var grid = el('div', 'cal-grid');
    mount.appendChild(head); mount.appendChild(grid);

    function render() {
      var jy = cal.ym.jy, jm = cal.ym.jm;
      title.textContent = J.MONTHS[jm - 1] + ' ' + J.fa(jy);
      next.disabled = jy > today.jy || (jy === today.jy && jm >= today.jm);
      grid.textContent = '';
      J.DOW.forEach(function (c) { grid.appendChild(el('div', 'cal-dow', c)); });
      var firstOffset = J.mod(J.weekday({ jy: jy, jm: jm, jd: 1 }) + 1, 7);
      for (var i = 0; i < firstOffset; i++) grid.appendChild(el('div'));
      var len = J.monthLength(jy, jm);
      for (var d = 1; d <= len; d++) {
        var dayObj = { jy: jy, jm: jm, jd: d };
        var k = J.keyOf(dayObj);
        var cls = 'cal-day';
        if (k === J.keyOf(today)) cls += ' today';
        if (cal.sel && k === J.keyOf(cal.sel)) cls += ' sel';
        if (entries.has(k)) cls += ' has';
        var b = el('button', cls, J.fa(d));
        b.type = 'button';
        b.disabled = J.num(dayObj) > J.num(today);
        (function (picked) {
          b.addEventListener('click', function () {
            cal.close();
            if (cal.onPick) cal.onPick(picked);
          });
        })(dayObj);
        grid.appendChild(b);
      }
    }

    function move(delta) {
      var jm = cal.ym.jm + delta, jy = cal.ym.jy;
      if (jm < 1) { jm = 12; jy--; }
      if (jm > 12) { jm = 1; jy++; }
      cal.ym = { jy: jy, jm: jm };
      render();
    }

    prev.addEventListener('click', function () { move(-1); });
    next.addEventListener('click', function () { move(1); });

    cal.open = function (date, onPick, anchor) {
      cal.sel = date;
      cal.ym = { jy: date.jy, jm: date.jm };
      cal.onPick = onPick;
      cal.anchor = anchor;
      render();
      mount.hidden = false;
    };
    cal.close = function () { mount.hidden = true; };
    cal.isOpen = function () { return !mount.hidden; };
    calendars.push(cal);
    return cal;
  }

  function toggleCalendar(cal, date, onPick, anchor) {
    var wasSame = cal.isOpen() && cal.anchor === anchor;
    calendars.forEach(function (c) { c.close(); });
    if (!wasSame) cal.open(date, onPick, anchor);
  }

  /* ---------- بخش ثبت ساعت و پروژه‌ها ---------- */
  function renderTodayButtons(isToday) {
    $('btn-today').hidden = !profile || view !== 'log' || isToday;
    $('btn-today-desk').hidden = !profile || isToday;
  }

  function renderDate() {
    var isToday = J.keyOf(sel) === J.keyOf(today);
    $('date-main').textContent = J.WEEKDAYS[J.weekday(sel)] + '، ' + J.longDate(sel);
    $('date-sub').textContent = (isToday ? 'امروز · ' : '') + J.fa(J.keyOf(sel));
    $('btn-next').disabled = isToday;
    renderTodayButtons(isToday);
  }

  function findPreviousProjectsEntry(beforeDate) {
    var target = J.num(beforeDate);
    var best = null;
    entries.forEach(function (e) {
      if (J.num(e) < target && e.items && e.items.length) {
        if (!best || J.num(e) > J.num(best)) best = e;
      }
    });
    return best;
  }

  function cloneItems(items) {
    return (items || []).map(function (it) {
      return { projectId: it.projectId || '', project: it.project || '', note: it.note || '' };
    });
  }

  function currentFormState() {
    return {
      start: inStart.value || '',
      end: inEnd.value || '',
      items: cloneItems(formItems),
      generalNote: inGeneral.value || '',
    };
  }

  function sameAsEntry(form, entry) {
    if (!entry) {
      return !form.start && !form.end && !form.items.length && !form.generalNote.trim();
    }
    if ((form.start || '') !== (entry.start || '')) return false;
    if ((form.end || '') !== (entry.end || '')) return false;
    if ((form.generalNote || '').trim() !== (entry.generalNote || '').trim()) return false;
    var a = form.items || [];
    var b = entry.items || [];
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i].project !== b[i].project || (a[i].note || '').trim() !== (b[i].note || '').trim()) return false;
    }
    return true;
  }

  function updateSummary() {
    var s = inStart.value, e = inEnd.value;
    var range = $('sum-range');
    var dur = $('sum-dur');
    if (s && e) {
      var overnight = J.toMin(e) < J.toMin(s);
      range.textContent = J.fa(s) + ' تا ' + J.fa(e) + (overnight ? ' (بامداد)' : '');
      range.className = '';
      dur.textContent = J.durationText(s, e);
      dur.hidden = false;
    } else if (s) {
      range.textContent = 'شروع از ' + J.fa(s) + ' (ساعت اتمام ثبت نشده)';
      range.className = 'quiet';
      dur.hidden = true;
    } else {
      range.textContent = formItems.length || inGeneral.value.trim()
        ? 'بدون ساعت (پروژه یا توضیح ثبت شده)'
        : 'ساعتی ثبت نشده';
      range.className = 'quiet';
      dur.hidden = true;
    }
  }

  function renderProjectChips() {
    var box = $('proj-chips');
    box.textContent = '';
    var selectedNorms = Object.create(null);
    formItems.forEach(function (it) { selectedNorms[DB.normalizeProjectKey(it.project)] = true; });

    activeProjectsSorted().forEach(function (p) {
      var isAdded = !!selectedNorms[DB.normalizeProjectKey(p.name)];
      var btn = el('button', 'p-chip' + (isAdded ? ' active' : ''));
      btn.type = 'button';
      var dot = el('i', 'p-dot');
      dot.style.background = p.color;
      btn.appendChild(dot);
      btn.appendChild(el('span', null, (isAdded ? '✓ ' : '+ ') + p.name));
      btn.addEventListener('click', function () {
        addOrFocusProject(p);
      });
      box.appendChild(btn);
    });

    var addBtn = el('button', 'p-chip add-new', '+ پروژه جدید');
    addBtn.type = 'button';
    addBtn.addEventListener('click', function () {
      var row = $('new-proj-row');
      row.hidden = !row.hidden;
      if (!row.hidden) $('new-proj-input').focus();
    });
    box.appendChild(addBtn);

    // دکمه تکرار پروژه‌های روز قبل
    var prevEntry = findPreviousProjectsEntry(sel);
    var copyBtn = $('btn-copy-prev');
    if (prevEntry) {
      var hasMissing = prevEntry.items.some(function (it) { return !selectedNorms[DB.normalizeProjectKey(it.project)]; });
      copyBtn.hidden = !hasMissing;
      copyBtn.textContent = formItems.length ? 'افزودن از آخرین روز' : 'تکرار پروژه‌های روز قبل';
    } else {
      copyBtn.hidden = true;
    }
  }

  function renderProjectCards(focusIndex) {
    var box = $('proj-cards');
    box.textContent = '';
    if (!formItems.length) {
      box.appendChild(el('div', 'proj-empty', 'پروژه‌ای برای امروز انتخاب نشده — از بالا انتخاب یا اضافه کنید (اختیاری)'));
      return;
    }

    var textareas = [];
    formItems.forEach(function (item, idx) {
      var card = el('div', 'proj-card');
      var head = el('div', 'proj-card-head');
      var nameWrap = el('div', 'proj-card-name');
      var dot = el('i', 'p-dot');
      dot.style.background = projectColor(item.projectId, item.project);
      nameWrap.appendChild(dot);
      nameWrap.appendChild(el('span', null, item.project));

      var del = el('button', 'proj-card-del', '×');
      del.type = 'button';
      del.title = 'حذف این پروژه از امروز';
      del.setAttribute('aria-label', 'حذف ' + item.project);
      del.addEventListener('click', function () {
        formItems.splice(idx, 1);
        renderProjectChips();
        renderProjectCards();
        onFormChanged();
      });

      head.appendChild(nameWrap);
      head.appendChild(del);

      var ta = el('textarea');
      ta.rows = 2;
      ta.maxLength = DB.MAX_ITEM_NOTE;
      ta.placeholder = 'توضیحات کارهای انجام‌شده در «' + item.project + '» (اختیاری)…';
      ta.value = item.note || '';
      ta.addEventListener('input', function () {
        formItems[idx].note = ta.value;
        onFormChanged();
      });

      card.appendChild(head);
      card.appendChild(ta);
      box.appendChild(card);
      textareas.push(ta);
    });

    if (typeof focusIndex === 'number' && textareas[focusIndex]) {
      textareas[focusIndex].focus();
    }
  }

  function addOrFocusProject(p) {
    var norm = DB.normalizeProjectKey(p.name);
    var idx = formItems.findIndex(function (it) { return DB.normalizeProjectKey(it.project) === norm; });
    if (idx !== -1) {
      var tas = $('proj-cards').querySelectorAll('textarea');
      if (tas[idx]) tas[idx].focus();
      return;
    }
    formItems.push({ projectId: p.id, project: p.name, note: '' });
    renderProjectChips();
    renderProjectCards(formItems.length - 1);
    onFormChanged();
  }

  function addInlineNewProject() {
    var input = $('new-proj-input');
    var name = DB.cleanSingleLine(input.value, DB.MAX_PROJECT_NAME);
    if (!name) { input.focus(); return; }
    ensureProjectByName(name).then(function (p) {
      if (!p) return;
      input.value = '';
      $('new-proj-row').hidden = true;
      renderLogFilter();
      addOrFocusProject(p);
    });
  }

  function copyPreviousDayProjects() {
    var prev = findPreviousProjectsEntry(sel);
    if (!prev || !prev.items || !prev.items.length) return;
    var existing = Object.create(null);
    formItems.forEach(function (it) { existing[DB.normalizeProjectKey(it.project)] = true; });
    var added = 0;
    prev.items.forEach(function (it) {
      var norm = DB.normalizeProjectKey(it.project);
      if (existing[norm]) return;
      existing[norm] = true;
      var latestName = (it.projectId && projects.has(it.projectId)) ? projects.get(it.projectId).name : it.project;
      formItems.push({ projectId: it.projectId || '', project: latestName, note: '' });
      added++;
    });
    if (added) {
      renderProjectChips();
      renderProjectCards(formItems.length - added);
      onFormChanged();
      toast(J.fa(added) + ' پروژه از آخرین روز اضافه شد');
    }
  }

  function renderForm() {
    var key = J.keyOf(sel);
    var saved = entries.get(key) || null;
    var draft = drafts.get(key) || null;
    var src = draft || saved || { start: '', end: '', items: [], generalNote: '' };

    inStart.value = src.start || '';
    inEnd.value = src.end || '';
    inGeneral.value = src.generalNote || '';
    formItems = cloneItems(src.items);

    $('new-proj-row').hidden = true;
    $('new-proj-input').value = '';
    btnSave.textContent = saved ? 'به‌روزرسانی' : 'ذخیره';
    btnDelete.hidden = !saved;
    resetDelete();
    setStatus(draft ? 'پیش‌نویسِ ذخیره‌نشده بازیابی شد' : '');
    renderProjectChips();
    renderProjectCards();
    updateSummary();
  }

  function onFormChanged() {
    var key = J.keyOf(sel);
    var saved = entries.get(key) || null;
    var state = currentFormState();
    var isClean = sameAsEntry(state, saved);
    if (isClean) {
      drafts.delete(key);
      setStatus('');
    } else {
      drafts.set(key, state);
      setStatus('تغییرات ذخیره‌نشده (پیش‌نویس روی دستگاه حفظ می‌شود)');
    }
    updateSummary();
    renderList();

    clearTimeout(draftTimer);
    draftTimer = setTimeout(function () {
      storage.putDraft(key, drafts.get(key) || null).catch(function () { /* ignore */ });
    }, 220);
  }

  function setNow(input) {
    input.value = J.tehranNowHHMM();
    onFormChanged();
  }

  function resetDelete() {
    deleteArmed = false;
    clearTimeout(deleteTimer);
    btnDelete.classList.remove('confirm');
    btnDelete.textContent = 'حذف';
  }

  function saveCurrentDay() {
    var key = J.keyOf(sel);
    var raw = {
      key: key,
      jy: sel.jy,
      jm: sel.jm,
      jd: sel.jd,
      start: inStart.value,
      end: inEnd.value,
      items: formItems,
      generalNote: inGeneral.value,
      updatedAt: Date.now(),
    };
    var problem = DB.validateEntry(raw, today);
    if (problem) {
      setStatus(problem, true);
      return;
    }
    var clean = DB.normalizeEntry(raw);
    if (!clean) {
      setStatus('داده‌های واردشده نامعتبر است.', true);
      return;
    }

    // به‌روزرسانی lastUsedAt پروژه‌های استفاده‌شده
    var now = Date.now();
    var projUpdates = clean.items.map(function (it) {
      if (it.projectId && projects.has(it.projectId)) {
        var p = projects.get(it.projectId);
        p.lastUsedAt = now;
        p.archived = false;
        it.project = p.name;
        return storage.putProject(p);
      }
      return ensureProjectByName(it.project).then(function (p) {
        if (p) { it.projectId = p.id; it.project = p.name; }
      });
    });

    Promise.all(projUpdates)
      .then(function () { return storage.putEntry(clean); })
      .then(function () { return storage.putDraft(key, null); })
      .then(function () {
        entries.set(key, clean);
        drafts.delete(key);
        renderForm();
        renderLogFilter();
        renderList();
        refreshBanners();
        setStatus('ذخیره شد');
        toast('روز ' + J.longDate(sel) + ' ذخیره شد');
      })
      .catch(function (err) {
        setStatus((err && err.message) || 'ذخیره انجام نشد.', true);
      });
  }

  function removeCurrentDay() {
    if (!deleteArmed) {
      deleteArmed = true;
      btnDelete.classList.add('confirm');
      btnDelete.textContent = 'مطمئنید؟';
      deleteTimer = setTimeout(resetDelete, 4000);
      return;
    }
    resetDelete();
    var key = J.keyOf(sel);
    Promise.all([storage.deleteEntry(key), storage.putDraft(key, null)])
      .then(function () {
        entries.delete(key);
        drafts.delete(key);
        renderForm();
        renderList();
        toast('رکورد این روز حذف شد');
      })
      .catch(function () {
        setStatus('حذف انجام نشد.', true);
      });
  }

  function selectDay(date, skipScroll) {
    sel = date;
    renderDate();
    renderForm();
    renderList();
    if (view !== 'log') showTab('log');
    if (!skipScroll) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------- لیست روزهای اخیر ---------- */
  function renderLogFilter() {
    var select = $('log-filter');
    var list = allProjectsSorted();
    if (!list.length) {
      select.hidden = true;
      filterProjectId = '';
      return;
    }
    select.hidden = false;
    select.textContent = '';
    var allOpt = el('option', null, 'همه‌ی روزها');
    allOpt.value = '';
    select.appendChild(allOpt);
    list.forEach(function (p) {
      var opt = el('option', null, p.name + (p.archived ? ' (بایگانی)' : ''));
      opt.value = p.id;
      select.appendChild(opt);
    });
    if (filterProjectId && projects.has(filterProjectId)) select.value = filterProjectId;
    else { filterProjectId = ''; select.value = ''; }
  }

  function buildRecentDayList() {
    if (filterProjectId) {
      var matched = [];
      entries.forEach(function (e) {
        if ((e.items || []).some(function (it) { return it.projectId === filterProjectId; })) {
          matched.push({ jy: e.jy, jm: e.jm, jd: e.jd });
        }
      });
      matched.sort(function (a, b) { return J.num(b) - J.num(a); });
      return { days: matched.slice(0, listCount), hasMore: matched.length > listCount, total: matched.length };
    }
    var out = [];
    for (var i = 0; i < listCount; i++) out.push(J.addDays(today, -i));
    return { days: out, hasMore: true, total: out.length };
  }

  function renderList() {
    var ul = $('days');
    ul.textContent = '';
    var data = buildRecentDayList();

    if (!data.days.length) {
      ul.appendChild(el('li', 'empty', 'هنوز روزی برای این پروژه ثبت نشده است.'));
      $('btn-more').hidden = true;
      return;
    }

    var selKey = J.keyOf(sel);
    var frag = document.createDocumentFragment();
    data.days.forEach(function (d) {
      var key = J.keyOf(d);
      var entry = entries.get(key) || null;
      var wd = J.weekday(d);
      var hasDraft = drafts.has(key);

      var li = el('li');
      var btn = el('button', 'day' + (key === selKey ? ' selected' : ''));
      btn.type = 'button';
      btn.dataset.jy = d.jy;
      btn.dataset.jm = d.jm;
      btn.dataset.jd = d.jd;

      var colDate = el('div');
      colDate.appendChild(el('div', 'd-wd' + (wd === J.FRI ? ' fri' : ''), J.WEEKDAYS[wd]));
      colDate.appendChild(el('div', 'd-sub', J.fa(d.jd) + ' ' + J.MONTHS[d.jm - 1] + (d.jy !== today.jy ? ' ' + J.fa(d.jy) : '')));

      var colMid = el('div', 'd-mid');
      var times = el('div', 'd-times' + (entry ? '' : ' none'));
      if (entry && entry.start && entry.end) times.textContent = J.fa(entry.start) + ' تا ' + J.fa(entry.end);
      else if (entry && entry.start) times.textContent = 'از ' + J.fa(entry.start);
      else if (entry) times.textContent = 'بدون ساعت (ثبت‌شده)';
      else times.textContent = 'ثبت نشده';
      if (hasDraft) times.appendChild(el('span', 'd-tag', 'پیش‌نویس'));
      colMid.appendChild(times);

      if (entry && entry.items && entry.items.length) {
        var projsWrap = el('div', 'd-projs');
        entry.items.forEach(function (it) {
          var badge = el('span', 'd-proj');
          var dot = el('i');
          dot.style.background = projectColor(it.projectId, it.project);
          badge.appendChild(dot);
          badge.appendChild(el('span', null, it.project));
          projsWrap.appendChild(badge);
        });
        colMid.appendChild(projsWrap);
      }

      if (entry) {
        var firstNote = '';
        if (entry.items && entry.items.length) {
          var withNote = entry.items.find(function (it) { return it.note; });
          if (withNote) firstNote = withNote.project + ': ' + withNote.note;
        }
        if (!firstNote && entry.generalNote) firstNote = entry.generalNote;
        if (firstNote) colMid.appendChild(el('div', 'd-note-prev', firstNote));
      }

      var dur = el('span', 'd-dur', entry && entry.start && entry.end ? J.compactDuration(entry.start, entry.end) : '');

      btn.appendChild(colDate);
      btn.appendChild(colMid);
      btn.appendChild(dur);
      li.appendChild(btn);
      frag.appendChild(li);
    });
    ul.appendChild(frag);
    $('btn-more').hidden = !data.hasMore;
  }

  /* ---------- آمار و نمودارها ---------- */
  function rangeLabel(d) {
    return J.fa(d.jd) + ' ' + J.MONTHS[d.jm - 1] + (d.jy !== today.jy ? ' ' + J.fa(d.jy) : '');
  }

  function renderChips(container, active, onPick) {
    container.textContent = '';
    PRESETS.forEach(function (p) {
      var b = el('button', 'chip' + (active === p[0] ? ' on' : ''), p[1]);
      b.type = 'button';
      b.addEventListener('click', function () {
        var r = J.presetRange(p[0], today, earliestEntryDate());
        onPick(r.from, r.to, p[0]);
      });
      container.appendChild(b);
    });
  }

  function daysInRange(from, to) {
    var out = [];
    for (var d = from; ; d = J.addDays(d, 1)) {
      var entry = entries.get(J.keyOf(d)) || null;
      out.push({
        date: d,
        wd: J.weekday(d),
        entry: entry,
        mins: entry && entry.start && entry.end ? J.workedMinutes(entry.start, entry.end) : 0,
      });
      if (J.keyOf(d) === J.keyOf(to)) break;
    }
    return out;
  }

  function analyze(list) {
    var worked = list.filter(function (x) { return x.mins > 0; });
    var workdays = list.filter(function (x) { return x.wd !== J.FRI; });
    var started = list.filter(function (x) { return x.entry && x.entry.start; });
    var wdSum = [0, 0, 0, 0, 0, 0, 0];
    var wdCnt = [0, 0, 0, 0, 0, 0, 0];
    var buckets = [0, 0, 0, 0, 0];

    started.forEach(function (x) {
      wdSum[x.wd] += x.mins;
      wdCnt[x.wd]++;
      var m = J.toMin(x.entry.start);
      buckets[m < 480 ? 0 : m < 540 ? 1 : m < 600 ? 2 : m < 660 ? 3 : 4]++;
    });

    // خلاصه پروژه‌های بازه (بر اساس تعداد روزهایی که روی هر پروژه کار شده)
    var projMap = new Map();
    list.forEach(function (x) {
      if (!x.entry || !x.entry.items) return;
      x.entry.items.forEach(function (it) {
        var pKey = it.projectId || DB.normalizeProjectKey(it.project);
        if (!projMap.has(pKey)) {
          projMap.set(pKey, {
            key: pKey,
            name: it.project,
            color: projectColor(it.projectId, it.project),
            days: [],
          });
        }
        projMap.get(pKey).days.push({
          date: x.date,
          wd: x.wd,
          note: it.note || '',
          mins: x.mins,
        });
      });
    });
    var projList = Array.from(projMap.values()).sort(function (a, b) { return b.days.length - a.days.length; });

    return {
      total: sum(worked, function (x) { return x.mins; }),
      worked: worked,
      recorded: list.filter(function (x) { return x.entry; }).length,
      missing: workdays.filter(function (x) { return !x.entry; }).length,
      wdAvg: J.WEEK_ORDER.map(function (w) { return { wd: w, avg: wdCnt[w] ? Math.round(wdSum[w] / wdCnt[w]) : 0, count: wdCnt[w] }; }),
      buckets: buckets,
      projects: projList,
    };
  }

  function chartSection(parent, title, wide) {
    var box = el('div', 'panel chart' + (wide ? ' wide' : ''));
    var head = el('div', 'chart-head');
    head.appendChild(el('h3', null, title));
    box.appendChild(head);
    parent.appendChild(box);
    return { box: box, head: head, info: el('div', 'chart-info', 'برای جزئیات روی هر میله بزنید') };
  }

  function columnChart(section, items, onPick) {
    var wrap = el('div', 'chart-scroll');
    var fit = items.length <= 40;
    var plot = el('div', 'cols' + (items.length > 14 ? ' compact' : '') + (fit ? '' : ' dense wide'));
    var max = items.reduce(function (m, x) { return Math.max(m, x.value); }, 1);
    wrap.className = 'chart-scroll' + (fit ? ' fit' : '');
    wrap.appendChild(plot);
    section.box.appendChild(wrap);

    var labelWidth = Math.max.apply(null, items.map(function (x) { return x.label.length; })) * 6.5 + 6;
    var step = Math.max(1, Math.ceil(labelWidth * items.length / Math.max(plot.clientWidth, 1)));
    if (step > 1) {
      plot.classList.add('spaced');
      step = Math.max(1, Math.ceil(labelWidth * items.length / Math.max(plot.clientWidth, 1)));
    }
    if (items.length <= 14) step = 1;

    var valued = items.filter(function (x) { return x.value; });
    var valWidth = (valued.length ? Math.max.apply(null, valued.map(function (x) { return J.fmtHM(x.value).length; })) : 0) * 7.4 + 4;
    var showVal = items.length <= 14 && plot.clientWidth / items.length >= valWidth;

    var frag = document.createDocumentFragment();
    items.forEach(function (item, i) {
      var col = el('button', 'col' + (item.value ? '' : ' zero'));
      col.type = 'button';
      col.title = item.title;
      col.appendChild(el('div', 'col-val', showVal && item.value ? J.fmtHM(item.value) : ''));
      var bar = el('div', 'col-bar');
      var fill = el('div', 'col-fill');
      fill.style.height = Math.max(Math.round(item.value / max * 100), item.value ? 4 : 0) + '%';
      bar.appendChild(fill);
      col.appendChild(bar);
      col.appendChild(el('div', 'col-label' + (i % step ? ' hide' : ''), item.label));
      col.addEventListener('click', function () {
        var info = section.info;
        info.textContent = '';
        info.appendChild(el('span', null, item.title + (item.value ? ' — ' + J.minsText(item.value) : ' — بدون کارکرد')));
        if (onPick && item.date) {
          var b = el('button', 'btn-ghost', 'ویرایش این روز');
          b.type = 'button';
          b.addEventListener('click', function () { onPick(item.date); });
          info.appendChild(b);
        }
      });
      frag.appendChild(col);
    });
    plot.appendChild(frag);
    section.box.appendChild(section.info);
  }

  function rowBars(section, items) {
    var wrap = el('div', 'hbars');
    var max = items.reduce(function (m, x) { return Math.max(m, x.value); }, 1);
    items.forEach(function (item) {
      var row = el('div', 'hbar');
      var track = el('div', 'hbar-track');
      var fill = el('div', 'hbar-fill');
      fill.style.width = Math.round(item.value / max * 100) + '%';
      if (item.color) fill.style.background = item.color;
      track.appendChild(fill);
      row.appendChild(el('div', 'hbar-label', item.label));
      row.appendChild(track);
      row.appendChild(el('div', 'hbar-val', item.text));
      wrap.appendChild(row);
    });
    section.box.appendChild(wrap);
  }

  function lineChart(section, values, labels) {
    var W = 600, H = 190, T = 14, B = 10, P = 8;
    var n = labels.length;
    var max = values.reduce(function (m, v) { return Math.max(m, v); }, 1);
    var x = function (i) { return W - P - (W - 2 * P) * i / Math.max(n - 1, 1); };
    var y = function (v) { return H - B - (H - T - B) * v / max; };
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('class', 'line');
    svg.setAttribute('aria-hidden', 'true');

    var pts = values.map(function (v, i) { return x(i).toFixed(1) + ',' + y(v).toFixed(1); });
    if (n === 1) pts.unshift((x(0) + 3).toFixed(1) + ',' + y(values[0]).toFixed(1));
    var area = document.createElementNS(SVG_NS, 'polygon');
    area.setAttribute('class', 'line-area');
    area.setAttribute('points', [x(0).toFixed(1) + ',' + y(0)].concat(pts, [(W - x(0)).toFixed(1) + ',' + y(0)]).join(' '));
    svg.appendChild(area);

    var line = document.createElementNS(SVG_NS, 'polyline');
    line.setAttribute('class', 'line-stroke');
    line.setAttribute('points', pts.join(' '));
    svg.appendChild(line);
    section.box.appendChild(svg);

    var ends = el('div', 'line-ends');
    ends.appendChild(el('span', null, J.longDate(labels[0])));
    ends.appendChild(el('span', null, J.longDate(labels[n - 1]) + ' — ' + J.minsText(values[n - 1])));
    section.box.appendChild(ends);
  }

  function groupItems(list, bucket) {
    var items = [];
    var lastKey = null;
    list.forEach(function (x) {
      var k, label, title;
      if (bucket === 'day') {
        k = J.keyOf(x.date);
        label = J.fa(x.date.jd);
        title = J.WEEKDAYS[x.wd] + ' ' + J.longDate(x.date);
      } else if (bucket === 'week') {
        var w = J.weekStart(x.date);
        k = J.keyOf(w);
        label = J.fa(w.jd) + ' ' + J.MONTHS[w.jm - 1];
        title = 'هفته‌ی ' + J.longDate(w);
      } else {
        k = x.date.jy + '/' + x.date.jm;
        label = J.MONTHS[x.date.jm - 1];
        title = J.MONTHS[x.date.jm - 1] + ' ' + J.fa(x.date.jy);
      }
      if (k !== lastKey) {
        lastKey = k;
        items.push({ label: label, value: 0, date: x.date, title: title });
      }
      items[items.length - 1].value += x.mins;
    });
    return items;
  }

  function monthGroups(list) {
    var groups = [];
    var lastKey = null;
    var years = {};
    list.forEach(function (x) { years[x.date.jy] = true; });
    var manyYears = Object.keys(years).length > 1;
    list.forEach(function (x) {
      var k = x.date.jy + '/' + x.date.jm;
      if (k !== lastKey) {
        lastKey = k;
        groups.push({ label: J.MONTHS[x.date.jm - 1] + (manyYears ? ' ' + J.fa(x.date.jy) : ''), total: 0, worked: 0, missing: 0 });
      }
      var g = groups[groups.length - 1];
      g.total += x.mins;
      if (x.mins > 0) g.worked++;
      if (x.wd !== J.FRI && !x.entry) g.missing++;
    });
    return groups;
  }

  function renderProjectsBreakdown(body, projList) {
    var sec = chartSection(body, 'پروژه‌های این بازه', true);
    sec.head.appendChild(el('span', 'hint', J.fa(projList.length) + ' پروژه'));
    if (!projList.length) {
      sec.box.appendChild(el('div', 'empty', 'در این بازه پروژه‌ای ثبت نشده است.'));
      return;
    }

    var wrap = el('div', 'hbars');
    var max = projList.reduce(function (m, p) { return Math.max(m, p.days.length); }, 1);
    var drill = el('div', 'proj-drill');
    drill.hidden = true;

    function renderDrill(proj) {
      drill.textContent = '';
      if (!proj) { drill.hidden = true; return; }
      drill.hidden = false;
      var head = el('div', 'chart-head');
      head.style.marginBottom = '0';
      var title = el('b', null, proj.name + ' — ' + J.fa(proj.days.length) + ' روز');
      var close = el('button', 'btn-link', 'بستن');
      close.type = 'button';
      close.addEventListener('click', function () {
        stat.openProjectKey = null;
        renderStats();
      });
      head.appendChild(title);
      head.appendChild(close);
      drill.appendChild(head);

      var listEl = el('div', 'proj-drill-list');
      proj.days.slice().reverse().forEach(function (d) {
        var row = el('div', 'proj-drill-item');
        var left = el('div');
        left.appendChild(el('b', null, J.WEEKDAYS[d.wd] + '، ' + J.longDate(d.date) + (d.mins ? ' · ' + J.fmtHM(d.mins) : '')));
        left.appendChild(el('p', null, d.note || 'بدون توضیح'));
        var go = el('button', 'btn-sm', 'ویرایش');
        go.type = 'button';
        go.addEventListener('click', function () { selectDay(d.date); });
        row.appendChild(left);
        row.appendChild(go);
        listEl.appendChild(row);
      });
      drill.appendChild(listEl);
    }

    var selectedProj = null;
    projList.forEach(function (p) {
      var isSel = stat.openProjectKey === p.key;
      if (isSel) selectedProj = p;
      var btn = el('button', 'hbar proj-row' + (isSel ? ' sel' : ''));
      btn.type = 'button';

      var label = el('div', 'hbar-label');
      var dot = el('i', 'p-dot');
      dot.style.background = p.color;
      label.appendChild(dot);
      label.appendChild(el('span', null, p.name));

      var track = el('div', 'hbar-track');
      var fill = el('div', 'hbar-fill');
      fill.style.width = Math.round(p.days.length / max * 100) + '%';
      fill.style.background = p.color;
      track.appendChild(fill);

      btn.appendChild(label);
      btn.appendChild(track);
      btn.appendChild(el('div', 'hbar-val', J.fa(p.days.length) + ' روز'));
      btn.addEventListener('click', function () {
        stat.openProjectKey = stat.openProjectKey === p.key ? null : p.key;
        renderStats();
      });
      wrap.appendChild(btn);
    });

    sec.box.appendChild(wrap);
    sec.box.appendChild(el('div', 'hint', 'برای دیدن جزئیات و توضیحات هر پروژه روی آن بزنید.'));
    renderDrill(selectedProj);
    sec.box.appendChild(drill);
  }

  function setRange(from, to, preset) {
    if (J.num(from) > J.num(to)) { var t = from; from = to; to = t; }
    stat.from = from;
    stat.to = to;
    stat.preset = preset;
    stat.bucket = null;
    stat.openProjectKey = null;
    renderChips($('chips'), stat.preset, setRange);
    $('range-from').textContent = 'از ' + rangeLabel(from);
    $('range-to').textContent = 'تا ' + rangeLabel(to);
    renderStats();
  }

  function configureExportButtons() {
    var canShare = X.canShareXlsx();
    var primary = $('btn-export-primary');
    primary.innerHTML = (canShare ? SHARE_SVG : DL_SVG) + '<span id="export-primary-label">' + (canShare ? 'ارسال اکسل' : 'دانلود اکسل') + '</span>';
    $('btn-export-dl').hidden = !canShare;
  }

  function renderStats() {
    var body = $('stats-body');
    body.textContent = '';
    var list = daysInRange(stat.from, stat.to);
    var s = analyze(list);

    $('stats-sub').textContent = 'از ' + J.longDate(stat.from) + ' تا ' + J.longDate(stat.to) + ' · خروجی اکسل ۲ شیته (گزارش روزانه + تفکیک پروژه‌ها)';
    $('btn-export-primary').disabled = !s.recorded;
    $('btn-export-dl').disabled = !s.recorded;

    var kpiWrap = el('div', 'kpis wide');
    [
      [J.minsText(s.total), 'مجموع کارکرد'],
      [s.worked.length ? J.fmtHM(Math.round(s.total / s.worked.length)) : '—', 'میانگین روز کاری'],
      [J.fa(s.recorded) + ' روز', 'روزهای ثبت‌شده'],
      [J.fa(s.projects.length) + ' پروژه', 'پروژه‌های فعال بازه'],
    ].forEach(function (pair) {
      var box = el('div', 'kpi');
      box.appendChild(el('b', null, pair[0]));
      box.appendChild(el('span', null, pair[1]));
      kpiWrap.appendChild(box);
    });
    body.appendChild(kpiWrap);

    if (!s.recorded) {
      body.appendChild(el('div', 'panel empty wide', 'در این بازه رکوردی ثبت نشده است.'));
      return;
    }

    var trend = chartSection(body, 'روند کارکرد', true);
    var bucket = stat.bucket || (list.length <= 32 ? 'day' : list.length <= 140 ? 'week' : 'month');
    var seg2 = el('div', 'mini-seg');
    [['day', 'روز'], ['week', 'هفته'], ['month', 'ماه']].forEach(function (b) {
      var btn = el('button', b[0] === bucket ? ' on' : '', b[1]);
      btn.type = 'button';
      btn.addEventListener('click', function () { stat.bucket = b[0]; renderStats(); });
      seg2.appendChild(btn);
    });
    trend.head.appendChild(seg2);
    columnChart(trend, groupItems(list, bucket), selectDay);

    // کارت خلاصه پروژه‌های بازه
    renderProjectsBreakdown(body, s.projects);

    var wd = chartSection(body, 'میانگین کارکرد در روزهای هفته');
    rowBars(wd, s.wdAvg.map(function (w) {
      return { label: J.WEEKDAYS[w.wd], value: w.avg, text: w.count ? J.fmtHM(w.avg) + ' · ' + J.fa(w.count) + ' روز' : '—' };
    }));

    var st = chartSection(body, 'ساعت شروع کار');
    rowBars(st, START_BUCKETS.map(function (label, i) {
      return { label: label, value: s.buckets[i], text: J.fa(s.buckets[i]) + ' روز' };
    }));

    var run = 0;
    lineChart(chartSection(body, 'کارکرد تجمعی', true), list.map(function (x) { run += x.mins; return run; }),
      list.map(function (x) { return x.date; }));

    if (list.length > 45) {
      var ms = chartSection(body, 'ماه به ماه', true);
      var wrap = el('div', 'chart-scroll');
      var tbl = el('table', 'tbl');
      var thead = el('thead');
      var hr = el('tr');
      ['ماه', 'کارکرد', 'میانگین روز کاری', 'روز ثبت‌شده', 'بدون ثبت'].forEach(function (h) { hr.appendChild(el('th', null, h)); });
      thead.appendChild(hr);
      tbl.appendChild(thead);
      var tbody = el('tbody');
      monthGroups(list).forEach(function (g) {
        var tr = el('tr');
        [
          g.label,
          J.minsText(g.total),
          g.worked ? J.fmtHM(Math.round(g.total / g.worked)) : '—',
          J.fa(g.worked) + ' روز',
          g.missing ? J.fa(g.missing) + ' روز' : '—',
        ].forEach(function (v) { tr.appendChild(el('td', null, v)); });
        tbody.appendChild(tr);
      });
      tbl.appendChild(tbody);
      wrap.appendChild(tbl);
      ms.box.appendChild(wrap);
    }
  }

  function runExport(mode) {
    X.exportExcel(stat.from, stat.to, Array.from(entries.values()), profile, mode)
      .then(function (res) {
        if (!res.ok) {
          if (!res.cancelled && res.error) toast(res.error);
          return;
        }
        meta.lastExportAt = Date.now();
        storage.setMeta('lastExportAt', meta.lastExportAt).catch(function () { /* ignore */ });
        refreshBanners();
        toast(res.method === 'share' ? 'فایل اکسل ارسال شد' : 'فایل اکسل دانلود شد');
      });
  }

  /* ---------- پروژه‌ها و تنظیمات ---------- */
  function renderColorSwatches(container, currentColor, onPick) {
    container.textContent = '';
    DB.PROJECT_COLORS.forEach(function (c) {
      var b = el('button', 'swatch' + (c === currentColor ? ' on' : ''));
      b.type = 'button';
      b.style.background = c;
      b.setAttribute('aria-label', 'انتخاب رنگ ' + c);
      b.addEventListener('click', function () { onPick(c); });
      container.appendChild(b);
    });
  }

  function renderProjectManager() {
    renderColorSwatches($('set-proj-colors'), selectedNewColor, function (c) {
      selectedNewColor = c;
      renderProjectManager();
    });

    var all = allProjectsSorted();
    var archivedCount = all.filter(function (p) { return p.archived; }).length;
    var toggleBtn = $('btn-toggle-archived');
    if (archivedCount) {
      toggleBtn.hidden = false;
      toggleBtn.textContent = showArchivedProjects ? 'مخفی‌کردن بایگانی' : 'بایگانی (' + J.fa(archivedCount) + ')';
    } else {
      toggleBtn.hidden = true;
      showArchivedProjects = false;
    }

    var list = all.filter(function (p) { return showArchivedProjects || !p.archived; });
    var box = $('proj-manage-list');
    box.textContent = '';
    if (!list.length) {
      box.appendChild(el('div', 'empty', 'هنوز پروژه‌ای تعریف نشده است.'));
      return;
    }

    list.forEach(function (p) {
      var usage = projectUsageCount(p.id);
      var item = el('div', 'pm-item' + (p.archived ? ' archived' : ''));

      if (editingProjectId === p.id) {
        var editWrap = el('div', 'pm-edit-row');
        var inp = el('input');
        inp.type = 'text';
        inp.maxLength = DB.MAX_PROJECT_NAME;
        inp.value = p.name;
        var editColor = p.color;
        var saveBtn = el('button', 'btn-sm', 'ذخیره');
        saveBtn.type = 'button';
        var cancelBtn = el('button', 'btn-sm', 'انصراف');
        cancelBtn.type = 'button';
        var swWrap = el('div', 'swatches');
        swWrap.style.width = '100%';
        function drawEditSwatches() {
          renderColorSwatches(swWrap, editColor, function (c) { editColor = c; drawEditSwatches(); });
        }
        drawEditSwatches();

        saveBtn.addEventListener('click', function () {
          var newName = DB.cleanSingleLine(inp.value, DB.MAX_PROJECT_NAME);
          if (!newName) { toast('نام پروژه نمی‌تواند خالی باشد.'); return; }
          var norm = DB.normalizeProjectKey(newName);
          var dup = Array.from(projects.values()).some(function (other) {
            return other.id !== p.id && DB.normalizeProjectKey(other.name) === norm;
          });
          if (dup) { toast('پروژه‌ای با این نام از قبل وجود دارد.'); return; }

          p.name = newName;
          p.color = editColor;
          var updates = [storage.putProject(p)];
          entries.forEach(function (e) {
            var changed = false;
            (e.items || []).forEach(function (it) {
              if (it.projectId === p.id && it.project !== newName) {
                it.project = newName;
                changed = true;
              }
            });
            if (changed) updates.push(storage.putEntry(e));
          });
          Promise.all(updates).then(function () {
            editingProjectId = null;
            renderProjectManager();
            renderLogFilter();
            renderProjectChips();
            renderProjectCards();
            renderList();
            toast('پروژه به‌روزرسانی شد');
          });
        });

        cancelBtn.addEventListener('click', function () { editingProjectId = null; renderProjectManager(); });
        editWrap.appendChild(inp);
        editWrap.appendChild(saveBtn);
        editWrap.appendChild(cancelBtn);
        editWrap.appendChild(swWrap);
        item.appendChild(editWrap);
        box.appendChild(item);
        return;
      }

      var main = el('div', 'pm-main');
      var dot = el('i', 'p-dot');
      dot.style.background = p.color;
      main.appendChild(dot);
      main.appendChild(el('b', null, p.name));
      main.appendChild(el('small', null, usage ? J.fa(usage) + ' روز' : 'بدون ثبت'));

      var btns = el('div', 'pm-btns');
      var editBtn = el('button', 'btn-sm', 'ویرایش');
      editBtn.type = 'button';
      editBtn.addEventListener('click', function () { editingProjectId = p.id; renderProjectManager(); });

      var archBtn = el('button', 'btn-sm', p.archived ? 'فعال‌سازی' : 'بایگانی');
      archBtn.type = 'button';
      archBtn.addEventListener('click', function () {
        p.archived = !p.archived;
        storage.putProject(p).then(function () {
          renderProjectManager();
          renderLogFilter();
          renderProjectChips();
          toast(p.archived ? 'پروژه بایگانی شد (تاریخچه حفظ می‌شود)' : 'پروژه فعال شد');
        });
      });
      btns.appendChild(editBtn);
      btns.appendChild(archBtn);

      if (!usage) {
        var delBtn = el('button', 'btn-sm danger', 'حذف');
        delBtn.type = 'button';
        delBtn.addEventListener('click', function () {
          storage.deleteProject(p.id).then(function () {
            projects.delete(p.id);
            renderProjectManager();
            renderLogFilter();
            renderProjectChips();
            toast('پروژه حذف شد');
          });
        });
        btns.appendChild(delBtn);
      }

      item.appendChild(main);
      item.appendChild(btns);
      box.appendChild(item);
    });
  }

  function formatDateAgo(ts) {
    if (!ts) return 'تاکنون انجام نشده';
    var d = J.tehranToday(new Date(ts));
    return J.longDate(d);
  }

  function renderBackupStats() {
    var box = $('backup-stats');
    box.textContent = '';
    var storageText = persistInfo.persisted ? 'ماندگار (IndexedDB)' : (storage.engine === 'indexedDB' ? 'محلی (IndexedDB)' : 'محلی (Storage)');
    [
      [J.fa(entries.size) + ' روز', 'تعداد روزهای ثبت‌شده'],
      [storageText, 'وضعیت حافظه دستگاه'],
      [formatDateAgo(meta.lastExportAt), 'آخرین خروجی اکسل'],
      [formatDateAgo(meta.lastBackupAt), 'آخرین فایل پشتیبان'],
    ].forEach(function (pair) {
      var s = el('div', 'backup-stat');
      s.appendChild(el('b', null, pair[0]));
      s.appendChild(el('span', null, pair[1]));
      box.appendChild(s);
    });
  }

  function renderSettings() {
    $('set-name').value = profile ? profile.name : '';
    $('set-position').value = profile ? profile.position : '';
    renderProjectManager();
    renderBackupStats();
  }

  /* ---------- پشتیبان‌گیری و بازیابی JSON ---------- */
  function exportBackup() {
    var payload = DB.exportBackupObject({
      profile: profile,
      projects: projects,
      entries: entries,
    });
    var json = JSON.stringify(payload, null, 2);
    var bytes = new TextEncoder().encode(json);
    var filename = 'saatkar-backup_' + J.keyOf(today).replace(/\//g, '-') + '.json';
    X.downloadBytes(bytes, filename, 'application/json;charset=utf-8');
    meta.lastBackupAt = Date.now();
    storage.setMeta('lastBackupAt', meta.lastBackupAt).catch(function () { /* ignore */ });
    renderBackupStats();
    refreshBanners();
    toast('فایل پشتیبان ذخیره شد');
  }

  function applyBackup(mode) {
    if (!pendingBackup) return;
    var plan = DB.planBackupMerge({
      profile: profile,
      projects: projects,
      entries: entries,
    }, pendingBackup, mode);
    if (!plan.ok) {
      toast(plan.error);
      return;
    }
    storage.replaceAll({
      profile: plan.profile,
      projects: plan.projects,
      entries: plan.entries,
      clearDrafts: mode === 'replace',
    }).then(function () {
      profile = plan.profile;
      projects = new Map();
      plan.projects.forEach(function (p) { projects.set(p.id, p); });
      entries = new Map();
      plan.entries.forEach(function (e) { entries.set(e.key, e); });
      if (mode === 'replace') drafts.clear();
      pendingBackup = null;
      $('merge-box').hidden = true;
      var msg = 'بازیابی انجام شد: ' + J.fa(plan.stats.addedEntries) + ' روز جدید' +
        (plan.stats.updatedEntries ? '، ' + J.fa(plan.stats.updatedEntries) + ' روز به‌روزرسانی' : '');
      toast(msg);
      if (restoreFromOnboard) {
        restoreFromOnboard = false;
        if (!profile) {
          $('ob-error').textContent = 'رکوردها بازیابی شد؛ لطفاً نام خودتان را برای ادامه وارد کنید.';
          $('ob-error').hidden = false;
          return;
        }
        enterApp();
      } else {
        setWho();
        renderSettings();
        renderLogFilter();
        renderForm();
        renderList();
      }
    }).catch(function () {
      toast('ذخیره‌ی اطلاعات بازیابی‌شده انجام نشد.');
    });
  }

  function handleBackupFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var parsed = null;
      try { parsed = JSON.parse(String(reader.result || '')); }
      catch (err) { toast('فایل انتخاب‌شده JSON معتبر نیست.'); return; }

      var preview = DB.planBackupMerge({ profile: profile, projects: projects, entries: entries }, parsed, 'merge');
      if (!preview.ok) {
        toast(preview.error);
        return;
      }
      pendingBackup = parsed;

      // اگر کاربر در صفحه شروع اولیه است و هیچ داده‌ای ندارد، مستقیم اعمال کن
      if (restoreFromOnboard && entries.size === 0) {
        applyBackup('merge');
        return;
      }

      var totalInFile = Array.isArray(parsed.entries) ? parsed.entries.length : 0;
      var totalProj = Array.isArray(parsed.projects) ? parsed.projects.length : 0;
      $('merge-summary').textContent = 'فایل شامل ' + J.fa(totalInFile) + ' روز و ' + J.fa(totalProj) + ' پروژه است ' +
        '(' + J.fa(preview.stats.addedEntries) + ' روز جدید و ' + J.fa(preview.stats.updatedEntries) + ' روز به‌روزرسانی). کدام روش را می‌خواهید؟';
      $('merge-box').hidden = false;
    };
    reader.onerror = function () { toast('خواندن فایل انجام نشد.'); };
    reader.readAsText(file, 'utf-8');
  }

  /* ---------- رویدادها و شروع ---------- */
  function wireEvents() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-logo]'), function (n) { n.innerHTML = LOGO; });
    placeSeg();
    if (desktopMedia.addEventListener) desktopMedia.addEventListener('change', placeSeg);
    else if (desktopMedia.addListener) desktopMedia.addListener(placeSeg);

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredInstall = e;
      refreshInstallButtons();
    });
    window.addEventListener('appinstalled', function () {
      deferredInstall = null;
      refreshInstallButtons();
    });

    $('btn-install').addEventListener('click', startInstall);
    $('btn-install-desk').addEventListener('click', startInstall);

    $('ios-banner-close').addEventListener('click', function () {
      try { localStorage.setItem('saatkar_ios_hint_closed', '1'); } catch (e) { /* */ }
      $('ios-banner').hidden = true;
    });
    $('backup-banner-close').addEventListener('click', function () {
      try { sessionStorage.setItem('saatkar_rem_closed', '1'); } catch (e) { /* */ }
      $('backup-banner').hidden = true;
    });

    // زبانه‌ها
    $('tab-log').addEventListener('click', function () { showTab('log'); });
    $('tab-stats').addEventListener('click', function () { showTab('stats'); });
    $('tab-settings').addEventListener('click', function () { showTab('settings'); });

    // شروع اولیه
    $('ob-start').addEventListener('click', function () {
      var name = DB.cleanSingleLine($('ob-name').value, 60);
      var position = DB.cleanSingleLine($('ob-position').value, 60);
      if (!name) {
        $('ob-error').textContent = 'لطفاً نام و نام خانوادگی خودتان را وارد کنید.';
        $('ob-error').hidden = false;
        $('ob-name').focus();
        return;
      }
      profile = DB.normalizeProfile({ name: name, position: position, createdAt: Date.now() });
      storage.setMeta('profile', profile).then(function () {
        enterApp();
        toast('خوش آمدید ' + profile.name);
      });
    });
    $('ob-name').addEventListener('keydown', function (ev) { if (ev.key === 'Enter') $('ob-start').click(); });
    $('ob-position').addEventListener('keydown', function (ev) { if (ev.key === 'Enter') $('ob-start').click(); });
    $('ob-restore').addEventListener('click', function () {
      restoreFromOnboard = true;
      $('backup-file-input').value = '';
      $('backup-file-input').click();
    });

    // تقویم‌ها
    var logCal = makeCalendar($('cal-log'));
    var statCal = makeCalendar($('cal-stats'));

    $('btn-prev').addEventListener('click', function () { selectDay(J.addDays(sel, -1), true); });
    $('btn-next').addEventListener('click', function () { selectDay(J.addDays(sel, 1), true); });
    $('btn-today').addEventListener('click', function () { selectDay(today); });
    $('btn-today-desk').addEventListener('click', function () { selectDay(today); });
    $('btn-date').addEventListener('click', function () {
      toggleCalendar(logCal, sel, function (d) { selectDay(d, true); }, $('btn-date'));
    });

    // ساعت و فرم روزانه
    Array.prototype.forEach.call(document.querySelectorAll('.btn-now'), function (b) {
      b.addEventListener('click', function () { setNow($(b.dataset.target)); });
    });
    inStart.addEventListener('input', onFormChanged);
    inEnd.addEventListener('input', onFormChanged);
    inGeneral.addEventListener('input', onFormChanged);

    $('new-proj-add').addEventListener('click', addInlineNewProject);
    $('new-proj-input').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); addInlineNewProject(); }
    });
    $('btn-copy-prev').addEventListener('click', copyPreviousDayProjects);

    btnSave.addEventListener('click', saveCurrentDay);
    btnDelete.addEventListener('click', removeCurrentDay);

    // لیست روزها و فیلتر پروژه
    $('log-filter').addEventListener('change', function () {
      filterProjectId = $('log-filter').value;
      listCount = PAGE_SIZE;
      renderList();
    });
    $('btn-more').addEventListener('click', function () {
      listCount += PAGE_SIZE;
      renderList();
    });
    $('days').addEventListener('click', function (ev) {
      var btn = ev.target.closest('button.day');
      if (!btn) return;
      selectDay({ jy: +btn.dataset.jy, jm: +btn.dataset.jm, jd: +btn.dataset.jd });
    });

    // آمار و اکسل
    configureExportButtons();
    $('btn-export-primary').addEventListener('click', function () {
      runExport(X.canShareXlsx() ? 'share' : 'download');
    });
    $('btn-export-dl').addEventListener('click', function () {
      runExport('download');
    });
    $('range-from').addEventListener('click', function () {
      toggleCalendar(statCal, stat.from, function (d) { setRange(d, stat.to, 'custom'); }, $('range-from'));
    });
    $('range-to').addEventListener('click', function () {
      toggleCalendar(statCal, stat.to, function (d) { setRange(stat.from, d, 'custom'); }, $('range-to'));
    });

    // تنظیمات: پروفایل
    $('set-profile-save').addEventListener('click', function () {
      var name = DB.cleanSingleLine($('set-name').value, 60);
      var position = DB.cleanSingleLine($('set-position').value, 60);
      if (!name) { toast('نام و نام خانوادگی نمی‌تواند خالی باشد.'); return; }
      profile = DB.normalizeProfile({ name: name, position: position, createdAt: profile ? profile.createdAt : Date.now() });
      storage.setMeta('profile', profile).then(function () {
        setWho();
        toast('مشخصات ذخیره شد');
      });
    });

    // تنظیمات: مدیریت پروژه‌ها
    $('set-proj-add').addEventListener('click', function () {
      var inp = $('set-proj-name');
      var name = DB.cleanSingleLine(inp.value, DB.MAX_PROJECT_NAME);
      if (!name) { inp.focus(); return; }
      ensureProjectByName(name, selectedNewColor).then(function (p) {
        if (!p) return;
        inp.value = '';
        selectedNewColor = DB.pickColor(projects.size);
        renderProjectManager();
        renderLogFilter();
        renderProjectChips();
        toast('پروژه «' + p.name + '» اضافه شد');
      });
    });
    $('set-proj-name').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); $('set-proj-add').click(); }
    });
    $('btn-toggle-archived').addEventListener('click', function () {
      showArchivedProjects = !showArchivedProjects;
      renderProjectManager();
    });

    // تنظیمات: پشتیبان‌گیری
    $('btn-backup-export').addEventListener('click', exportBackup);
    $('btn-backup-import').addEventListener('click', function () {
      restoreFromOnboard = false;
      $('backup-file-input').value = '';
      $('backup-file-input').click();
    });
    $('backup-file-input').addEventListener('change', function (ev) {
      var file = ev.target.files && ev.target.files[0];
      if (file) handleBackupFile(file);
    });
    $('btn-merge-smart').addEventListener('click', function () { applyBackup('merge'); });
    $('btn-merge-replace').addEventListener('click', function () { applyBackup('replace'); });
    $('btn-merge-cancel').addEventListener('click', function () {
      pendingBackup = null;
      $('merge-box').hidden = true;
    });

    // بستن تقویم‌ها با کلیک بیرون یا Escape
    document.addEventListener('click', function (ev) {
      calendars.forEach(function (cal) {
        if (!cal.isOpen()) return;
        if (cal.anchor && cal.anchor.contains(ev.target)) return;
        if (ev.target.closest('.calendar')) return;
        cal.close();
      });
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') calendars.forEach(function (c) { c.close(); });
    });

    // اگر اپ تا فردا باز بماند، با برگشت کاربر تاریخ امروز تازه می‌شود
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      var freshToday = J.tehranToday();
      if (J.keyOf(freshToday) !== J.keyOf(today)) {
        var wasOnToday = J.keyOf(sel) === J.keyOf(today);
        today = freshToday;
        if (wasOnToday) sel = today;
        if (profile) {
          renderDate();
          renderList();
        }
      }
    });
  }

  function boot() {
    wireEvents();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(function () { /* اختیاری */ });
    }

    Promise.all([DB.openStorage(), DB.requestPersistence()])
      .then(function (res) {
        storage = res[0];
        persistInfo = res[1];
        $('side-storage-label').textContent = persistInfo.persisted ? 'حافظه ماندگار آفلاین' : 'ذخیره محلی آفلاین';
        return storage.loadAll();
      })
      .then(function (data) {
        profile = data.profile || null;
        meta = data.meta || {};
        projects = new Map();
        (data.projects || []).forEach(function (p, i) {
          var np = DB.normalizeProject(p, i);
          if (np) projects.set(np.id, np);
        });
        entries = new Map();
        (data.entries || []).forEach(function (e) {
          var ne = DB.normalizeEntry(e);
          if (ne) entries.set(ne.key, ne);
        });
        drafts = new Map();
        Object.keys(data.drafts || {}).forEach(function (k) {
          if (data.drafts[k]) drafts.set(k, data.drafts[k]);
        });

        refreshInstallButtons();
        if (!profile) showOnboarding();
        else enterApp();
      })
      .catch(function () {
        toast('خطا در باز کردن حافظه محلی مرورگر.');
      });
  }

  boot();
})();
