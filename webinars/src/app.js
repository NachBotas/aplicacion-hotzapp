// Whazaa Webinars dentro de WhatsApp Web: panel, elección de grupos, envío a la
// hora exacta y aviso de los mensajes que no salieron.
(function () {
  if (window.top !== window || document.getElementById('wz-root')) return;
  const HZ = globalThis.HZ;
  const esc = HZ.esc;
  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M12.5 12.5l-2 3h2.5l-1 3" /></svg>';

  // ---------------- conexión con WhatsApp (WA-JS) ----------------
  const pending = new Map();
  let seq = 0;
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.__wz !== 'rpcres') return;
    const p = pending.get(e.data.id);
    if (!p) return;
    pending.delete(e.data.id);
    clearTimeout(p.t);
    e.data.ok ? p.res(e.data.result) : p.rej(new Error(e.data.error));
  });
  const call = (method, ...args) => new Promise((res, rej) => {
    const id = 'w' + ++seq;
    const t = setTimeout(() => { pending.delete(id); rej(new Error('WhatsApp no respondió a tiempo')); }, method === 'status' ? 4000 : 300000);
    pending.set(id, { res, rej, t });
    window.postMessage({ __wz: 'rpc', id, method, args }, '*');
  });
  let ready = false;
  async function poll() {
    const was = ready;
    try { const s = await call('status'); ready = !!(s.ready && s.auth !== false); } catch (_) { ready = false; }
    if (was !== ready) { render(); if (ready) loop(); }
  }
  setInterval(poll, 3000);
  poll();

  // ---------------- datos ----------------
  const D = { campaigns: [], wdata: {}, wfiles: {}, wstate: {}, wsettings: {} };
  const DEF = { campaigns: [], wdata: {}, wfiles: {}, wstate: {}, wsettings: {} };
  async function load() {
    const r = await chrome.storage.local.get(Object.keys(DEF));
    for (const k of Object.keys(DEF)) D[k] = r[k] ?? structuredClone(DEF[k]);
  }
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local' || !Object.keys(ch).some((k) => k in DEF)) return;
    for (const k of Object.keys(ch)) if (k in DEF) D[k] = ch[k].newValue ?? structuredClone(DEF[k]);
    render();
    if (ch.wstate || ch.wdata || ch.campaigns) loop();
  });
  const S = () => ({ ...HZ.SETTINGS, ...D.wsettings });
  const saveCampaigns = (fn) => HZ.update('campaigns', [], fn);
  const setState = (k, v) => HZ.update('wstate', {}, (cur) => {
    const n = { ...cur };
    if (v === null) delete n[k]; else n[k] = { ...v, t: Date.now() };
    return n;
  });
  const sync = (id) => chrome.runtime.sendMessage({ type: 'sync', id }).catch(() => ({ ok: false }));
  const notify = (title, message) => chrome.runtime.sendMessage({ type: 'notify', title, message }).catch(() => {});

  // ---------------- envío ----------------
  const voiceCache = new Map();
  async function mediaFor(r) {
    const id = HZ.mediaId(r.fileId);
    let m = await HZ.getMedia(id);
    for (let i = 0; !m && i < 12; i++) {
      if (i === 0) sync();
      await HZ.sleep(5000);
      m = await HZ.getMedia(id);
    }
    if (!m) {
      const f = D.wfiles[r.fileId];
      throw new Error(f && f.error ? f.error : 'El archivo todavía no se bajó de Drive');
    }
    return m;
  }
  async function voiceOf(r) {
    if (!voiceCache.has(r.fileId)) voiceCache.set(r.fileId, (async () => HZ.ensureVoiceMedia(await mediaFor(r)))().catch((e) => { voiceCache.delete(r.fileId); throw e; }));
    return voiceCache.get(r.fileId);
  }
  async function duration(m) {
    try {
      const ctx = new OfflineAudioContext(1, 1, 44100);
      const b = await ctx.decodeAudioData(HZ.dataUrlToBytes(m.dataUrl).buffer);
      return b.duration;
    } catch (_) { return 3; }
  }
  const mimeOf = (m) => String(m.mime || '').split(';')[0] || undefined;

  async function sendOne(r, g) {
    const id = g.id;
    switch (r.type) {
      case 'text': {
        const ms = Math.min(4000, 800 + r.text.length * 15);
        call('presence', id, 'composing', ms).catch(() => {});
        await HZ.sleep(ms);
        await call('sendText', id, r.text);
        break;
      }
      case 'voice': {
        const m = await voiceOf(r);
        const secs = Math.min(600, await duration(m));
        call('presence', id, 'recording', secs * 1000).catch(() => {});
        await HZ.sleep(secs * 1000);
        await call('sendFile', id, HZ.cleanDataUrl(m.dataUrl, 'audio/ogg'), { type: 'audio', isPtt: true, waveform: true, mimetype: 'audio/ogg; codecs=opus', filename: m.name });
        break;
      }
      case 'audio': {
        const m = await mediaFor(r);
        await call('sendFile', id, HZ.cleanDataUrl(m.dataUrl, m.mime), { type: 'audio', isPtt: false, mimetype: mimeOf(m), filename: m.name });
        break;
      }
      case 'image':
      case 'video':
      case 'document': {
        const m = await mediaFor(r);
        const o = { type: r.type, filename: m.name, mimetype: mimeOf(m) };
        if (r.text) o.caption = r.text;
        await call('sendFile', id, HZ.cleanDataUrl(m.dataUrl, m.mime), o);
        break;
      }
      case 'poll':
        await call('sendPoll', id, r.poll.name, r.poll.choices, { selectableCount: r.poll.selectable });
        break;
      default:
        throw new Error('Tipo de envío desconocido');
    }
  }

  // Lo que hay que hacer ahora, por grupo.
  function work() {
    const s = S();
    const now = Date.now();
    const out = { send: new Map(), missed: [], stale: [] };
    for (const c of D.campaigns) {
      if (c.active === false || !c.groups || !c.groups.length) continue;
      const rows = ((D.wdata[c.id] || {}).rows || []).slice().sort((a, b) => a.at - b.at || a.row - b.row);
      for (const r of rows) {
        for (const g of c.groups) {
          if (!HZ.dueFor(c, r, g)) continue;
          const k = `${c.id}|${r.key}|${g.id}`;
          const st = D.wstate[k];
          if (st && st.s === 'sending' && now - st.t > 15 * 60000) { out.stale.push(k); continue; }
          if (st && st.s !== 'now') continue;
          if (!st && r.at > now) continue;
          if (!st && now - r.at > s.tolerance * 60000 && !r.sendLate) { out.missed.push(k); continue; }
          if (!out.send.has(g.id)) out.send.set(g.id, []);
          out.send.get(g.id).push({ c, r, g, k });
        }
      }
    }
    return out;
  }

  let running = false;
  let again = false;
  async function loop() {
    if (!ready || !D.campaigns.length) return;
    if (running) { again = true; return; }
    running = true;
    try {
      const w = work();
      for (const k of w.stale) await setState(k, { s: 'failed', e: 'Se interrumpió (se cerró WhatsApp Web mientras se mandaba)' });
      for (const k of w.missed) await setState(k, { s: 'missed' });
      // cada grupo en paralelo; dentro de un grupo, en el orden de la planilla
      await Promise.all([...w.send.values()].map(async (items) => {
        let prevAt = null;
        for (const it of items) {
          const { r, g, k } = it;
          const cur = (await HZ.get('wstate', {}))[k];
          if (cur && cur.s !== 'now') continue; // otra pestaña ya lo tomó
          await setState(k, { s: 'sending' });
          try {
            const gap = r.pause || (prevAt === r.at ? S().gapSecs : 0);
            if (gap) await HZ.sleep(gap * 1000);
            showJob(`${HZ.TYPES[r.type].icon} ${r.label} → ${g.name}`);
            await sendOne(r, g);
            await setState(k, { s: 'sent' });
            toast(`✅ “${r.label}” enviado a ${g.name}`);
          } catch (e) {
            const msg = e.message || String(e);
            await setState(k, { s: 'failed', e: msg });
            notify('⚠️ No se pudo enviar', `“${r.label}” a ${g.name}: ${msg}`);
          } finally {
            showJob(null);
          }
          prevAt = r.at;
        }
      }));
    } finally {
      running = false;
      if (again) { again = false; setTimeout(loop, 500); }
    }
  }
  setInterval(loop, 10000);

  // ---------------- interfaz ----------------
  const host = document.createElement('div');
  host.id = 'wz-root';
  host.style.cssText = 'position:fixed;z-index:2147483000;inset:auto;top:0;left:0;width:0;height:0;';
  document.documentElement.appendChild(host);
  ['keydown', 'keyup', 'keypress', 'paste', 'input'].forEach((ev) => host.addEventListener(ev, (e) => e.stopPropagation()));
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${CSS()}</style>
    <button class="launch" title="Whazaa Webinars: programar mensajes" data-a="toggle">${ICON}<span>Webinars</span><span class="badge" hidden></span></button>
    <div class="job" hidden></div>
    <div class="toast" hidden></div>
    <div class="banner" hidden></div>
    <aside class="panel" hidden><header></header><main></main></aside>
    <div class="modal" hidden></div>`;
  const $ = (s) => root.querySelector(s);
  const panel = $('.panel');
  let view = 'home';
  let openId = null;
  let showPast = false;
  // Asistente: planilla abierta en Chrome + grupo abierto en WhatsApp → Programar.
  const wiz = { sheets: null, pick: null, group: null, manual: false, sig: '' };
  async function wizScan() {
    if (view !== 'connect' || panel.hidden) return;
    const [sheets, chat] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'openSheets' }).catch(() => []),
      ready ? call('activeChat').catch(() => null) : null
    ]);
    wiz.sheets = sheets || [];
    if (!wiz.sheets.some((x) => x.sheetId === wiz.pick)) wiz.pick = wiz.sheets[0] ? wiz.sheets[0].sheetId : null;
    if (!wiz.manual) wiz.group = chat && chat.group ? { id: chat.id, name: chat.name } : null;
    const sig = JSON.stringify([wiz.sheets, wiz.pick, wiz.group, ready]);
    if (sig !== wiz.sig) { wiz.sig = sig; render(); }
  }
  setInterval(wizScan, 2000);

  function toast(t) {
    const el = $('.toast');
    el.textContent = t;
    el.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => (el.hidden = true), 4000);
  }
  function showJob(t) {
    const el = $('.job');
    el.hidden = !t;
    if (t) el.textContent = '⏳ Enviando: ' + t;
  }

  const groupStatus = (c, r, g) => {
    if (!HZ.dueFor(c, r, g)) return null;
    const st = D.wstate[`${c.id}|${r.key}|${g.id}`];
    if (st) return st;
    return { s: r.at > Date.now() ? 'pending' : 'due' };
  };
  const ST = {
    pending: ['⏳', 'Programado', 'p'], due: ['⏳', 'Por salir', 'p'], now: ['⏳', 'Por salir', 'p'], sending: ['📤', 'Enviando', 'p'],
    sent: ['✓', 'Enviado', 'ok'], failed: ['✕', 'Falló', 'bad'], missed: ['⚠', 'No salió a tiempo', 'warn'], skipped: ['–', 'Descartado', 'mute']
  };
  function missedList() {
    const out = [];
    for (const c of D.campaigns) {
      if (c.active === false) continue;
      for (const r of (D.wdata[c.id] || {}).rows || []) {
        for (const g of c.groups || []) {
          const st = D.wstate[`${c.id}|${r.key}|${g.id}`];
          if (st && (st.s === 'missed' || st.s === 'failed')) out.push({ c, r, g, st, k: `${c.id}|${r.key}|${g.id}` });
        }
      }
    }
    return out.sort((a, b) => a.r.at - b.r.at);
  }

  function renderBanner() {
    const list = missedList();
    const b = $('.banner');
    const badge = $('.badge');
    badge.hidden = !list.length;
    badge.textContent = list.length;
    if (!list.length) { b.hidden = true; return; }
    b.hidden = false;
    const many = list.length > 1;
    b.innerHTML = `<div class="bh"><b>⚠️ ${many ? `${list.length} mensajes no salieron` : 'Un mensaje no salió'}</b>
        ${many ? '<span class="grow"></span><button class="btn sm go" data-a="sendall">Enviar todos ahora</button><button class="btn sm" data-a="skipall">Descartar todos</button>' : ''}</div>
      ${list.slice(0, 5).map((x) => `<div class="mi"><div class="grow"><div class="t">${HZ.TYPES[x.r.type].icon} ${esc(x.r.label)} · ${esc(x.g.name)}</div>
        <div class="m">${x.st.s === 'failed' ? 'Falló: ' + esc(x.st.e || '') : 'Era para ' + esc(HZ.fmtWhen(x.r.at)) + ' (WhatsApp Web no estaba abierto a esa hora)'}</div></div>
        <button class="btn sm go" data-now="${esc(x.k)}">Enviar ahora</button><button class="btn sm" data-skip="${esc(x.k)}">Descartar</button></div>`).join('')}
      ${list.length > 5 ? `<div class="m" style="margin-top:6px">y ${list.length - 5} más en el panel.</div>` : ''}`;
  }

  const head = (title, back) => `${back ? '<button class="ib" data-a="back" title="Volver">‹</button>' : `<span class="logo">${ICON}</span>`}<h2>${esc(title)}</h2><button class="ib" data-a="close" title="Cerrar">✕</button>`;

  function vHome() {
    const st = ready ? '<span class="pill ok">● Listo para enviar</span>' : '<span class="pill warn">● WhatsApp Web está cargando…</span>';
    const cards = D.campaigns.map((c) => {
      const d = D.wdata[c.id] || {};
      const rows = d.rows || [];
      const next = rows.filter((r) => r.at > Date.now() && (c.groups || []).some((g) => HZ.dueFor(c, r, g))).sort((a, b) => a.at - b.at)[0];
      const errs = rows.filter((r) => r.problems.length).length;
      return `<div class="card" data-open="${c.id}">
        <div class="row"><b class="grow">${esc(c.name || d.title || 'Planilla')}</b><label class="sw" data-stop><input type="checkbox" data-active="${c.id}" ${c.active !== false ? 'checked' : ''}><span></span></label></div>
        <div class="m">${(c.groups || []).length ? (c.groups || []).map((g) => '👥 ' + esc(g.name)).join(' · ') : '<span class="warnt">Elegí a qué grupos va</span>'}</div>
        <div class="m">${d.error ? `<span class="badt">⚠️ ${esc(d.error)}</span>` : next ? `Próximo: <b>${esc(next.label)}</b> · ${esc(HZ.fmtWhen(next.at))}` : rows.length ? 'No hay envíos pendientes' : 'Leyendo la planilla…'}${errs ? ` · <span class="badt">${errs} con problemas</span>` : ''}</div>
      </div>`;
    }).join('');
    return `<div class="top">${st}</div>
      ${cards}
      <button class="btn go wide" data-a="connect">+ Programar otra planilla</button>
      <a class="btn wide" href="${HZ.TEMPLATE_COPY}" target="_blank" rel="noopener" style="margin-top:8px">📋 Crear planilla desde la plantilla</a>
      <button class="lnk" data-a="settings" style="margin-top:14px">Ajustes</button>
      <p class="hint">Para que salgan, esta compu tiene que estar prendida con Chrome abierto. Si WhatsApp Web está cerrado, se abre solo unos minutos antes.</p>`;
  }

  function vConnect() {
    const sh = wiz.sheets;
    const sheetBox = sh == null ? '<p class="m">Buscando…</p>'
      : sh.length ? sh.map((x) => `<button class="opt ${x.sheetId === wiz.pick ? 'on' : ''}" data-ws="${esc(x.sheetId)}">📄 <span class="grow">${esc(x.title)}</span>${x.sheetId === wiz.pick ? '<b class="ck">✓</b>' : ''}</button>`).join('')
        + (sh.length > 1 ? '<p class="hint">Tenés varias abiertas: tocá la que querés.</p>' : '')
      : `<div class="todo">Abrí tu planilla de Google en <b>otra pestaña</b> de Chrome. Aparece acá sola.</div>
         <a class="btn wide" href="${HZ.TEMPLATE_COPY}" target="_blank" rel="noopener">📋 ¿No tenés planilla? Crear una desde la plantilla</a>`;
    const g = wiz.group;
    const groupBox = g
      ? `<div class="opt on">👥 <span class="grow">${esc(g.name)}</span><b class="ck">✓</b></div>
         <button class="lnk" data-a="pickgroup">Elegir otro grupo</button>`
      : `<div class="todo">${ready ? 'Tocá el grupo en tu lista de chats de WhatsApp (a la izquierda). Aparece acá solo.' : 'Esperando que cargue WhatsApp Web…'}</div>
         ${ready ? '<button class="lnk" data-a="pickgroup">o buscalo acá</button>' : ''}`;
    const ok = (wiz.pick || (root.querySelector('[data-f="url"]') || {}).value) && g;
    return `<div class="step"><div class="sn ${wiz.pick ? 'done' : ''}">1</div><div class="grow"><div class="st">La planilla</div>${sheetBox}
        ${sh && sh.length ? `<a class="lnk" href="${HZ.TEMPLATE_COPY}" target="_blank" rel="noopener">📋 Crear una planilla nueva desde la plantilla</a>` : ''}
        <details class="paste"><summary>o pegá el link</summary><input data-f="url" placeholder="https://docs.google.com/spreadsheets/d/…"></details></div></div>
      <div class="step"><div class="sn ${g ? 'done' : ''}">2</div><div class="grow"><div class="st">El grupo</div>${groupBox}</div></div>
      <button class="btn go wide big" data-a="doconnect" ${ok ? '' : 'disabled'}>Programar mensajes</button>
      <p class="hint">Cada mensaje sale solo en el día y la hora de la planilla. La compu tiene que estar prendida con Chrome abierto.</p>`;
  }

  function rowHtml(c, r) {
    const f = r.fileId ? D.wfiles[r.fileId] : null;
    const file = r.fileId ? (f ? (f.ok ? `<span class="okt">✓ ${esc(f.name)}</span>` : `<span class="badt">⚠️ ${esc(f.error)}</span>`) : '<span class="m">⬇️ bajando archivo…</span>') : '';
    const preview = r.type === 'poll' && r.poll ? `${esc(r.poll.name)} <span class="m">(${r.poll.choices.map(esc).join(' / ')})</span>` : esc(r.text).replace(/\n/g, '<br>');
    const gs = (c.groups || []).map((g) => {
      const st = groupStatus(c, r, g);
      if (!st) return '';
      const [ic, label, cls] = ST[st.s] || ST.pending;
      const k = `${c.id}|${r.key}|${g.id}`;
      const act = st.s === 'missed' || st.s === 'failed' ? ` <button class="lnk" data-now="${esc(k)}">enviar ahora</button> <button class="lnk" data-skip="${esc(k)}">descartar</button>` : '';
      return `<div class="gs ${cls}" title="${esc(st.e || '')}">${ic} ${esc(g.name)}: ${label}${st.s === 'failed' && st.e ? ' – ' + esc(st.e) : ''}${act}</div>`;
    }).join('');
    const old = r.at != null && r.at < (c.connectedAt || 0) - 60000;
    return `<div class="rw ${old ? 'old' : ''}">
      <div class="tm">${r.at != null ? esc(HZ.hm(r.at)) : '—'}</div>
      <div class="grow">
        <div class="t">${esc(r.label)} <span class="tp">${HZ.TYPES[r.type].icon} ${HZ.TYPES[r.type].label}</span>${r.sendLate ? ' <span class="tp">sale aunque se atrase</span>' : ''}</div>
        ${preview ? `<div class="pv">${preview}</div>` : ''}
        ${file ? `<div class="fl">${file}</div>` : ''}
        ${r.problems.map((p) => `<div class="badt">⚠️ ${esc(p)} (fila ${r.row})</div>`).join('')}
        ${old ? '<div class="m">Ya había pasado cuando conectaste la planilla</div>' : gs}
      </div></div>`;
  }

  function vCampaign() {
    const c = D.campaigns.find((x) => x.id === openId);
    if (!c) { view = 'home'; return vHome(); }
    const d = D.wdata[c.id] || {};
    const rows = (d.rows || []).slice().sort((a, b) => (a.at ?? 9e15) - (b.at ?? 9e15) || a.row - b.row);
    const cutoff = new Date(new Date().setHours(0, 0, 0, 0)).getTime();
    const past = rows.filter((r) => r.at != null && r.at < cutoff);
    const shown = showPast ? rows : rows.filter((r) => r.at == null || r.at >= cutoff);
    const days = [];
    for (const r of shown) {
      let k = r.at == null ? 'Sin fecha' : new Date(r.at).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
      k = k.charAt(0).toUpperCase() + k.slice(1);
      const last = days[days.length - 1];
      if (!last || last.k !== k) days.push({ k, rows: [r] }); else last.rows.push(r);
    }
    const unknownTo = [...new Set(rows.flatMap((r) => r.to))].filter((t) => !(c.groups || []).some((g) => HZ.norm(g.name) === HZ.norm(t)));
    const due = rows.filter((r) => r.at > Date.now() && (c.groups || []).some((g) => HZ.dueFor(c, r, g)));
    const errs = rows.filter((r) => r.problems.length).length;
    const summary = d.error ? `<div class="sum bad">⚠️ ${esc(d.error)}</div>`
      : !d.lastSync ? '<div class="sum">⏳ Leyendo la planilla…</div>'
      : !(c.groups || []).length ? '<div class="sum warn">Falta elegir el grupo.</div>'
      : `<div class="sum ${errs ? 'warn' : 'ok'}"><b>${due.length ? `✅ ${due.length} ${due.length === 1 ? 'mensaje programado' : 'mensajes programados'}` : 'No quedan mensajes por mandar'}</b>
          ${due.length ? `<div>Próximo: ${esc(due.sort((a, b) => a.at - b.at)[0].label)} · ${esc(HZ.fmtWhen(due[0].at))}</div>` : ''}
          ${errs ? `<div class="badt">⚠️ ${errs} ${errs === 1 ? 'fila tiene' : 'filas tienen'} un problema: mirá abajo.</div>` : ''}</div>`;
    return `${summary}<div class="sec">Se manda a</div>
      <div class="chips">${(c.groups || []).map((g) => `<span class="chip">👥 ${esc(g.name)}<button data-rmg="${esc(g.id)}" title="Quitar">✕</button></span>`).join('')}
        <button class="chip add" data-a="addgroup">+ Agregar grupo</button></div>
      ${(c.groups || []).length ? '<p class="hint">Si sumás un grupo ahora, le llegan los mensajes de acá en adelante.</p>' : '<p class="warnt">Elegí al menos un grupo para que se empiece a mandar.</p>'}
      ${unknownTo.length ? `<p class="warnt">La columna “Para” nombra ${unknownTo.map((t) => '“' + esc(t) + '”').join(', ')}, que no está entre los grupos elegidos: esas filas no salen hasta que lo agregues.</p>` : ''}
      <div class="sec">Mensajes (${rows.length})</div>
      ${past.length ? `<button class="lnk" data-a="togglepast">${showPast ? 'Ocultar' : 'Ver'} días anteriores (${past.length})</button>` : ''}
      ${days.map((dd) => `<div class="day">${esc(dd.k)}</div>${dd.rows.map((r) => rowHtml(c, r)).join('')}`).join('') || '<div class="empty">No hay mensajes desde hoy.</div>'}
      <div class="sec">Planilla</div>
      <div class="m">${esc(d.title || c.name || '')}${d.sheetName ? ' · hoja “' + esc(d.sheetName) + '”' : ''} · ${d.lastSync ? 'leída ' + HZ.fmtAgo(d.lastSync) : 'leyendo…'}</div>
      ${d.error ? `<p class="badt">⚠️ ${esc(d.error)}</p>` : ''}
      <div class="row" style="margin:8px 0 4px;flex-wrap:wrap">
        <button class="btn sm" data-a="syncnow">↻ Leer ahora</button>
        <a class="btn sm" href="${esc(c.url)}" target="_blank" rel="noopener">Abrir planilla</a>
        ${(d.sheets || []).length > 1 ? `<select data-sheet="${c.id}">${d.sheets.map((n) => `<option ${n === d.sheetName ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>` : ''}
      </div>
      ${d.hasChecked ? `<label class="chk"><input type="checkbox" data-onlychecked="${c.id}" ${c.onlyChecked ? 'checked' : ''}> Mandar solo las filas marcadas en “¿Subido?”</label>` : ''}
      <button class="btn danger wide" data-a="disconnect" style="margin-top:16px">Desconectar esta planilla</button>`;
  }

  function vSettings() {
    const s = S();
    return `<div class="field"><label>Si un mensaje se atrasa más de… (min)</label><input type="number" min="1" max="1440" data-set="tolerance" value="${s.tolerance}">
        <p class="hint">Pasado ese tiempo no se manda solo: te pregunta. Las filas con “Si se atrasa: Enviar igual” salen igual.</p></div>
      <div class="field"><label>Avisarme antes de cada envío (min)</label><input type="number" min="1" max="120" data-set="warnBefore" value="${s.warnBefore}"></div>
      <div class="field"><label>Pausa entre mensajes del mismo horario (seg)</label><input type="number" min="0" max="120" data-set="gapSecs" value="${s.gapSecs}"></div>
      <label class="chk"><input type="checkbox" data-set="autoOpen" ${s.autoOpen ? 'checked' : ''}> Abrir WhatsApp Web solo si está cerrado cuando falta poco</label>`;
  }

  function render() {
    renderBanner();
    if (panel.hidden) return;
    const a = root.activeElement;
    if (a && a.matches && a.matches('input:not([type=checkbox]),select,textarea')) return; // no interrumpir mientras escribís
    const titles = { home: 'Whazaa Webinars', connect: 'Programar mensajes', settings: 'Ajustes' };
    const c = D.campaigns.find((x) => x.id === openId);
    $('.panel header').innerHTML = head(view === 'campaign' ? (c && (c.name || (D.wdata[c.id] || {}).title)) || 'Planilla' : titles[view], view !== 'home' && !(view === 'connect' && !D.campaigns.length));
    const main = $('.panel main');
    const y = main.scrollTop;
    main.innerHTML = view === 'connect' ? vConnect() : view === 'settings' ? vSettings() : view === 'campaign' ? vCampaign() : vHome();
    main.scrollTop = y;
  }
  const dark = () => document.body && document.body.classList.contains('dark');
  function openPanel(v) {
    panel.hidden = false;
    host.classList.toggle('dark', dark());
    root.host.dataset.dark = dark() ? 1 : '';
    if (v) view = v;
    else if (!D.campaigns.length) view = 'connect';
    render();
    if (view === 'connect') wizScan();
  }
  function startWizard() {
    view = 'connect';
    wiz.manual = false;
    wiz.sig = '';
    render();
    wizScan();
  }

  async function groupPicker(c, onPick) {
    const m = $('.modal');
    m.hidden = false;
    m.innerHTML = '<div class="box"><h3>Agregar grupo</h3><p class="m">Buscando tus grupos…</p></div>';
    let groups = [];
    try { groups = await call('groups'); } catch (e) { m.innerHTML = `<div class="box"><h3>Agregar grupo</h3><p class="badt">${esc(e.message)}</p><button class="btn" data-a="closemodal">Cerrar</button></div>`; return; }
    const have = new Set(((c && c.groups) || []).map((g) => g.id));
    let q = '';
    const draw = () => {
      const list = groups.filter((g) => !have.has(g.id) && (!q || HZ.norm(g.name).includes(HZ.norm(q)))).slice(0, 60);
      m.querySelector('.list').innerHTML = list.map((g) => `<button class="gi" data-pick="${esc(g.id)}">👥 ${esc(g.name)}</button>`).join('') || '<p class="m">No hay grupos con ese nombre.</p>';
    };
    m.innerHTML = `<div class="box"><h3>Agregar grupo</h3><input data-gq placeholder="Buscar grupo"><div class="list"></div><button class="btn" data-a="closemodal">Cancelar</button></div>`;
    m.querySelector('[data-gq]').oninput = (e) => { q = e.target.value; draw(); };
    m.querySelector('[data-gq]').focus();
    draw();
    m.onclick = async (e) => {
      const b = e.target.closest('[data-pick]');
      if (!b) return;
      const g = groups.find((x) => x.id === b.dataset.pick);
      m.hidden = true;
      if (onPick) return onPick(g);
      await saveCampaigns((list) => list.map((x) => (x.id === c.id ? { ...x, groups: [...(x.groups || []), { id: g.id, name: g.name, addedAt: Date.now() }] } : x)));
      toast(`👥 ${g.name} agregado: le llegan los mensajes de acá en adelante`);
    };
  }

  root.addEventListener('click', async (e) => {
    if (e.target.closest('[data-stop]')) return;
    const t = e.target.closest('[data-a],[data-open],[data-now],[data-skip],[data-rmg],[data-ws]');
    if (!t) return;
    const a = t.dataset.a;
    if (t.dataset.now) { await setState(t.dataset.now, { s: 'now' }); toast('📤 Enviando…'); return loop(); }
    if (t.dataset.skip) return setState(t.dataset.skip, { s: 'skipped' });
    if (t.dataset.ws) { wiz.pick = t.dataset.ws; return render(); }
    if (t.dataset.open) { openId = t.dataset.open; showPast = false; view = 'campaign'; return render(); }
    if (t.dataset.rmg) {
      const c = D.campaigns.find((x) => x.id === openId);
      const g = c.groups.find((x) => x.id === t.dataset.rmg);
      if (!confirm(`¿Dejar de mandar esta planilla a “${g.name}”?`)) return;
      return saveCampaigns((list) => list.map((x) => (x.id === openId ? { ...x, groups: x.groups.filter((y) => y.id !== g.id) } : x)));
    }
    const missed = missedList();
    switch (a) {
      case 'toggle': return panel.hidden ? openPanel() : (panel.hidden = true);
      case 'close': panel.hidden = true; return;
      case 'back': view = 'home'; return render();
      case 'connect': return startWizard();
      case 'pickgroup': return groupPicker(null, (g) => { wiz.group = { id: g.id, name: g.name }; wiz.manual = true; render(); });
      case 'settings': view = 'settings'; return render();
      case 'closemodal': $('.modal').hidden = true; return;
      case 'togglepast': showPast = !showPast; return render();
      case 'addgroup': return groupPicker(D.campaigns.find((x) => x.id === openId));
      case 'sendall': for (const x of missed) await setState(x.k, { s: 'now' }); toast('📤 Enviando…'); return loop();
      case 'skipall': for (const x of missed) await setState(x.k, { s: 'skipped' }); return;
      case 'syncnow': { toast('↻ Leyendo la planilla…'); const r = await sync(openId); return toast(r && r.ok ? '✅ Planilla actualizada' : '⚠️ No se pudo leer'); }
      case 'doconnect': {
        const typed = ((root.querySelector('[data-f="url"]') || {}).value || '').trim();
        const picked = (wiz.sheets || []).find((x) => x.sheetId === wiz.pick);
        const url = typed || (picked && picked.url) || '';
        const sheetId = HZ.sheetIdOf(url);
        if (!sheetId) return toast('⚠️ Ese link no es de una planilla de Google');
        if (!wiz.group) return toast('⚠️ Elegí el grupo');
        const dup = D.campaigns.find((x) => x.sheetId === sheetId);
        const now = Date.now();
        const g = { id: wiz.group.id, name: wiz.group.name, addedAt: now };
        if (dup) {
          // La misma planilla ya estaba: le sumo el grupo en vez de duplicarla.
          if (!(dup.groups || []).some((x) => x.id === g.id)) await saveCampaigns((list) => list.map((x) => (x.id === dup.id ? { ...x, groups: [...(x.groups || []), g], active: true } : x)));
          openId = dup.id;
        } else {
          const c = { id: HZ.uid(), name: typed ? '' : (picked ? picked.title : ''), url, sheetId, groups: [g], active: true, onlyChecked: false, connectedAt: now, createdAt: now };
          await saveCampaigns((list) => [...list, c]);
          openId = c.id;
        }
        showPast = false;
        view = 'campaign';
        render();
        toast('↻ Leyendo la planilla…');
        const r = await sync(openId);
        return toast(r && r.ok ? `✅ Listo: se manda a ${g.name}` : '⚠️ No pude leer la planilla');
      }
      case 'disconnect': {
        if (!confirm('¿Desconectar esta planilla? No se manda nada más de ella.')) return;
        await saveCampaigns((list) => list.filter((x) => x.id !== openId));
        view = 'home';
        return render();
      }
    }
  });
  root.addEventListener('input', (e) => {
    if (e.target.dataset.f !== 'url') return;
    const b = root.querySelector('[data-a="doconnect"]');
    if (b) b.disabled = !((wiz.pick || HZ.sheetIdOf(e.target.value.trim())) && wiz.group);
  });
  root.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.dataset.active) return saveCampaigns((l) => l.map((x) => (x.id === t.dataset.active ? { ...x, active: t.checked } : x)));
    if (t.dataset.onlychecked) return saveCampaigns((l) => l.map((x) => (x.id === t.dataset.onlychecked ? { ...x, onlyChecked: t.checked } : x)));
    if (t.dataset.sheet) { await saveCampaigns((l) => l.map((x) => (x.id === t.dataset.sheet ? { ...x, sheetName: t.value } : x))); return sync(t.dataset.sheet); }
    if (t.dataset.set) {
      const v = t.type === 'checkbox' ? t.checked : Math.max(+t.min || 0, Math.min(+t.max || 9999, Math.round(+t.value) || 0));
      return HZ.update('wsettings', {}, (cur) => ({ ...cur, [t.dataset.set]: v }));
    }
  });
  chrome.runtime.onMessage.addListener((m) => { if (m && m.type === 'toggle') panel.hidden ? openPanel() : (panel.hidden = true); });

  load().then(() => {
    render(); loop(); sync();
    // Primera vez: abrir el asistente solo, así no hay que buscar nada.
    if (!D.campaigns.length && !S().welcomed) {
      HZ.update('wsettings', {}, (cur) => ({ ...cur, welcomed: true }));
      const t = setInterval(() => { if (ready) { clearInterval(t); if (panel.hidden && !D.campaigns.length) openPanel(); } }, 1000);
    }
  });

  // ---------------- estilos ----------------
  function CSS() {
    return `
:host { --bg:#fff; --bg2:#f0f2f5; --ink:#111b21; --mute:#667781; --line:#e9edef; --g:#00a884; --gd:#008069; --red:#d93025; --amb:#b45309; --ambl:#fff4e0; font:14px/1.45 "Segoe UI",Helvetica,Arial,sans-serif; color:var(--ink); }
:host([data-dark="1"]) { --bg:#111b21; --bg2:#202c33; --ink:#e9edef; --mute:#8696a0; --line:#2a3942; --ambl:#3a2a10; --amb:#fbbf24; }
* { box-sizing:border-box; }
button, input, select { font:inherit; color:inherit; }
.launch { position:fixed; left:18px; bottom:18px; height:44px; padding:0 16px 0 12px; border-radius:22px; border:0; background:#075e54; color:#fff; cursor:pointer; box-shadow:0 4px 14px rgba(0,0,0,.25); display:flex; align-items:center; gap:8px; font-weight:700; font-size:15px; }
.launch:hover { background:#064e46; }
.launch svg { width:22px; height:22px; }
.badge { position:absolute; top:-4px; right:-4px; background:var(--red); color:#fff; border-radius:10px; min-width:20px; height:20px; font-size:12px; font-weight:700; display:grid; place-items:center; padding:0 5px; }
.panel { position:fixed; top:0; right:0; bottom:0; width:min(420px,100vw); background:var(--bg); color:var(--ink); box-shadow:-6px 0 24px rgba(0,0,0,.18); display:flex; flex-direction:column; }
.panel header { display:flex; align-items:center; gap:10px; padding:14px 14px 12px; border-bottom:1px solid var(--line); background:var(--bg2); }
.panel header h2 { flex:1; margin:0; font-size:17px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.logo { width:30px; height:30px; border-radius:8px; background:#075e54; color:#fff; display:grid; place-items:center; } .logo svg { width:20px; height:20px; }
.panel main { flex:1; overflow-y:auto; padding:14px 16px 24px; }
.ib { border:0; background:none; cursor:pointer; font-size:20px; width:32px; height:32px; border-radius:50%; color:var(--mute); }
.ib:hover { background:var(--line); }
.btn { border:1px solid var(--line); background:var(--bg); border-radius:20px; padding:8px 16px; cursor:pointer; font-weight:600; text-decoration:none; display:inline-flex; align-items:center; justify-content:center; gap:6px; }
.btn:hover { background:var(--bg2); }
a.btn { color:var(--gd); }
.btn.go { background:var(--g); border-color:var(--g); color:#fff; }
.btn.go:hover { background:var(--gd); }
.btn.danger { color:var(--red); }
.btn.sm { padding:4px 12px; font-size:13px; }
.btn.wide { width:100%; }
.lnk { border:0; background:none; color:var(--gd); cursor:pointer; padding:0; font-weight:600; font-size:13px; text-decoration:none; display:inline-block; }
.row { display:flex; gap:8px; align-items:center; }
.grow { flex:1; min-width:0; }
.m { color:var(--mute); font-size:13px; }
.hint { color:var(--mute); font-size:12.5px; margin:8px 0; }
.okt { color:var(--gd); font-size:13px; } .badt { color:var(--red); font-size:13px; } .warnt { color:var(--amb); font-size:13px; }
.top { margin-bottom:12px; }
.pill { font-size:12.5px; font-weight:600; border-radius:12px; padding:3px 10px; background:var(--bg2); }
.pill.ok { color:var(--gd); } .pill.warn { color:var(--amb); }
.card { border:1px solid var(--line); border-radius:12px; padding:12px; margin-bottom:10px; cursor:pointer; display:grid; gap:4px; }
.card:hover { background:var(--bg2); }
.empty { color:var(--mute); text-align:center; padding:24px 8px; }
.sec { font-size:12.5px; font-weight:700; color:var(--gd); text-transform:none; margin:16px 0 6px; }
.chips { display:flex; flex-wrap:wrap; gap:6px; }
.chip { display:inline-flex; align-items:center; gap:6px; border-radius:16px; padding:5px 6px 5px 12px; background:var(--bg2); border:1px solid var(--line); font-weight:600; font-size:13px; }
.chip button { border:0; background:none; cursor:pointer; color:var(--mute); }
.chip.add { cursor:pointer; padding:5px 12px; color:var(--gd); border-style:dashed; background:none; }
.field { margin-bottom:12px; } .field label { display:block; font-weight:600; font-size:13px; margin-bottom:4px; }
input:not([type=checkbox]), select { width:100%; border:1px solid var(--line); border-radius:8px; padding:8px 10px; background:var(--bg); }
.panel main select { width:auto; }
.chk { display:flex; gap:8px; align-items:center; font-size:13.5px; margin:8px 0; cursor:pointer; }
.sw { position:relative; width:36px; height:20px; flex:none; } .sw input { opacity:0; width:0; height:0; }
.sw span { position:absolute; inset:0; background:var(--line); border-radius:10px; transition:.15s; }
.sw span::after { content:""; position:absolute; left:2px; top:2px; width:16px; height:16px; border-radius:50%; background:#fff; transition:.15s; }
.sw input:checked + span { background:var(--g); } .sw input:checked + span::after { left:18px; }
.day { font-weight:700; margin:14px 0 4px; font-size:13px; color:var(--mute); }
.rw { display:flex; gap:10px; padding:10px 0; border-bottom:1px solid var(--line); }
.rw.old { opacity:.55; }
.tm { font-weight:700; font-variant-numeric:tabular-nums; width:44px; flex:none; }
.rw .t { font-weight:600; }
.tp { font-size:12px; font-weight:500; color:var(--mute); background:var(--bg2); border-radius:8px; padding:1px 7px; margin-left:4px; white-space:nowrap; }
.pv { color:var(--mute); font-size:13px; margin-top:2px; max-height:4.4em; overflow:hidden; }
.fl { margin-top:3px; }
.gs { font-size:12.5px; margin-top:3px; }
.gs.ok { color:var(--gd); } .gs.bad { color:var(--red); } .gs.warn { color:var(--amb); } .gs.p, .gs.mute { color:var(--mute); }
.banner { position:fixed; top:12px; left:50%; transform:translateX(-50%); width:min(560px,94vw); background:var(--ambl); border:2px solid var(--amb); border-radius:14px; padding:12px 14px; box-shadow:0 8px 28px rgba(0,0,0,.2); color:var(--ink); }
.banner .bh { display:flex; gap:8px; align-items:center; flex-wrap:wrap; color:var(--amb); }
.mi { display:flex; gap:8px; align-items:center; background:var(--bg); border-radius:10px; padding:8px 10px; margin-top:8px; flex-wrap:wrap; }
.mi .t { font-weight:600; }
.toast, .job { position:fixed; left:18px; bottom:74px; background:#111b21; color:#fff; padding:10px 14px; border-radius:10px; font-size:13.5px; box-shadow:0 4px 14px rgba(0,0,0,.25); max-width:min(480px,80vw); }
.job { bottom:122px; background:#075e54; }
.step { display:flex; gap:12px; margin-bottom:18px; }
.sn { width:28px; height:28px; border-radius:50%; background:var(--bg2); color:var(--mute); font-weight:700; display:grid; place-items:center; flex:none; }
.sn.done { background:var(--g); color:#fff; }
.st { font-weight:700; font-size:15px; margin:3px 0 8px; }
.opt { width:100%; display:flex; align-items:center; gap:8px; text-align:left; border:1px solid var(--line); background:var(--bg); border-radius:10px; padding:10px 12px; margin-bottom:6px; cursor:pointer; font-weight:600; }
.opt.on { border:2px solid var(--g); background:rgba(0,168,132,.08); }
.ck { color:var(--g); }
.todo { background:var(--ambl); color:var(--ink); border-radius:10px; padding:10px 12px; font-size:13.5px; margin-bottom:6px; }
.paste { margin-top:6px; font-size:13px; color:var(--mute); } .paste summary { cursor:pointer; } .paste input { margin-top:6px; }
.btn.big { padding:13px 16px; font-size:16px; }
.btn[disabled] { opacity:.45; cursor:not-allowed; }
.sum { border-radius:12px; padding:12px 14px; background:var(--bg2); display:grid; gap:4px; font-size:14px; }
.sum.ok { background:rgba(0,168,132,.1); } .sum.warn { background:var(--ambl); } .sum.bad { background:rgba(217,48,37,.1); }
.modal { position:fixed; inset:0; background:rgba(0,0,0,.4); display:grid; place-items:center; }
.modal .box { background:var(--bg); color:var(--ink); border-radius:14px; padding:16px; width:min(420px,92vw); max-height:80vh; display:flex; flex-direction:column; gap:10px; }
.modal h3 { margin:0; }
.modal .list { overflow-y:auto; max-height:50vh; display:flex; flex-direction:column; }
.gi { text-align:left; border:0; background:none; padding:10px 8px; border-radius:8px; cursor:pointer; font-weight:600; }
.gi:hover { background:var(--bg2); }
[hidden] { display:none !important; }`;
  }
})();
