// Automatización de los DMs de Instagram (instagram.com/direct).
// Instagram cambia sus clases todo el tiempo: usamos roles, aria-label, textos
// (en castellano y en inglés) y la posición en pantalla.
(function () {
  const IZ = globalThis.IZ;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitFor(fn, timeout = 8000, every = 150) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      try { const v = fn(); if (v) return v; } catch (_) {}
      await sleep(every);
    }
    return null;
  }
  const visible = (el) => !!el && el.isConnected && el.getClientRects().length > 0 && el.getBoundingClientRect().width > 0;
  const norm = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const ours = (el) => !!el.closest('#instazaa-root,#instazaa-bar,#instazaa-labels');

  const LABEL = {
    mic: /(clip de voz|voice clip|mensaje de voz|voice message|grabar|record|micr[oó]fono|microphone)/i,
    send: /^(enviar|send)$/i,
    photo: /(foto|photo|imagen|image|video|v[ií]deo|adjuntar|attach)/i,
    del: /(eliminar|delete|borrar|descartar|discard|cancelar|cancel)/i
  };

  const isThread = () => /^\/direct\/(t|e2ee\/t)\//.test(location.pathname);
  const threadId = () => (location.pathname.match(/\/direct\/(?:e2ee\/)?t\/([^/]+)/) || [])[1] || null;

  // ---------- caja de mensaje ----------
  // Caja "Envía un mensaje…": cualquier campo editable de la mitad de abajo y a la
  // derecha de la lista de chats. Si alguno dice "mensaje"/"message", ése gana.
  const EDIT_SEL = '[contenteditable]:not([contenteditable="false"]),textarea,[role="textbox"]';
  const MSG_RE = /(mensaje|message)/i;
  function composeBox() {
    let best = null;
    let score = -Infinity;
    for (const el of document.querySelectorAll(EDIT_SEL)) {
      if (el.tagName === 'INPUT' || !visible(el) || ours(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.left < window.innerWidth * 0.2 || r.width < 120 || r.top < window.innerHeight * 0.45) continue;
      const lab = [el.getAttribute('aria-label'), el.getAttribute('aria-placeholder'), el.getAttribute('placeholder'), el.getAttribute('data-placeholder')].join(' ');
      const sc = r.bottom + (MSG_RE.test(lab) ? 10000 : 0);
      if (sc > score) { score = sc; best = el; }
    }
    // si agarramos un contenedor con role="textbox", usar el editable de adentro
    if (best && !best.isContentEditable && best.tagName !== 'TEXTAREA') {
      const inner = best.querySelector('[contenteditable]:not([contenteditable="false"])');
      if (inner) best = inner;
    }
    return best;
  }
  // Plan B: ubicar la zona de la caja por sus íconos (micrófono, foto, sticker)
  function composeAreaByIcons() {
    const icon = [...document.querySelectorAll('svg[aria-label],[role="button"][aria-label]')].find((el) => {
      if (ours(el) || !visible(el)) return false;
      const r = el.getBoundingClientRect();
      return r.left > window.innerWidth * 0.2 && r.top > window.innerHeight * 0.55 && /(clip de voz|voice clip|mensaje de voz|voice message|micr[oó]fono|microphone|sticker|emoji)/i.test(el.getAttribute('aria-label') || '');
    });
    if (!icon) return null;
    let el = icon;
    while (el.parentElement && el.parentElement !== document.body) {
      const r = el.parentElement.getBoundingClientRect();
      if (r.height > 160 || r.width > window.innerWidth * 0.9) break;
      el = el.parentElement;
    }
    return el;
  }
  // Zona de la caja (con micrófono, foto, sticker): subimos mientras siga siendo "chica"
  function composeArea(box = composeBox()) {
    if (!box) return null;
    let el = box;
    while (el.parentElement && el.parentElement !== document.body) {
      const r = el.parentElement.getBoundingClientRect();
      if (r.height > 160) break;
      el = el.parentElement;
    }
    return el;
  }
  // Columna de la conversación (de la cabecera hasta la caja)
  function conversationColumn(box = composeBox()) {
    if (!box) return null;
    // tiene que empezar a la derecha de la lista de chats (si no, agarraríamos toda la página)
    const inbox = inboxColumn();
    const minLeft = inbox ? inbox.getBoundingClientRect().right - 4 : 60;
    let el = box;
    while (el.parentElement && el.parentElement !== document.body) {
      const r = el.parentElement.getBoundingClientRect();
      if (r.left < minLeft) break;
      el = el.parentElement;
      if (r.height > window.innerHeight * 0.75) return el;
    }
    return el && el !== box ? el : null;
  }

  // Botón por aria-label (del botón o de su ícono svg) o por texto
  function findButton(root, re, textToo = false) {
    if (!root) return null;
    const cands = root.querySelectorAll('[role="button"],button,svg[aria-label],[aria-label]');
    for (const el of cands) {
      if (ours(el) || !visible(el)) continue;
      const lab = el.getAttribute('aria-label') || (el.querySelector && el.querySelector('svg[aria-label]') && el.querySelector('svg[aria-label]').getAttribute('aria-label')) || '';
      const title = el.querySelector && el.querySelector('title') ? el.querySelector('title').textContent : '';
      if (re.test(lab) || re.test(title) || (textToo && re.test((el.textContent || '').trim()))) {
        return el.closest('[role="button"],button') || el;
      }
    }
    return null;
  }

  // Botones en la franja de abajo de la conversación (sirve mientras se graba,
  // cuando la caja de texto se reemplaza por la barra de grabación).
  function findBottom(col, re, textToo = false) {
    if (!col || !col.isConnected) return null;
    const cr = col.getBoundingClientRect();
    const strip = cr.bottom - 160;
    for (const el of col.querySelectorAll('[role="button"],button,svg[aria-label]')) {
      if (ours(el) || !visible(el) || el.getBoundingClientRect().top < strip) continue;
      const lab = el.getAttribute('aria-label') || (el.querySelector('svg[aria-label]') || { getAttribute: () => '' }).getAttribute('aria-label') || '';
      if (re.test(lab) || (textToo && re.test((el.textContent || '').trim()))) return el.closest('[role="button"],button') || el;
    }
    return null;
  }

  // Micrófono de la caja: por su etiqueta, o el primer ícono a la derecha del texto
  // que no sea foto / sticker / emoji / gif / me gusta / enviar.
  const MIC_ANY = /(clip de voz|voice clip|mensaje de voz|voice message|grabar|record|micr[oó]fono|microphone|audio)/i;
  const NOT_MIC = /(emoji|foto|photo|imagen|image|v[ií]deo|video|sticker|gif|me gusta|like|enviar|send|adjuntar|attach|llamada|call)/i;
  function findMic(area) {
    if (!area) return null;
    const byLabel = findButton(area, MIC_ANY);
    if (byLabel && !NOT_MIC.test(byLabel.getAttribute('aria-label') || '')) return byLabel;
    const box = composeBox();
    const minX = box ? box.getBoundingClientRect().right - 4 : 0;
    const seen = new Set();
    const els = [...area.querySelectorAll('[role="button"],button,svg')]
      .filter((el) => visible(el) && !ours(el))
      .map((el) => el.closest('[role="button"],button') || el)
      .filter((el) => { if (seen.has(el)) return false; seen.add(el); return true; })
      .filter((el) => el.getBoundingClientRect().left >= minX)
      .filter((el) => { const lab = (el.getAttribute('aria-label') || '') + ' ' + ((el.querySelector && el.querySelector('svg[aria-label]')) || { getAttribute: () => '' }).getAttribute('aria-label'); return !NOT_MIC.test(lab) && !/^(enviar|send)$/i.test((el.textContent || '').trim()); })
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    return els[0] || null;
  }
  function press(el, down) {
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, buttons: down ? 1 : 0 };
    el.dispatchEvent(new PointerEvent(down ? 'pointerdown' : 'pointerup', { ...o, pointerId: 1, isPrimary: true }));
    el.dispatchEvent(new MouseEvent(down ? 'mousedown' : 'mouseup', o));
  }

  function realClick(el) {
    if (!el) return;
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    el.dispatchEvent(new PointerEvent('pointerdown', { ...o, pointerId: 1, isPrimary: true }));
    el.dispatchEvent(new MouseEvent('mousedown', o));
    el.dispatchEvent(new PointerEvent('pointerup', { ...o, pointerId: 1, isPrimary: true }));
    el.dispatchEvent(new MouseEvent('mouseup', o));
    el.click();
  }
  function pressEnter(el) {
    const o = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    el.dispatchEvent(new KeyboardEvent('keydown', o));
    el.dispatchEvent(new KeyboardEvent('keypress', o));
    el.dispatchEvent(new KeyboardEvent('keyup', o));
  }
  function clearBox(box) {
    box.focus();
    if (box.tagName === 'TEXTAREA') { box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); return; }
    document.execCommand('selectAll', false, null);
    document.execCommand('delete', false, null);
  }
  async function typeInto(box, text) {
    clearBox(box);
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    await sleep(150);
    if (!norm(box.innerText || box.value)) {
      const lines = String(text).split('\n');
      lines.forEach((l, i) => {
        if (i) box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }));
        document.execCommand('insertText', false, l);
      });
    }
  }

  // ---------- chat abierto ----------
  function chatInfo() {
    const box = composeBox();
    if (!box) return null;
    const col = conversationColumn(box);
    const id = threadId();
    let name = '';
    let username = '';
    // 1) fila seleccionada de la lista (mismo hilo)
    const row = listRows().find((r) => r.href && id && r.href.includes(id));
    if (row) name = row.name;
    // 2) cabecera de la conversación: textos de arriba
    if (col) {
      const top = col.getBoundingClientRect().top;
      const texts = [];
      for (const el of col.querySelectorAll('span,h1,h2,div')) {
        if (el.children.length || ours(el)) continue;
        const t = (el.textContent || '').trim();
        if (!t || t.length > 60) continue;
        const r = el.getBoundingClientRect();
        if (r.top < top + 110 && r.height > 0) texts.push({ t, w: parseInt(getComputedStyle(el).fontWeight, 10) || 400, y: r.top });
      }
      texts.sort((a, b) => a.y - b.y);
      const strong = texts.find((x) => x.w >= 600);
      if (!name && strong) name = strong.t;
      const user = texts.find((x) => x !== strong && /^[a-z0-9._]{2,30}$/i.test(x.t) && x.t !== name);
      if (user) username = user.t;
      if (!name && texts[0]) name = texts[0].t;
    }
    return { id: id || name, name: name || 'Chat', username };
  }

  // ---------- lista de chats (bandeja) ----------
  function inboxColumn() {
    const search = [...document.querySelectorAll('input')].find((i) => visible(i) && /(buscar|search)/i.test(i.placeholder || i.getAttribute('aria-label') || ''));
    let el = search;
    while (el && el.parentElement && el.parentElement !== document.body) {
      el = el.parentElement;
      const r = el.getBoundingClientRect();
      if (r.height > window.innerHeight * 0.7) return el;
    }
    return null;
  }

  const TIME_RE = /(?:^|·|\s)(ahora|now|justo ahora|\d+\s?(?:min|m|h|d|sem|w|a|y))\s*$/i;
  function parseAgo(label) {
    const s = norm(label);
    if (!s) return null;
    if (/^(ahora|now|justo ahora)$/.test(s)) return Date.now();
    const m = s.match(/^(\d+)\s?(min|m|h|d|sem|w|a|y)$/);
    if (!m) return null;
    const n = +m[1];
    const mult = { min: 60e3, m: 60e3, h: 3600e3, d: 86400e3, sem: 7 * 86400e3, w: 7 * 86400e3, a: 365 * 86400e3, y: 365 * 86400e3 }[m[2]];
    return Date.now() - n * mult;
  }

  // ¿El último mensaje lo mandé yo? (según la vista previa)
  const MINE = /^(t[uú]|you)\s*:|^(has enviado|has a[nñ]adido|has reaccionado|has compartido|has respondido|you sent|you added|you reacted|you shared|you replied|enviaste|visto|seen)/i;
  const UNREAD_TXT = /(\d+\+?\s*(mensajes? nuevos?|new messages?)|nuevo mensaje|new message)/i;

  function listRows() {
    const col = inboxColumn();
    if (!col) return [];
    const colR = col.getBoundingClientRect();
    const cands = [...col.querySelectorAll('[role="listitem"],[role="button"],a[href],[role="link"]')].filter((el) => {
      if (ours(el) || !visible(el)) return false;
      const r = el.getBoundingClientRect();
      return r.height >= 48 && r.height <= 130 && r.width >= colR.width * 0.6 && el.querySelector('img');
    });
    // nos quedamos con las más internas (sin otra candidata adentro)
    const rows = cands.filter((el) => !cands.some((o) => o !== el && el.contains(o)));
    const out = [];
    for (const el of rows) {
      const texts = [];
      for (const t of el.querySelectorAll('span,div')) {
        if (t.closest('.iz-deco')) continue; // nuestros propios carteles
        if (t.children.length && [...t.children].some((c) => c.textContent.trim())) continue;
        const s = (t.textContent || '').replace(/\s+/g, ' ').trim();
        if (s && !texts.some((x) => x.s === s)) texts.push({ s, el: t });
      }
      if (!texts.length) continue;
      const name = texts[0].s;
      if (/^(tu nota|your note)$/i.test(name)) continue;
      const rest = texts.slice(1).map((x) => x.s).filter((s) => s !== '·');
      let preview = rest.join(' · ').replace(/\s*·\s*·\s*/g, ' · ');
      const tm = preview.match(TIME_RE);
      const ago = tm ? tm[1] : '';
      preview = tm ? preview.slice(0, tm.index).replace(/[\s·]+$/, '') : preview;
      const prevEl = texts[1] && texts[1].el;
      const bold = prevEl ? (parseInt(getComputedStyle(prevEl).fontWeight, 10) || 400) >= 600 : false;
      const unread = UNREAD_TXT.test(preview) || (bold && !MINE.test(preview));
      const a = el.matches('a[href]') ? el : el.querySelector('a[href*="/direct/"]') || el.closest('a[href*="/direct/"]');
      const href = a ? a.getAttribute('href') : '';
      out.push({ el, name, preview, ago, at: parseAgo(ago), mine: !unread && MINE.test(preview), unread, href, nameEl: texts[0].el });
    }
    return out;
  }

  // ---------- envío ----------
  function requireBox() {
    const box = composeBox();
    if (!box) throw new Error('Abrí un chat de Instagram primero.');
    return box;
  }
  async function clickSend(area) {
    const btn = await waitFor(() => findButton(area || composeArea(), LABEL.send, true), 2500);
    if (btn) realClick(btn);
    else pressEnter(composeBox());
  }

  async function sendText(text, opts = {}) {
    const box = requireBox();
    await typeInto(box, text);
    if (opts.send === false) return;
    await sleep(200);
    await clickSend(composeArea());
    await waitFor(() => !norm((composeBox() || {}).innerText || ''), 4000);
  }

  async function sendImage(file) {
    const box = requireBox();
    const col = conversationColumn(box) || document;
    // 1) el input de archivo de Instagram
    const input = [...col.querySelectorAll('input[type="file"]')].find((i) => !ours(i) && (!i.accept || /image|video|\*/.test(i.accept)));
    const dt = new DataTransfer();
    dt.items.add(file);
    if (input) {
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      box.focus();
      box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }
    await sleep(900);
    await clickSend(composeArea() || col);
    await sleep(800);
  }

  // Mensaje de voz: el audio guardado se "graba" con el micrófono de Instagram.
  let seq = 0;
  function waitPage(type, id, timeout, isCancelled) {
    return new Promise((resolve, reject) => {
      const iv = isCancelled && setInterval(() => {
        if (!isCancelled()) return;
        done();
        const e = new Error('Envío cancelado'); e.cancelled = true;
        reject(e);
      }, 150);
      const t = setTimeout(() => { done(); reject(new Error('timeout:' + type)); }, timeout);
      function done() { clearTimeout(t); clearInterval(iv); window.removeEventListener('message', on); }
      function on(e) {
        const d = e.data;
        if (e.source !== window || !d || d.__hz !== 'page' || d.id !== id) return;
        if (d.type === 'error') { done(); reject(new Error(d.error)); }
        else if (d.type === type) { done(); resolve(d); }
      }
      window.addEventListener('message', on);
    });
  }
  async function sendVoice(dataUrl, onProgress, isCancelled) {
    const box = requireBox();
    clearBox(box);
    await sleep(200);
    const col0 = conversationColumn(box);
    const id = 'v' + ++seq + '_' + Date.now();
    const ready = waitPage('ready', id, 15000);
    window.postMessage({ __hz: 'cs', type: 'prepare', id, dataUrl }, '*');
    const info = await ready;
    // sólo en la zona de la caja: así nunca tocamos "Llamada de audio" de la cabecera
    const area = composeArea() || composeAreaByIcons();
    const mic = area && (await waitFor(() => findMic(area), 3000));
    if (!mic) {
      window.postMessage({ __hz: 'cs', type: 'cancel', id }, '*');
      IZ.lastVoiceError = 'sin micrófono';
      throw new Error('No encontré el micrófono de Instagram en este chat. Mandame el diagnóstico (Ajustes).');
    }
    // 1) un clic; 2) si no arranca, mantenerlo apretado (como en el celular)
    let held = false;
    let ok = await (async () => { const st = waitPage('started', id, 3000); realClick(mic); try { await st; return true; } catch (_) { return false; } })();
    if (!ok) {
      const st = waitPage('started', id, 4000);
      press(mic, true);
      held = true;
      try { await st; ok = true; } catch (_) {}
    }
    if (!ok) {
      if (held) press(mic, false);
      window.postMessage({ __hz: 'cs', type: 'cancel', id }, '*');
      IZ.lastVoiceError = 'no arrancó la grabación';
      throw new Error('Instagram no empezó a grabar. Revisá que Instagram tenga permiso de micrófono (candado 🔒 junto a la dirección) y probá de nuevo.');
    }
    const dur = info.duration;
    const t0 = Date.now();
    const tick = setInterval(() => onProgress && onProgress((Date.now() - t0) / 1000, dur), 250);
    try {
      await waitPage('ended', id, (dur + 15) * 1000, isCancelled);
    } catch (e) {
      clearInterval(tick);
      if (e.cancelled) {
        window.postMessage({ __hz: 'cs', type: 'cancel', id }, '*');
        const a = composeArea();
        const del = (a && findButton(a, LABEL.del)) || findBottom(col0, LABEL.del);
        if (del) realClick(del);
      }
      throw e;
    }
    clearInterval(tick);
    await sleep(400);
    if (held) {
      // al soltar, Instagram puede mandarlo solo
      press(mic.isConnected ? mic : document.body, false);
      await sleep(900);
      if (!findBottom(col0, LABEL.send, true) && !(composeArea() && findButton(composeArea(), LABEL.send, true))) { IZ.lastVoiceError = ''; return; }
    }
    const send = await waitFor(() => { const a = composeArea(); return (a && findButton(a, LABEL.send, true)) || findBottom(col0, LABEL.send, true); }, 4000);
    if (!send) { IZ.lastVoiceError = 'sin botón enviar'; throw new Error('No encontré el botón para enviar el mensaje de voz. Mandame el diagnóstico (Ajustes).'); }
    IZ.lastVoiceError = '';
    realClick(send);
    await sleep(900);
  }

  IZ.ig = {
    sleep, waitFor, visible, norm, isThread, threadId,
    composeBox, composeArea, composeAreaByIcons, findMic, conversationColumn, inboxColumn, findButton, realClick,
    chatInfo, listRows, parseAgo, sendText, sendImage, sendVoice, LABEL
  };
})();
