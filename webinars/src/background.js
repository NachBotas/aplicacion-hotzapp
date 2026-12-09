// Fondo de Whazaa Webinars (service worker). Cada minuto:
// 1) vuelve a leer las planillas conectadas (cada 2 min) y baja los archivos de Drive,
// 2) avisa unos minutos antes de cada envío y, si WhatsApp Web está cerrado, lo abre,
// 3) avisa si un mensaje no salió a tiempo.
// El envío en sí lo hace la pestaña de WhatsApp Web.
importScripts('common.js', 'sheet.js');

const SYNC_EVERY = 2 * 60000;
const MAX_FILE = 60 * 1024 * 1024; // WhatsApp Web no manda archivos mucho más grandes

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create('tick', { periodInMinutes: 1 });
  tick();
});
chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create('tick', { periodInMinutes: 1 });
  tick(true);
});
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'tick') tick(); });

const notify = (id, title, message) =>
  chrome.notifications.create(id || '', { type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon128.png'), title, message, priority: 2 });
const waTab = async () => (await chrome.tabs.query({ url: 'https://web.whatsapp.com/*' }))[0] || null;
async function openWhatsApp(active) {
  const t = await waTab();
  if (t) { if (active) chrome.tabs.update(t.id, { active: true }); return t; }
  return chrome.tabs.create({ url: 'https://web.whatsapp.com/', active: !!active });
}
chrome.notifications.onClicked.addListener(() => openWhatsApp(true));

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg) return;
  if (msg.type === 'notify') notify('', msg.title || 'Whazaa Webinars', msg.message || '');
  else if (msg.type === 'openSheets') {
    // Las planillas de Google que tenés abiertas en Chrome (para no tener que copiar links).
    chrome.tabs.query({ url: 'https://docs.google.com/spreadsheets/*' }).then((tabs) => {
      const seen = new Set();
      const out = [];
      for (const t of tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))) {
        const m = /\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/.exec(t.url || '');
        if (!m || seen.has(m[1])) continue;
        seen.add(m[1]);
        out.push({ url: t.url, sheetId: m[1], title: (t.title || '').replace(/\s+-\s+(Hojas de cálculo de Google|Google Sheets|Planilhas Google)\s*$/i, '').trim() || 'Planilla sin nombre' });
      }
      reply(out);
    }, () => reply([]));
    return true;
  } else if (msg.type === 'sync') {
    syncAll(true, msg.id).then(() => reply({ ok: true }), (e) => reply({ ok: false, error: e.message }));
    return true;
  }
});
chrome.action.onClicked.addListener(async (tab) => {
  if (tab.url && tab.url.startsWith('https://web.whatsapp.com')) chrome.tabs.sendMessage(tab.id, { type: 'toggle' }).catch(() => {});
  else openWhatsApp(true);
});

// ---------------- bajar de Google ----------------
function fileNameOf(res) {
  const cd = res.headers.get('content-disposition') || '';
  const star = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(cd);
  if (star) { try { return decodeURIComponent(star[1].trim().replace(/^"|"$/g, '')); } catch (_) {} }
  const plain = /filename="?([^";]+)"?/i.exec(cd);
  return plain ? plain[1] : '';
}
const NOT_SHARED = 'No pude abrirla. Abrí la planilla en este Chrome con tu cuenta de Google, o compartila como “Cualquier persona con el enlace: lector”.';
async function fetchSheet(sheetId) {
  const urls = [
    `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=xlsx`,
    `https://drive.usercontent.google.com/download?id=${sheetId}&export=download&confirm=t`
  ];
  for (const u of urls) {
    try {
      const r = await fetch(u, { credentials: 'include', cache: 'no-store' });
      if (!r.ok) continue;
      const buf = await r.arrayBuffer();
      const b = new Uint8Array(buf, 0, 2);
      if (b[0] === 0x50 && b[1] === 0x4b) return { buf, title: fileNameOf(r).replace(/\.xlsx$/i, '') };
    } catch (_) {}
  }
  throw new Error(NOT_SHARED);
}
const EXT_MIME = { ogg: 'audio/ogg', opus: 'audio/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', aac: 'audio/aac', mp4: 'video/mp4', mov: 'video/quicktime', '3gp': 'video/3gpp', webm: 'video/webm', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf' };
async function fetchDriveFile(fileId) {
  const r = await fetch(`https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t`, { credentials: 'include' });
  const ct = (r.headers.get('content-type') || '').split(';')[0].trim();
  if (!r.ok || ct === 'text/html') throw new Error('No pude bajar el archivo: compartilo como “Cualquier persona con el enlace” o abrí Drive en este Chrome con tu cuenta.');
  const len = +r.headers.get('content-length') || 0;
  if (len > MAX_FILE) throw new Error(`El archivo pesa ${Math.round(len / 1048576)} MB: WhatsApp Web acepta hasta unos 60 MB`);
  const u8 = new Uint8Array(await r.arrayBuffer());
  if (u8.length > MAX_FILE) throw new Error(`El archivo pesa ${Math.round(u8.length / 1048576)} MB: WhatsApp Web acepta hasta unos 60 MB`);
  const name = fileNameOf(r) || fileId;
  const ext = (/\.([a-z0-9]{2,4})$/i.exec(name) || [])[1];
  const mime = !ct || ct === 'application/octet-stream' || ct === 'binary/octet-stream' ? EXT_MIME[(ext || '').toLowerCase()] || 'application/octet-stream' : ct;
  return { name, mime, size: u8.length, dataUrl: HZ.bytesToDataUrl(u8, mime) };
}

// ---------------- sincronizar ----------------
let syncing = null;
function syncAll(force, onlyId) {
  if (syncing) return syncing.then(() => (force ? syncAll(false, onlyId) : null));
  syncing = (async () => {
    const campaigns = await HZ.get('campaigns', []);
    const data = await HZ.get('wdata', {});
    for (const c of campaigns) {
      if (onlyId && c.id !== onlyId) continue;
      const d = data[c.id] || {};
      if (!force && d.lastSync && Date.now() - d.lastSync < SYNC_EVERY) continue;
      try {
        const { buf, title } = await fetchSheet(c.sheetId);
        const sheet = await HZ.sheet.readXlsx(buf, c.sheetName);
        const parsed = HZ.sheet.parseRows(sheet);
        data[c.id] = { rows: parsed.rows, hasChecked: parsed.hasChecked, title: title || d.title || '', sheets: sheet.sheets, sheetName: sheet.name, lastSync: Date.now(), error: '' };
      } catch (e) {
        data[c.id] = { ...d, lastSync: Date.now(), error: e.message || String(e) };
      }
      await HZ.update('wdata', {}, (cur) => ({ ...cur, [c.id]: data[c.id] }));
    }
    // sacar datos de planillas desconectadas
    const ids = new Set(campaigns.map((c) => c.id));
    await HZ.update('wdata', {}, (cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => ids.has(k))));
    await syncFiles(campaigns, data);
  })().finally(() => { syncing = null; });
  return syncing;
}

async function syncFiles(campaigns, data) {
  const need = new Map();
  for (const c of campaigns) {
    for (const r of (data[c.id] && data[c.id].rows) || []) {
      if (r.fileId && (r.at == null || r.at > Date.now() - 2 * 86400000)) need.set(r.fileId, r);
    }
  }
  const files = await HZ.get('wfiles', {});
  let n = 0;
  for (const [fileId] of need) {
    const f = files[fileId];
    const have = f && f.ok && (await HZ.getMedia(HZ.mediaId(fileId)));
    if (have) continue;
    if (f && !f.ok && Date.now() - f.at < 5 * 60000) continue; // reintenta cada 5 min
    if (n++ >= 6) break; // de a poco: el resto en la próxima vuelta
    try {
      const m = await fetchDriveFile(fileId);
      await HZ.saveMedia({ id: HZ.mediaId(fileId), fileId, ...m });
      files[fileId] = { ok: true, name: m.name, mime: m.mime, size: m.size, at: Date.now() };
    } catch (e) {
      files[fileId] = { ok: false, error: e.message, at: Date.now() };
    }
    await HZ.update('wfiles', {}, (cur) => ({ ...cur, [fileId]: files[fileId] }));
  }
  // borrar archivos que ya no usa ninguna planilla
  const all = await chrome.storage.local.get(null);
  const used = new Set();
  for (const c of campaigns) for (const r of (data[c.id] && data[c.id].rows) || []) if (r.fileId) used.add(r.fileId);
  const drop = Object.keys(all).filter((k) => k.startsWith('media:wm_') && !used.has(k.slice(9)));
  if (drop.length) await chrome.storage.local.remove(drop);
  if (drop.length) await HZ.update('wfiles', {}, (cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => used.has(k))));
}

// ---------------- avisos ----------------
async function tick(startup) {
  await syncAll(false).catch(() => {});
  const s = await HZ.settings();
  const campaigns = (await HZ.get('campaigns', [])).filter((c) => c.active !== false && c.groups && c.groups.length);
  const data = await HZ.get('wdata', {});
  const state = await HZ.get('wstate', {});
  const notes = await HZ.get('wnotes', {});
  const now = Date.now();
  const tab = await waTab();
  let changed = false;
  let wantOpen = false;
  const missed = [];
  for (const c of campaigns) {
    for (const r of (data[c.id] && data[c.id].rows) || []) {
      const groups = c.groups.filter((g) => HZ.dueFor(c, r, g));
      if (!groups.length) continue;
      const k = c.id + '|' + r.key;
      const n = (notes[k] = notes[k] || {});
      const pending = groups.filter((g) => !state[k + '|' + g.id]);
      const st = groups.map((g) => state[k + '|' + g.id]).filter(Boolean);
      if (st.some((x) => x.s === 'missed') && !n.missed) { missed.push(`${r.label} (${HZ.fmtWhen(r.at)})`); n.missed = 1; changed = true; }
      if (!pending.length) continue;
      const left = r.at - now;
      if (left > 0 && left <= s.warnBefore * 60000 && !n.warned) {
        n.warned = 1; changed = true;
        if (!tab) notify('warn-' + k, `En ${Math.ceil(left / 60000)} min sale “${r.label}”`, s.autoOpen ? 'Abro WhatsApp Web para que salga a tiempo. Dejalo abierto.' : 'Abrí WhatsApp Web y dejalo abierto para que salga.');
        if (!tab && s.autoOpen) wantOpen = true;
      }
      if (left <= 0 && left > -s.tolerance * 60000 && !tab && s.autoOpen && !n.opened) { n.opened = 1; changed = true; wantOpen = true; }
      if (left <= -s.tolerance * 60000 && !r.sendLate && !n.missed && !tab) { missed.push(`${r.label} (${HZ.fmtWhen(r.at)})`); n.missed = 1; changed = true; }
    }
  }
  if (wantOpen) await openWhatsApp(false);
  if (missed.length) {
    notify('missed', missed.length === 1 ? '⚠️ Un mensaje no salió a tiempo' : `⚠️ ${missed.length} mensajes no salieron a tiempo`,
      missed.slice(0, 3).join(' · ') + (missed.length > 3 ? '…' : '') + '\nAbrí WhatsApp Web: vas a poder enviarlos ahora o descartarlos.');
  }
  if (changed) await HZ.update('wnotes', {}, (cur) => ({ ...cur, ...notes }));
}
