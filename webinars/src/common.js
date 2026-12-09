// Cosas compartidas entre el fondo (service worker) y WhatsApp Web.
// Todo se guarda en chrome.storage.local, en esta computadora.
(function () {
  const HZ = (globalThis.HZ = globalThis.HZ || {});

  HZ.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  HZ.norm = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  HZ.hash = (s) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36);
  };
  HZ.sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---- qué se guarda ----
  // campaigns: [{ id, name, url, sheetId, sheetName, groups:[{id,name,addedAt}], active, onlyChecked, connectedAt }]   (lo edita el panel)
  // wdata:     { [campaignId]: { rows, lastSync, error, title, sheets, hasChecked } }                                       (lo escribe el fondo)
  // wfiles:    { [fileIdDeDrive]: { ok, error, name, mime, size, at } }                                                       (lo escribe el fondo)
  // wstate:    { "campaña|fila|grupo": { s:'sending'|'sent'|'failed'|'missed'|'skipped'|'now', t, e } }                       (lo escribe WhatsApp Web)
  // wnotes:    { "campaña|fila": { warned, opened, missed } }                                                                 (avisos ya mostrados)
  // wsettings: { tolerance, warnBefore, autoOpen, gapSecs }
  HZ.SETTINGS = { tolerance: 15, warnBefore: 10, autoOpen: true, gapSecs: 3 };
  HZ.get = async (k, def) => {
    const r = await chrome.storage.local.get(k);
    return r[k] === undefined ? structuredClone(def) : r[k];
  };
  HZ.settings = async () => ({ ...HZ.SETTINGS, ...(await HZ.get('wsettings', {})) });

  // Para no pisar cambios de dos lugares a la vez: cada clave se modifica de a una.
  const locks = {};
  HZ.update = (key, def, fn) => {
    const run = async () => {
      const cur = await HZ.get(key, def);
      const next = (await fn(cur)) ?? cur;
      await chrome.storage.local.set({ [key]: next });
      return next;
    };
    locks[key] = (locks[key] || Promise.resolve()).then(run, run);
    return locks[key];
  };

  // ---- archivos ----
  HZ.mediaId = (fileId) => 'wm_' + fileId;
  HZ.getMedia = async (id) => (id ? (await chrome.storage.local.get('media:' + id))['media:' + id] || null : null);
  HZ.saveMedia = async (m) => {
    const x = { ...m, id: m.id || HZ.uid() };
    await chrome.storage.local.set({ ['media:' + x.id]: x });
    return x;
  };
  HZ.cleanDataUrl = (dataUrl, mime) => {
    const s = String(dataUrl || '');
    const i = s.indexOf(';base64,');
    if (!s.startsWith('data:') || i < 0) return s;
    const base = String(mime || s.slice(5, i)).split(';')[0].trim().toLowerCase() || 'application/octet-stream';
    return 'data:' + base + ';base64,' + s.slice(i + 8);
  };
  HZ.dataUrlToBytes = (u) => {
    const bin = atob(u.slice(u.indexOf(',') + 1));
    const out = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
    return out;
  };
  HZ.bytesToDataUrl = (u8, mime) => {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return 'data:' + (mime || 'application/octet-stream') + ';base64,' + btoa(s);
  };

  // ---- textos ----
  HZ.TYPES = {
    text: { label: 'Texto', icon: '💬' },
    voice: { label: 'Nota de voz', icon: '🎤' },
    audio: { label: 'Audio (archivo)', icon: '🎵' },
    image: { label: 'Foto', icon: '🖼️' },
    video: { label: 'Video', icon: '🎬' },
    document: { label: 'Documento', icon: '📄' },
    poll: { label: 'Encuesta', icon: '📊' }
  };
  HZ.hm = (ms) => new Date(ms).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  HZ.fmtWhen = (ms) => {
    const d = new Date(ms);
    const today = new Date();
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const diff = Math.round((day - t0) / 86400000);
    const hm = HZ.hm(ms);
    if (diff === 0) return 'hoy ' + hm;
    if (diff === 1) return 'mañana ' + hm;
    if (diff === -1) return 'ayer ' + hm;
    return d.toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric', month: 'numeric' }) + ' ' + hm;
  };
  HZ.fmtAgo = (ms) => {
    const m = Math.round((Date.now() - ms) / 60000);
    if (m < 1) return 'recién';
    if (m < 60) return `hace ${m} min`;
    const h = Math.round(m / 60);
    return h < 24 ? `hace ${h} h` : `hace ${Math.round(h / 24)} d`;
  };
  HZ.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  // Planilla modelo con ejemplos (texto, video, audio, foto, encuesta). /copy crea una copia en el Drive de quien la abre.
  HZ.TEMPLATE_COPY = 'https://docs.google.com/spreadsheets/d/1OQdGu9ak-zGyAq4rABpRfpItlxEZsgcnEmhroSEdPfs/copy';
  HZ.sheetIdOf = (url) => {
    const m = /\/spreadsheets\/d\/([\w-]{20,})/.exec(url || '') || /\/d\/([\w-]{20,})/.exec(url || '') || /[?&]id=([\w-]{20,})/.exec(url || '');
    return m ? m[1] : null;
  };
  // ¿Esta fila le toca a este grupo? (no manda filas anteriores a conectar la
  // planilla o a sumar el grupo, ni las que tienen problemas)
  HZ.dueFor = (c, r, g) => r.at != null && !r.problems.length && r.at >= (c.connectedAt || 0) - 60000 && r.at >= (g.addedAt || 0) - 60000 &&
    (!c.onlyChecked || r.checked !== false) && (!r.to.length || r.to.some((t) => HZ.norm(t) === HZ.norm(g.name)));
  HZ.driveIdOf = (url) => {
    const s = String(url || '');
    if (!/google\.com|googleusercontent\.com/.test(s)) return null;
    const m = /\/d\/([\w-]{20,})/.exec(s) || /[?&]id=([\w-]{20,})/.exec(s);
    return m ? m[1] : null;
  };
})();
