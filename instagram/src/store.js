// Datos de Instazaa: todo en chrome.storage.local (en la compu del usuario).
// Los audios e imágenes van aparte en "media:<id>".
(function () {
  const IZ = (globalThis.IZ = globalThis.IZ || {});

  IZ.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  IZ.TYPES = {
    text: { label: 'Texto', color: '#0095f6', icon: 'text' },
    audio: { label: 'Audio', color: '#c13584', icon: 'mic' },
    image: { label: 'Imagen', color: '#f77737', icon: 'image' },
    sequence: { label: 'Secuencia', color: '#833ab4', icon: 'layers' }
  };

  IZ.DEFAULTS = {
    // { id, type, name, shortcut, favorite, uses, text, caption, mediaId, items:[{type:'reply',replyId}|{type:'wait',secs}], afterLabel }
    replies: [],
    labels: [
      { id: 'lead', name: 'Lead', color: '#0095f6' },
      { id: 'interesado', name: 'Interesado', color: '#f77737' },
      { id: 'cliente', name: 'Cliente', color: '#2ecc71' }
    ],
    // { [nombreDelChat]: { labels: [ids], notClient: bool, doneAt: ms } }
    contacts: {},
    settings: {
      myName: '',
      showBar: true,
      showWaiting: true, // cartel amarillo en los chats que esperan tu respuesta
      showFollow: true, // cartel de seguimiento (no te contestan)
      showLabels: true, // etiquetas al lado del nombre
      followMinutes: 60,
      directSend: true,
      tutorialSeen: false,
      lastBackup: 0 // fecha del último backup en carpeta
    }
  };
  const KEYS = Object.keys(IZ.DEFAULTS);

  IZ.getAll = async () => {
    const d = await chrome.storage.local.get(KEYS);
    const out = {};
    for (const k of KEYS) {
      out[k] = d[k] === undefined ? structuredClone(IZ.DEFAULTS[k]) : d[k];
      if (k === 'settings') out[k] = { ...IZ.DEFAULTS.settings, ...out[k] };
    }
    return out;
  };
  IZ.set = (o) => chrome.storage.local.set(o);
  IZ.onChange = (cb) =>
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area === 'local' && Object.keys(ch).some((k) => KEYS.includes(k))) cb(ch);
    });

  IZ.getMedia = async (id) => (id ? (await chrome.storage.local.get('media:' + id))['media:' + id] || null : null);
  IZ.saveMedia = async (m) => {
    const x = { ...m, id: m.id || IZ.uid() };
    await chrome.storage.local.set({ ['media:' + x.id]: x });
    return x;
  };
  IZ.deleteMedia = (id) => chrome.storage.local.remove('media:' + id);
  IZ.fileToDataUrl = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
  // Sin fetch(): Instagram bloquea leer "data:" en algunos casos (reglas de seguridad).
  IZ.dataUrlToBytes = (u) => {
    const i = u.indexOf(',');
    const bin = atob(u.slice(i + 1));
    const out = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
    return out;
  };
  const mimeOf = (u) => (u.slice(5, u.indexOf(',')).split(';')[0] || 'application/octet-stream');
  IZ.dataUrlToFile = async (u, name, mime) => new File([IZ.dataUrlToBytes(u)], name || 'archivo', { type: (mime || mimeOf(u)).split(';')[0] });
  // Para escuchar / ver en el editor (Instagram no deja reproducir "data:")
  const blobCache = new Map();
  IZ.blobUrl = (u) => {
    if (!u) return '';
    const k = u.length + ':' + u.slice(-40);
    if (!blobCache.has(k)) blobCache.set(k, URL.createObjectURL(new Blob([IZ.dataUrlToBytes(u)], { type: mimeOf(u) })));
    return blobCache.get(k);
  };

  // Variables: {primer_nombre} {nombre_completo} {saludo} {mi_nombre} {usuario} {fecha} {hora}
  IZ.VARS = [
    ['{primer_nombre}', 'Primer nombre'],
    ['{nombre_completo}', 'Nombre completo'],
    ['{saludo}', 'Saludo'],
    ['{mi_nombre}', 'Tu nombre'],
    ['{usuario}', '@usuario'],
    ['{fecha}', 'Fecha'],
    ['{hora}', 'Hora']
  ];
  IZ.fill = (t, ctx = {}) => {
    const full = String(ctx.name || '').replace(/[^\p{L}\p{N}\s.'-]/gu, '').trim();
    const h = new Date().getHours();
    const map = {
      primer_nombre: full.split(/\s+/)[0] || '',
      nombre: full.split(/\s+/)[0] || '',
      nombre_completo: full,
      saludo: h < 12 ? 'Buenos días' : h < 20 ? 'Buenas tardes' : 'Buenas noches',
      mi_nombre: ctx.myName || '',
      usuario: ctx.username ? '@' + ctx.username : '',
      fecha: new Date().toLocaleDateString('es-AR'),
      hora: new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
    };
    return String(t || '')
      .replace(/\{(\w+)\}/g, (m, k) => (k.toLowerCase() in map ? map[k.toLowerCase()] : m))
      .replace(/[ \t]+([,.!?])/g, '$1')
      .replace(/[ \t]{2,}/g, ' ');
  };

  // ---- Ordenar listas ----
  // Mueve el elemento `id` antes (o después, con after=true) de `targetId`.
  IZ.moveItem = (list, id, targetId, after, patch) => {
    const moved = list.find((x) => x.id === id);
    if (!moved || id === targetId) return list;
    const out = list.filter((x) => x.id !== id);
    const i = out.findIndex((x) => x.id === targetId);
    if (i < 0) return list;
    out.splice(after ? i + 1 : i, 0, patch ? { ...moved, ...patch } : moved);
    return out;
  };
  // Arrastrar con el mouse desde la manija [data-grip] de cada tarjeta [data-drag].
  // Usa eventos de puntero (no el arrastre nativo), así la página no lo interfiere.
  IZ.sortable = (scroller, { active = () => true, onDrop }) => {
    let d = null;
    let blockClick = 0;
    const clear = () => scroller.querySelectorAll('.drop-before,.drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
    const targetAt = (y) => {
      const cards = [...scroller.querySelectorAll('[data-drag]')].filter((c) => c !== d.card && c.offsetParent !== null);
      for (const c of cards) {
        const r = c.getBoundingClientRect();
        if (y < r.top + r.height / 2) return { el: c, after: false };
      }
      return cards.length ? { el: cards[cards.length - 1], after: true } : null;
    };
    let scrollTimer = null;
    const autoScroll = (y) => {
      clearInterval(scrollTimer);
      const r = scroller.getBoundingClientRect();
      const v = y < r.top + 36 ? -10 : y > r.bottom - 36 ? 10 : 0;
      if (v) scrollTimer = setInterval(() => { scroller.scrollTop += v; }, 16);
    };
    const end = (ok) => {
      if (!d) return;
      clearInterval(scrollTimer);
      const { id, target, moved, card } = d;
      d = null;
      card.classList.remove('dragging');
      clear();
      if (moved) blockClick = Date.now();
      if (ok && moved && target && target.el.dataset.drag !== id) onDrop(id, target.el.dataset.drag, target.after, target.el);
    };
    scroller.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !active()) return;
      const g = e.target.closest('[data-grip]');
      const card = g && g.closest('[data-drag]');
      if (!card) return;
      e.preventDefault();
      d = { id: card.dataset.drag, card, sy: e.clientY, moved: false, target: null };
      try { g.setPointerCapture(e.pointerId); } catch (_) {}
    });
    scroller.addEventListener('pointermove', (e) => {
      if (!d) return;
      if (!d.moved && Math.abs(e.clientY - d.sy) < 4) return;
      d.moved = true;
      d.card.classList.add('dragging');
      clear();
      d.target = targetAt(e.clientY);
      if (d.target) d.target.el.classList.add(d.target.after ? 'drop-after' : 'drop-before');
      autoScroll(e.clientY);
    });
    scroller.addEventListener('pointerup', () => end(true));
    scroller.addEventListener('pointercancel', () => end(false));
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && d) end(false); }, true);
    // Que soltar la tarjeta (o tocar la manija) no la envíe.
    scroller.addEventListener('click', (e) => {
      if (Date.now() - blockClick < 400 || e.target.closest('[data-grip]')) { e.stopPropagation(); e.preventDefault(); }
    }, true);
  };
  // Flechas ▲▼: mueve una posición entre las tarjetas visibles del mismo grupo.
  IZ.neighbor = (card, dir) => {
    const sibs = [...card.parentElement.children].filter((c) => c.dataset && c.dataset.drag);
    const i = sibs.indexOf(card);
    const n = sibs[i + dir];
    return n ? n.dataset.drag : null;
  };

  IZ.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  IZ.fmtDur = (ms) => {
    if (ms == null) return '—';
    const m = Math.round(ms / 60000);
    if (m < 1) return 'ahora';
    if (m < 60) return m + ' min';
    const h = Math.floor(m / 60);
    if (h < 24) return h + ' h';
    return Math.floor(h / 24) + ' d';
  };
})();
