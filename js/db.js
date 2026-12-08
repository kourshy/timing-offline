/* لایه ذخیره‌سازی آفلاین (IndexedDB با fallback به localStorage)،
   اعتبارسنجی رکوردها، مدیریت پروژه‌ها، پیش‌نویس و پشتیبان‌گیری/ادغام هوشمند */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./jalali.js'));
  } else {
    root.LocalDB = factory(root.Jalali);
  }
})(typeof self !== 'undefined' ? self : this, function (J) {
  'use strict';

  var DB_NAME = 'saatkar_offline_v1';
  var DB_VERSION = 1;
  var LS_FALLBACK_KEY = 'saatkar_offline_fallback_v1';
  var MAX_PROJECT_NAME = 80;
  var MAX_ITEM_NOTE = 2000;
  var MAX_GENERAL_NOTE = 4000;
  var MAX_ITEMS_PER_DAY = 30;

  var PROJECT_COLORS = [
    '#0f766e', '#2563eb', '#7c3aed', '#d97706', '#dc2626',
    '#059669', '#0284c7', '#db2777', '#4f46e5', '#65a30d',
  ];

  function cleanSingleLine(value, max) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/[\u0000-\u001f\u007f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max || 100);
  }

  function cleanMultiline(value, max) {
    return String(value === undefined || value === null ? '' : value)
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]+/g, '')
      .trim()
      .slice(0, max || 4000);
  }

  // نرمال‌سازی اسم پروژه برای مقایسه (یکسان‌سازی ي/ی و ك/ک و نیم‌فاصله/فاصله)
  function normalizeProjectKey(name) {
    return cleanSingleLine(name, MAX_PROJECT_NAME)
      .replace(/ي/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/\u200c+/g, ' ')
      .replace(/\s+/g, ' ')
      .toLowerCase();
  }

  function makeId(prefix) {
    var rnd = '';
    try {
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        var bytes = new Uint8Array(6);
        crypto.getRandomValues(bytes);
        for (var i = 0; i < bytes.length; i++) rnd += bytes[i].toString(16).padStart(2, '0');
      }
    } catch (err) { /* fallback */ }
    if (!rnd) rnd = Math.random().toString(16).slice(2, 14);
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + rnd;
  }

  function pickColor(index) {
    return PROJECT_COLORS[Math.abs(index || 0) % PROJECT_COLORS.length];
  }

  function normalizeItems(rawItems) {
    if (!Array.isArray(rawItems)) return [];
    var out = [];
    var seen = Object.create(null);
    for (var i = 0; i < rawItems.length && out.length < MAX_ITEMS_PER_DAY; i++) {
      var it = rawItems[i];
      if (!it || typeof it !== 'object') continue;
      var project = cleanSingleLine(it.project, MAX_PROJECT_NAME);
      if (!project) continue;
      var pKey = normalizeProjectKey(project);
      var note = cleanMultiline(it.note, MAX_ITEM_NOTE);
      if (seen[pKey]) {
        // اگر نام پروژه تکراری بود، توضیح را ادغام کن تا داده‌ای گم نشود
        if (note) {
          var prev = seen[pKey];
          prev.note = prev.note ? cleanMultiline(prev.note + '\n' + note, MAX_ITEM_NOTE) : note;
        }
        continue;
      }
      var item = {
        projectId: typeof it.projectId === 'string' && it.projectId ? it.projectId.slice(0, 64) : '',
        project: project,
        note: note,
      };
      seen[pKey] = item;
      out.push(item);
    }
    return out;
  }

  function normalizeEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var d = J.parseDate(raw) || J.parseKey(raw.key);
    if (!d) return null;
    var start = J.normalizeTime(raw.start);
    var end = J.normalizeTime(raw.end);
    if (start === null || end === null) return null;
    var items = normalizeItems(raw.items);
    // سازگاری با رکوردهای ساده‌ای که فقط notes دارند
    var generalNote = cleanMultiline(raw.generalNote !== undefined ? raw.generalNote : raw.notes, MAX_GENERAL_NOTE);
    return {
      key: J.keyOf(d),
      jy: d.jy,
      jm: d.jm,
      jd: d.jd,
      start: start,
      end: end,
      items: items,
      generalNote: generalNote,
      updatedAt: Number(raw.updatedAt) || Date.now(),
    };
  }

  function validateEntry(raw, today) {
    var d = J.parseDate(raw) || J.parseKey(raw && raw.key);
    if (!d) return 'تاریخ نامعتبر است.';
    var refToday = today || J.tehranToday();
    if (J.num(d) > J.num(refToday)) return 'تاریخ نمی‌تواند در آینده باشد.';
    var start = J.normalizeTime(raw.start);
    var end = J.normalizeTime(raw.end);
    if (start === null) return 'ساعت شروع نامعتبر است.';
    if (end === null) return 'ساعت اتمام نامعتبر است.';
    if (!start && end) return 'ساعت شروع را وارد کنید.';
    var items = normalizeItems(raw.items);
    var generalNote = cleanMultiline(raw.generalNote, MAX_GENERAL_NOTE);
    if (!start && !items.length && !generalNote) {
      return 'حداقل ساعت شروع، یک پروژه یا یک توضیح وارد کنید.';
    }
    return '';
  }

  function normalizeProject(raw, fallbackIdx) {
    if (!raw || typeof raw !== 'object') return null;
    var name = cleanSingleLine(raw.name, MAX_PROJECT_NAME);
    if (!name) return null;
    var color = typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color)
      ? raw.color.toLowerCase()
      : pickColor(fallbackIdx || 0);
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 64) : makeId('p'),
      name: name,
      color: color,
      archived: !!raw.archived,
      createdAt: Number(raw.createdAt) || Date.now(),
      lastUsedAt: Number(raw.lastUsedAt) || Number(raw.createdAt) || Date.now(),
    };
  }

  function normalizeProfile(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var name = cleanSingleLine(raw.name, 60);
    if (!name) return null;
    return {
      name: name,
      position: cleanSingleLine(raw.position, 60),
      createdAt: Number(raw.createdAt) || Date.now(),
    };
  }

  function exportBackupObject(state) {
    var entriesArr = Array.isArray(state.entries)
      ? state.entries.slice()
      : Array.from((state.entries || new Map()).values());
    entriesArr.sort(function (a, b) { return J.num(a) - J.num(b); });

    var projectsArr = Array.isArray(state.projects)
      ? state.projects.slice()
      : Array.from((state.projects || new Map()).values());

    return {
      app: 'saatkar-offline',
      version: 1,
      exportedAt: new Date().toISOString(),
      profile: state.profile ? normalizeProfile(state.profile) : null,
      projects: projectsArr,
      entries: entriesArr,
    };
  }

  // ادغام هوشمند یا جایگزینی پشتیبان JSON
  // mode: 'merge' (پیش‌فرض، بدون حذف رکوردهای جدیدتر) | 'replace'
  function planBackupMerge(current, incoming, mode) {
    if (!incoming || typeof incoming !== 'object') {
      return { ok: false, error: 'فایل پشتیبان نامعتبر است.' };
    }
    if (incoming.app && incoming.app !== 'saatkar-offline') {
      return { ok: false, error: 'این فایل مربوط به اپ «ساعت کار» نیست.' };
    }
    if (!Array.isArray(incoming.entries) && !Array.isArray(incoming.projects)) {
      return { ok: false, error: 'ساختار فایل پشتیبان قابل خواندن نیست.' };
    }

    var replace = mode === 'replace';
    var nextProjects = new Map();
    var byNormName = Object.create(null);
    var idRemap = Object.create(null);

    if (!replace && current && current.projects) {
      var curProjList = Array.isArray(current.projects) ? current.projects : Array.from(current.projects.values());
      curProjList.forEach(function (p, idx) {
        var np = normalizeProject(p, idx);
        if (!np) return;
        nextProjects.set(np.id, np);
        byNormName[normalizeProjectKey(np.name)] = np.id;
      });
    }

    var addedProjects = 0;
    (incoming.projects || []).forEach(function (raw, idx) {
      var p = normalizeProject(raw, nextProjects.size + idx);
      if (!p) return;
      var norm = normalizeProjectKey(p.name);
      if (nextProjects.has(p.id)) {
        var existing = nextProjects.get(p.id);
        if (p.lastUsedAt > existing.lastUsedAt) {
          existing.lastUsedAt = p.lastUsedAt;
          existing.archived = existing.archived && p.archived;
        }
        return;
      }
      if (byNormName[norm]) {
        idRemap[p.id] = byNormName[norm];
        var match = nextProjects.get(byNormName[norm]);
        if (p.lastUsedAt > match.lastUsedAt) match.lastUsedAt = p.lastUsedAt;
        return;
      }
      nextProjects.set(p.id, p);
      byNormName[norm] = p.id;
      addedProjects++;
    });

    var nextEntries = new Map();
    if (!replace && current && current.entries) {
      var curEntList = Array.isArray(current.entries) ? current.entries : Array.from(current.entries.values());
      curEntList.forEach(function (e) {
        var ne = normalizeEntry(e);
        if (ne) nextEntries.set(ne.key, ne);
      });
    }

    var addedEntries = 0, updatedEntries = 0, keptEntries = 0, skippedEntries = 0;
    (incoming.entries || []).forEach(function (raw) {
      var e = normalizeEntry(raw);
      if (!e) { skippedEntries++; return; }
      // اطمینان از وجود پروژه در لیست پروژه‌ها و تطبیق projectId
      e.items = e.items.map(function (it) {
        var mappedId = it.projectId && idRemap[it.projectId] ? idRemap[it.projectId] : it.projectId;
        var norm = normalizeProjectKey(it.project);
        if (mappedId && nextProjects.has(mappedId)) {
          return { projectId: mappedId, project: nextProjects.get(mappedId).name, note: it.note };
        }
        if (byNormName[norm]) {
          var pid = byNormName[norm];
          return { projectId: pid, project: nextProjects.get(pid).name, note: it.note };
        }
        var created = normalizeProject({ id: mappedId || makeId('p'), name: it.project }, nextProjects.size);
        nextProjects.set(created.id, created);
        byNormName[norm] = created.id;
        addedProjects++;
        return { projectId: created.id, project: created.name, note: it.note };
      });

      var prev = nextEntries.get(e.key);
      if (!prev) {
        nextEntries.set(e.key, e);
        addedEntries++;
      } else if (replace || e.updatedAt > prev.updatedAt) {
        nextEntries.set(e.key, e);
        updatedEntries++;
      } else {
        keptEntries++;
      }
    });

    var nextProfile = (current && current.profile) ? normalizeProfile(current.profile) : null;
    if (replace || !nextProfile) {
      var incProf = normalizeProfile(incoming.profile);
      if (incProf) nextProfile = incProf;
    }

    return {
      ok: true,
      profile: nextProfile,
      projects: Array.from(nextProjects.values()),
      entries: Array.from(nextEntries.values()),
      stats: {
        addedEntries: addedEntries,
        updatedEntries: updatedEntries,
        keptEntries: keptEntries,
        skippedEntries: skippedEntries,
        addedProjects: addedProjects,
      },
    };
  }

  // ---------- پیاده‌سازی IndexedDB (+ fallback localStorage) ----------

  function createFallbackStorage() {
    function readAll() {
      try {
        var raw = localStorage.getItem(LS_FALLBACK_KEY);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') return parsed;
        }
      } catch (err) { /* ignore */ }
      return { meta: {}, projects: {}, entries: {}, drafts: {} };
    }
    function writeAll(data) {
      try { localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(data)); }
      catch (err) { throw new Error('حافظه‌ی مرورگر پر است یا در دسترس نیست.'); }
    }
    return {
      engine: 'localStorage',
      loadAll: function () {
        var d = readAll();
        return Promise.resolve({
          profile: normalizeProfile(d.meta.profile),
          meta: d.meta || {},
          projects: Object.keys(d.projects || {}).map(function (k) { return d.projects[k]; }),
          entries: Object.keys(d.entries || {}).map(function (k) { return d.entries[k]; }),
          drafts: d.drafts || {},
        });
      },
      setMeta: function (key, value) {
        var d = readAll();
        d.meta[key] = value;
        writeAll(d);
        return Promise.resolve();
      },
      putEntry: function (entry) {
        var d = readAll();
        d.entries[entry.key] = entry;
        writeAll(d);
        return Promise.resolve(entry);
      },
      deleteEntry: function (key) {
        var d = readAll();
        delete d.entries[key];
        writeAll(d);
        return Promise.resolve();
      },
      putProject: function (project) {
        var d = readAll();
        d.projects[project.id] = project;
        writeAll(d);
        return Promise.resolve(project);
      },
      deleteProject: function (id) {
        var d = readAll();
        delete d.projects[id];
        writeAll(d);
        return Promise.resolve();
      },
      putDraft: function (key, draft) {
        var d = readAll();
        if (draft) d.drafts[key] = draft;
        else delete d.drafts[key];
        writeAll(d);
        return Promise.resolve();
      },
      replaceAll: function (data) {
        var d = readAll();
        d.projects = {};
        (data.projects || []).forEach(function (p) { d.projects[p.id] = p; });
        d.entries = {};
        (data.entries || []).forEach(function (e) { d.entries[e.key] = e; });
        if (data.profile) d.meta.profile = data.profile;
        if (data.clearDrafts) d.drafts = {};
        writeAll(d);
        return Promise.resolve();
      },
    };
  }

  function openIdb() {
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('no-indexeddb'));
        return;
      }
      var req;
      try { req = indexedDB.open(DB_NAME, DB_VERSION); }
      catch (err) { reject(err); return; }

      req.onupgradeneeded = function (ev) {
        var db = ev.target.result;
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('entries')) db.createObjectStore('entries', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts', { keyPath: 'key' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('idb-open-failed')); };
    });
  }

  function reqPromise(req) {
    return new Promise(function (resolve, reject) {
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function txDone(tx) {
    return new Promise(function (resolve, reject) {
      tx.oncomplete = function () { resolve(); };
      tx.onerror = function () { reject(tx.error || new Error('tx-error')); };
      tx.onabort = function () { reject(tx.error || new Error('tx-abort')); };
    });
  }

  function openStorage() {
    return openIdb().then(function (db) {
      return {
        engine: 'indexedDB',
        loadAll: function () {
          var tx = db.transaction(['meta', 'projects', 'entries', 'drafts'], 'readonly');
          return Promise.all([
            reqPromise(tx.objectStore('meta').getAll()),
            reqPromise(tx.objectStore('projects').getAll()),
            reqPromise(tx.objectStore('entries').getAll()),
            reqPromise(tx.objectStore('drafts').getAll()),
          ]).then(function (res) {
            var meta = {};
            res[0].forEach(function (row) { meta[row.key] = row.value; });
            var drafts = {};
            res[3].forEach(function (row) { drafts[row.key] = row.value; });
            return {
              profile: normalizeProfile(meta.profile),
              meta: meta,
              projects: res[1] || [],
              entries: res[2] || [],
              drafts: drafts,
            };
          });
        },
        setMeta: function (key, value) {
          var tx = db.transaction('meta', 'readwrite');
          tx.objectStore('meta').put({ key: key, value: value });
          return txDone(tx);
        },
        putEntry: function (entry) {
          var tx = db.transaction('entries', 'readwrite');
          tx.objectStore('entries').put(entry);
          return txDone(tx).then(function () { return entry; });
        },
        deleteEntry: function (key) {
          var tx = db.transaction('entries', 'readwrite');
          tx.objectStore('entries').delete(key);
          return txDone(tx);
        },
        putProject: function (project) {
          var tx = db.transaction('projects', 'readwrite');
          tx.objectStore('projects').put(project);
          return txDone(tx).then(function () { return project; });
        },
        deleteProject: function (id) {
          var tx = db.transaction('projects', 'readwrite');
          tx.objectStore('projects').delete(id);
          return txDone(tx);
        },
        putDraft: function (key, draft) {
          var tx = db.transaction('drafts', 'readwrite');
          if (draft) tx.objectStore('drafts').put({ key: key, value: draft });
          else tx.objectStore('drafts').delete(key);
          return txDone(tx);
        },
        replaceAll: function (data) {
          var stores = ['meta', 'projects', 'entries'].concat(data.clearDrafts ? ['drafts'] : []);
          var tx = db.transaction(stores, 'readwrite');
          var pStore = tx.objectStore('projects');
          var eStore = tx.objectStore('entries');
          pStore.clear();
          (data.projects || []).forEach(function (p) { pStore.put(p); });
          eStore.clear();
          (data.entries || []).forEach(function (e) { eStore.put(e); });
          if (data.profile) tx.objectStore('meta').put({ key: 'profile', value: data.profile });
          if (data.clearDrafts) tx.objectStore('drafts').clear();
          return txDone(tx);
        },
      };
    }).catch(function () {
      return createFallbackStorage();
    });
  }

  function requestPersistence() {
    if (typeof navigator === 'undefined' || !navigator.storage || !navigator.storage.persist) {
      return Promise.resolve({ supported: false, persisted: false });
    }
    return navigator.storage.persisted().then(function (already) {
      if (already) return { supported: true, persisted: true };
      return navigator.storage.persist().then(function (granted) {
        return { supported: true, persisted: !!granted };
      });
    }).catch(function () {
      return { supported: false, persisted: false };
    });
  }

  return {
    DB_NAME: DB_NAME,
    PROJECT_COLORS: PROJECT_COLORS,
    MAX_PROJECT_NAME: MAX_PROJECT_NAME,
    MAX_ITEM_NOTE: MAX_ITEM_NOTE,
    MAX_GENERAL_NOTE: MAX_GENERAL_NOTE,
    cleanSingleLine: cleanSingleLine,
    cleanMultiline: cleanMultiline,
    normalizeProjectKey: normalizeProjectKey,
    makeId: makeId,
    pickColor: pickColor,
    normalizeItems: normalizeItems,
    normalizeEntry: normalizeEntry,
    validateEntry: validateEntry,
    normalizeProject: normalizeProject,
    normalizeProfile: normalizeProfile,
    exportBackupObject: exportBackupObject,
    planBackupMerge: planBackupMerge,
    openStorage: openStorage,
    requestPersistence: requestPersistence,
  };
});
