// Instazaa: panel, respuestas rápidas, barra de chips, etiquetas y seguimiento
// dentro de los DMs de Instagram.
(function () {
  const IZ = globalThis.IZ;
  const ig = IZ.ig;
  const I = IZ.icon;
  const esc = IZ.esc;
  const MIN = 60000;
  if (window.top !== window || document.getElementById('instazaa-root')) return;

  const app = (IZ.app = { state: null, tab: 'replies', open: false });
  const S = () => app.state;

  // ================= montaje =================
  const host = document.createElement('div');
  host.id = 'instazaa-root';
  document.documentElement.appendChild(host);
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${IZ.CSS}</style>
    <div class="iz">
      <button class="launcher" title="Instazaa">${I('bolt', 24)}</button>
      <aside class="panel" hidden>
        <div class="ph"><h2><span class="logo">${I('bolt', 16)}</span>Instazaa</h2><button class="ib" data-x="close" title="Cerrar">${I('x', 20)}</button></div>
        <nav class="tabs">
          <button data-tab="replies">Respuestas</button><button data-tab="chats">Chats</button><button data-tab="stats">Estadísticas</button><button data-tab="settings">Ajustes</button>
        </nav>
        <div class="pb scroll"></div>
        <div class="status"></div>
      </aside>
      <div class="ov" hidden></div>
      <div class="pop scroll" hidden></div>
    </div>`;
  ['keydown', 'keyup', 'keypress', 'paste', 'input'].forEach((ev) => host.addEventListener(ev, (e) => e.stopPropagation()));
  const $ = (s) => root.querySelector(s);
  const panel = $('.panel'), body = $('.pb'), statusEl = $('.status'), ov = $('.ov'), pop = $('.pop'), launcher = $('.launcher');

  const syncLauncher = () => { launcher.hidden = app.open || barHost.isConnected; };
  app.show = (tab) => { if (tab) app.tab = tab; app.open = true; panel.hidden = false; syncLauncher(); render(); };
  app.close = () => { app.open = false; panel.hidden = true; syncLauncher(); };
  // El botón flotante se puede arrastrar; un toque sin arrastrar abre el panel.
  launcher.title = 'Instazaa · arrastrame para moverme';
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  function placeLauncher() {
    const p = S() && S().settings.launcherPos;
    if (!p) return;
    Object.assign(launcher.style, { left: clamp(p.x * window.innerWidth, 4, window.innerWidth - 56) + 'px', top: clamp(p.y * window.innerHeight, 4, window.innerHeight - 56) + 'px', right: 'auto', bottom: 'auto' });
  }
  window.addEventListener('resize', placeLauncher);
  let drag = null;
  launcher.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, r: launcher.getBoundingClientRect(), moved: false };
    launcher.setPointerCapture(e.pointerId);
  });
  launcher.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    launcher.style.cursor = 'grabbing';
    Object.assign(launcher.style, { left: clamp(drag.r.left + dx, 4, window.innerWidth - 56) + 'px', top: clamp(drag.r.top + dy, 4, window.innerHeight - 56) + 'px', right: 'auto', bottom: 'auto' });
  });
  launcher.addEventListener('pointerup', () => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    launcher.style.cursor = '';
    if (!moved) return app.show();
    const r = launcher.getBoundingClientRect();
    app.saveSettings({ launcherPos: { x: r.left / window.innerWidth, y: r.top / window.innerHeight } });
  });
  app.placeLauncher = placeLauncher;

  let stTimer;
  app.status = (msg, kind = '') => {
    clearTimeout(stTimer);
    statusEl.className = 'status ' + kind;
    statusEl.textContent = msg || '';
    if (kind) stTimer = setTimeout(() => (statusEl.textContent = ''), kind === 'err' ? 9000 : 4000);
    if (!app.open && kind) toast(msg);
  };
  function toast(msg, ms = 3000) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    root.querySelector('.iz').appendChild(t);
    setTimeout(() => t.remove(), ms);
  }
  app.save = async (patch) => { Object.assign(app.state, patch); await IZ.set(patch); };
  app.saveSettings = (p) => app.save({ settings: { ...S().settings, ...p } });

  const typeIcon = (type, size = 20) => {
    const T = IZ.TYPES[type];
    return `<span class="ticon" style="background:${T.color}26;color:${T.color}">${I(T.icon, size)}</span>`;
  };
  const labelChip = (l) => `<span class="lchip" style="background:${esc(l.color)}26;color:${esc(l.color)}">${esc(l.name)}</span>`;
  const labelById = (id) => S().labels.find((l) => l.id === id);
  const preview = (r) =>
    r.type === 'text' ? r.text : r.type === 'image' ? r.caption || 'Imagen' : r.type === 'audio' ? 'Mensaje de voz' :
    (r.items || []).map((it) => (it.type === 'wait' ? `⏱ ${it.secs} s` : (S().replies.find((x) => x.id === it.replyId) || {}).name || '?')).join(' → ');

  // ================= contactos (etiquetas / no es cliente / terminada) =================
  const contact = (n) => S().contacts[n] || {};
  async function setContact(n, patch) {
    const c = { ...contact(n), ...patch };
    await app.save({ contacts: { ...S().contacts, [n]: c } });
  }
  app.toggleLabel = (n, id, on) => {
    const cur = new Set(contact(n).labels || []);
    on ? cur.add(id) : cur.delete(id);
    return setContact(n, { labels: [...cur] });
  };
  app.setNotClient = (n, v) => setContact(n, { notClient: !!v });
  app.setDone = (n, v) => setContact(n, { doneAt: v ? Date.now() : 0 });

  // ================= envío =================
  const jobs = new Map();
  let chainP = Promise.resolve();
  const busy = new Set();
  function cancelled() { const e = new Error('Envío cancelado'); e.cancelled = true; return e; }
  function wait(job, ms, phase) {
    if (job.cancelled) throw cancelled();
    job.phase = phase; job.endsAt = Date.now() + ms; renderJobs();
    return new Promise((res, rej) => {
      const w = () => { clearTimeout(t); rej(cancelled()); };
      const t = setTimeout(() => { job.waiters.delete(w); job.endsAt = 0; res(); }, ms);
      job.waiters.add(w);
    });
  }
  app.cancelJob = (id) => { const j = jobs.get(id); if (!j) return; j.cancelled = true; j.waiters.forEach((w) => w()); j.phase = 'cancelando…'; renderJobs(); };

  async function runOne(job, r, ctx) {
    if (job.cancelled) throw cancelled();
    const here = ig.chatInfo();
    if (!here || here.name !== job.chat) throw new Error(`Cambiaste de chat: no se envió “${r.name}” a ${job.chat}.`);
    job.phase = r.name; job.endsAt = 0; renderJobs();
    if (r.type === 'text') await ig.sendText(IZ.fill(r.text, ctx));
    else if (r.type === 'image') {
      const m = await IZ.getMedia(r.mediaId);
      if (!m) throw new Error(`Falta la imagen de “${r.name}”.`);
      await ig.sendImage(await IZ.dataUrlToFile(m.dataUrl, m.name, m.mime));
      if ((r.caption || '').trim()) await ig.sendText(IZ.fill(r.caption, ctx));
    } else if (r.type === 'audio') {
      const m = await IZ.getMedia(r.mediaId);
      if (!m) throw new Error(`Falta el audio de “${r.name}”.`);
      await ig.sendVoice(m.dataUrl, (t, d) => { job.phase = '🎤 ' + r.name; job.endsAt = Date.now() + (d - t) * 1000; }, () => job.cancelled);
    }
    IZ.track.markSent(job.chat);
  }

  app.send = async (id) => {
    const r = S().replies.find((x) => x.id === id);
    if (!r) return;
    const info = ig.chatInfo();
    if (!info) { app.status('Abrí un chat de Instagram primero.', 'err'); return; }
    const job = { id: IZ.uid(), chat: info.name, label: r.name, phase: 'en cola', endsAt: 0, cancelled: false, waiters: new Set() };
    jobs.set(job.id, job);
    busy.add(r.id); renderJobs(); refreshBusy();
    const ctx = { name: info.name, username: info.username, myName: S().settings.myName };
    const run = async () => {
      if (r.type === 'sequence') {
        for (const it of r.items || []) {
          if (it.type === 'wait') { if (it.secs > 0) await wait(job, it.secs * 1000, `⏱ ${r.name}`); continue; }
          const child = S().replies.find((x) => x.id === it.replyId);
          if (child && child.type !== 'sequence') await runOne(job, child, ctx);
        }
      } else await runOne(job, r, ctx);
    };
    const p = chainP.catch(() => {}).then(run);
    chainP = p;
    try {
      await p;
      if (r.afterLabel && labelById(r.afterLabel)) await app.toggleLabel(info.name, r.afterLabel, true);
      await app.save({ replies: S().replies.map((x) => (x.id === r.id ? { ...x, uses: (x.uses || 0) + 1 } : x)) });
      app.status(`✅ “${r.name}” enviada a ${info.name}${r.afterLabel && labelById(r.afterLabel) ? ' · etiqueta ' + labelById(r.afterLabel).name : ''}`, 'ok');
    } catch (e) {
      app.status(e.cancelled ? `⏹ Envío cancelado: “${r.name}”` : '⚠️ ' + e.message, e.cancelled ? 'ok' : 'err');
    } finally {
      jobs.delete(job.id); busy.delete(r.id); renderJobs(); refreshBusy();
    }
  };

  // ================= barra de respuestas =================
  const barHost = document.createElement('div');
  barHost.id = 'instazaa-bar';
  barHost.style.cssText = 'display:block;width:100%;min-width:0;contain:inline-size;flex:none;position:relative;z-index:5;';
  const broot = barHost.attachShadow({ mode: 'open' });
  broot.innerHTML = `<style>${IZ.CSS}</style><div class="iz"><div class="cbar"></div></div>`;
  ['keydown', 'keyup', 'keypress', 'paste'].forEach((ev) => barHost.addEventListener(ev, (e) => e.stopPropagation()));
  const bar = broot.querySelector('.cbar');

  function renderBar() {
    if (!S()) return;
    const list = S().replies; // en el orden que elegiste en el panel
    const nw = S().settings.showWaiting ? IZ.track.waiting().length : 0;
    bar.innerHTML = `<button class="circle" data-b="panel" title="Abrir Instazaa" style="position:relative">${I('bolt', 15)}${nw ? `<span class="cnt y" style="position:absolute;top:-6px;right:-8px">${nw}</span>` : ''}</button>
      <div class="chiprow">${list.length ? list.map((r) => `<button class="chip ${busy.has(r.id) ? 'busy' : ''}" data-chip="${r.id}" title="${esc(preview(r)).slice(0, 160)}"><span style="color:${IZ.TYPES[r.type].color}">${I(IZ.TYPES[r.type].icon, 15)}</span>${esc(r.name)}</button>`).join('')
        : '<span style="color:var(--muted);font-size:13px">Creá respuestas rápidas desde el botón ⚡</span>'}</div>
      <div class="jobs"></div>`;
    renderJobs();
  }
  function renderJobs() {
    const box = bar.querySelector('.jobs');
    if (!box) return;
    const keep = new Set();
    for (const j of jobs.values()) {
      keep.add(j.id);
      let b = box.querySelector(`[data-cj="${j.id}"]`);
      if (!b) {
        b = document.createElement('button');
        b.className = 'chip jobchip';
        b.dataset.cj = j.id;
        b.title = 'Cancelar envío';
        b.innerHTML = `<span class="spin"></span><span class="lb"></span><b class="cd"></b><span class="x">${I('x', 11)}</span>`;
        box.appendChild(b);
      }
      const s = j.endsAt ? Math.max(0, Math.ceil((j.endsAt - Date.now()) / 1000)) + 's' : '';
      const lb = j.chat.split(' ')[0] + ' · ' + (j.phase || j.label);
      if (b.querySelector('.lb').textContent !== lb) b.querySelector('.lb').textContent = lb;
      if (b.querySelector('.cd').textContent !== s) b.querySelector('.cd').textContent = s;
    }
    box.querySelectorAll('[data-cj]').forEach((b) => { if (!keep.has(b.dataset.cj)) b.remove(); });
  }
  setInterval(() => { if (jobs.size) { renderJobs(); mountBar(); } }, 250);
  function refreshBusy() {
    bar.querySelectorAll('[data-chip]').forEach((b) => b.classList.toggle('busy', busy.has(b.dataset.chip)));
    root.querySelectorAll('[data-send]').forEach((b) => b.classList.toggle('busy', busy.has(b.dataset.send)));
  }
  bar.addEventListener('click', (e) => {
    const cj = e.target.closest('[data-cj]');
    if (cj) return app.cancelJob(cj.dataset.cj);
    if (e.target.closest('[data-b="panel"]')) return app.show('replies');
    const c = e.target.closest('[data-chip]');
    if (c) app.send(c.dataset.chip);
  });

  // pegada debajo de la caja "Envía un mensaje…" (se verifica en pantalla)
  // La barra va pegada DEBAJO de la caja "Envía un mensaje…". Se prueban varias
  // ubicaciones y se verifica en pantalla que se vea; si Instagram no deja lugar,
  // queda flotando justo arriba de la caja (plan B).
  let strat = 0, bad = 0, tries = 0, overlay = false;
  const STRATS = [(a) => a.after(barHost), (a) => a.parentElement && a.parentElement.after(barHost), (a) => a.appendChild(barHost), (a) => a.parentElement && a.parentElement.parentElement && a.parentElement.parentElement.after(barHost)];
  function resetFloat() { Object.assign(barHost.style, { position: 'relative', left: '', top: '', width: '100%', bottom: '', zIndex: '5' }); }
  function floatBar(on, area) {
    if (!on) { if (barHost.style.position === 'fixed') resetFloat(); return; }
    const ref = area || ig.conversationColumn() || document.body;
    const r = ref.getBoundingClientRect();
    barHost.style.position = 'fixed';
    barHost.style.zIndex = '2147482980';
    barHost.style.left = Math.max(0, r.left) + 'px';
    barHost.style.width = Math.max(260, r.width) + 'px';
    if (area) { const h = barHost.getBoundingClientRect().height || 46; barHost.style.top = Math.max(0, r.top - h - 4) + 'px'; barHost.style.bottom = ''; }
    else { barHost.style.top = ''; barHost.style.bottom = '0px'; }
    if (barHost.parentElement !== document.body) document.body.appendChild(barHost);
  }
  function visibleOnScreen(ref) {
    const b = barHost.getBoundingClientRect();
    if (!b.height || b.bottom > window.innerHeight + 2 || b.top < 0) return false;
    const hit = document.elementFromPoint(Math.min(window.innerWidth - 2, b.left + 30), b.top + b.height / 2);
    if (hit && hit.id === 'instazaa-root') return true;
    return hit === barHost && b.top >= ref.getBoundingClientRect().bottom - 4;
  }
  function mountBar() {
    const box = ig.composeBox();
    const area = (box && ig.composeArea(box)) || ig.composeAreaByIcons();
    if (!area || !S() || !S().settings.showBar) {
      // mientras se graba un audio Instagram saca la caja: la barra (con la ✕ para cancelar) queda visible
      if (jobs.size) { if (!barHost.isConnected || barHost.style.position === 'fixed') floatBar(true); return; }
      floatBar(false);
      if (barHost.isConnected) barHost.remove();
      overlay = false; tries = 0;
      return;
    }
    const ref = box || area;
    if (overlay) { floatBar(true, area); return; }
    if (barHost.style.position === 'fixed') { resetFloat(); barHost.remove(); }
    if (!barHost.isConnected || !(barHost.previousElementSibling === area || area.contains(barHost) || barHost.parentElement === area.parentElement || (area.parentElement && barHost.parentElement === area.parentElement.parentElement))) {
      STRATS[strat % STRATS.length](area); renderBar(); bad = 0; return;
    }
    if (visibleOnScreen(ref)) { bad = 0; tries = 0; return; }
    if (++bad >= 2) {
      bad = 0;
      if (++tries >= STRATS.length) { overlay = true; floatBar(true, area); renderBar(); return; }
      strat = (strat + 1) % STRATS.length;
      STRATS[strat](area); renderBar();
    }
  }
  // si cambia el chat, volver a intentar debajo de la caja
  app.resetBar = () => { overlay = false; tries = 0; strat = 0; bad = 0; if (barHost.style.position === 'fixed' && !jobs.size) { resetFloat(); barHost.remove(); } };

  // ================= atajo ";" =================
  let popItems = [], popIdx = 0;
  const boxFocused = () => { const b = ig.composeBox(); return b && (b === document.activeElement || b.contains(document.activeElement)) ? b : null; };
  function hidePop() { pop.hidden = true; popItems = []; popIdx = 0; }
  function updatePop() {
    const b = boxFocused();
    const m = b && /^;(\S*)$/.exec((b.innerText || b.value || '').trim());
    if (!m || !S()) return hidePop();
    const q = ig.norm(m[1]);
    popItems = S().replies.filter((r) => !q || ig.norm(r.shortcut || '').startsWith(q) || ig.norm(r.name).includes(q)).slice(0, 10);
    if (!popItems.length) return hidePop();
    popIdx = Math.min(popIdx, popItems.length - 1);
    const rc = b.getBoundingClientRect();
    pop.style.left = rc.left + 'px';
    pop.style.bottom = window.innerHeight - rc.top + 8 + 'px';
    pop.innerHTML = `<div class="hd2">⚡ Instazaa · ↑↓ elegir · Enter enviar · Esc cerrar</div>` +
      popItems.map((r, i) => `<div class="it ${i === popIdx ? 'on' : ''}" data-pi="${i}">${typeIcon(r.type, 14).replace('width: 44px', '')}<span class="grow">${esc(r.name)}</span>${r.shortcut ? `<span class="kbd">;${esc(r.shortcut)}</span>` : ''}</div>`).join('');
    pop.querySelectorAll('.ticon').forEach((t) => { t.style.width = '28px'; t.style.height = '28px'; });
    pop.hidden = false;
  }
  async function choose(i) {
    const r = popItems[i];
    hidePop();
    if (!r) return;
    const b = ig.composeBox();
    if (b) { b.focus(); document.execCommand('selectAll', false, null); document.execCommand('delete', false, null); }
    await ig.sleep(80);
    app.send(r.id);
  }
  document.addEventListener('keydown', (e) => {
    if (pop.hidden || !boxFocused()) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { popIdx = (popIdx + (e.key === 'ArrowDown' ? 1 : -1) + popItems.length) % popItems.length; updatePop(); }
    else if (e.key === 'Enter' || e.key === 'Tab') choose(popIdx);
    else if (e.key === 'Escape') hidePop();
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  document.addEventListener('input', () => setTimeout(updatePop, 0), true);
  document.addEventListener('keyup', (e) => { if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key)) setTimeout(updatePop, 0); }, true);
  pop.addEventListener('mousedown', (e) => { const it = e.target.closest('[data-pi]'); if (it) { e.preventDefault(); choose(+it.dataset.pi); } });

  // ================= botón "Etiquetas" en la cabecera del chat =================
  const lhost = document.createElement('div');
  lhost.id = 'instazaa-labels';
  lhost.style.cssText = 'display:inline-flex;align-items:center;flex:none;margin:0 8px;position:relative;z-index:10;';
  const lroot = lhost.attachShadow({ mode: 'open' });
  lroot.innerHTML = `<style>${IZ.CSS}
    .lb2 { display:inline-flex; align-items:center; gap:6px; height:34px; padding:0 12px; border-radius:17px; border:0; background:var(--bg3); color:var(--fg); cursor:pointer; font-weight:600; font-size:13.5px; white-space:nowrap; }
    .lb2:hover { background:var(--line2); }
    .dots { display:inline-flex; } .dots i { width:9px; height:9px; border-radius:50%; margin-left:-3px; border:1.5px solid var(--bg3); }
    .menu2 { width: 270px; } .newl { display:flex; gap:6px; padding:6px; border-top:1px solid var(--line2); margin-top:4px; }
    .newl input { padding:6px 8px; } .newl input[type=color] { width:36px; padding:0; height:32px; border:0; background:none; }
  </style><div class="iz"><button class="lb2" title="Etiquetas de este chat"></button><div class="menu2 scroll" hidden></div></div>`;
  ['keydown', 'keyup', 'keypress', 'paste', 'input'].forEach((ev) => lhost.addEventListener(ev, (e) => e.stopPropagation()));
  const lbtn = lroot.querySelector('.lb2'), lmenu = lroot.querySelector('.menu2');
  let lopen = false;
  function renderLabelBtn() {
    const info = ig.chatInfo();
    const mine = ((info && contact(info.name).labels) || []).map(labelById).filter(Boolean);
    lbtn.innerHTML = `${I('archive', 15)}Etiquetas${mine.length ? `<span class="dots">${mine.slice(0, 4).map((l) => `<i style="background:${esc(l.color)}"></i>`).join('')}</span>` : ''}${I('chevronDown', 13)}`;
  }
  function renderLabelMenu() {
    if (!lopen) { lmenu.hidden = true; return; }
    const info = ig.chatInfo();
    if (!info) { lopen = false; lmenu.hidden = true; return; }
    const mine = new Set(contact(info.name).labels || []);
    const r = lbtn.getBoundingClientRect();
    lmenu.style.top = r.bottom + 6 + 'px';
    lmenu.style.left = Math.max(8, Math.min(window.innerWidth - 280, r.right - 270)) + 'px';
    lmenu.innerHTML = `<div class="hd2">Etiquetas de <b>${esc(info.name)}</b></div>` +
      S().labels.map((l) => `<div class="lr ${mine.has(l.id) ? 'on' : ''}" data-lid="${l.id}"><span class="c" style="background:${esc(l.color)}"></span><span class="n">${esc(l.name)}</span><span class="ck">${mine.has(l.id) ? I('check', 12) : ''}</span></div>`).join('') +
      `<div class="newl"><input type="color" value="#c13584" data-nc><input data-nn placeholder="Nueva etiqueta"><button class="btn sm" data-ns>+</button></div>`;
    lmenu.hidden = false;
  }
  lbtn.onclick = () => { lopen = !lopen; renderLabelMenu(); };
  lmenu.addEventListener('click', async (e) => {
    const info = ig.chatInfo();
    if (!info) return;
    const row = e.target.closest('[data-lid]');
    if (row) { await app.toggleLabel(info.name, row.dataset.lid, !row.classList.contains('on')); renderLabelBtn(); return renderLabelMenu(); }
    if (e.target.closest('[data-ns]')) {
      const n = lmenu.querySelector('[data-nn]').value.trim();
      if (!n) return;
      const l = { id: IZ.uid(), name: n, color: lmenu.querySelector('[data-nc]').value };
      await app.save({ labels: [...S().labels, l] });
      await app.toggleLabel(info.name, l.id, true);
      renderLabelBtn(); renderLabelMenu();
    }
  });
  lmenu.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-nn]')) lmenu.querySelector('[data-ns]').click(); });
  document.addEventListener('mousedown', (e) => { if (lopen && !e.composedPath().includes(lhost)) { lopen = false; renderLabelMenu(); } }, true);
  function mountLabelBtn() {
    const col = ig.conversationColumn();
    if (!col) { if (lhost.isConnected) lhost.remove(); return; }
    if (col.contains(lhost)) return;
    const top = col.getBoundingClientRect().top;
    // antes de los íconos de llamada / video / info de la cabecera
    const icons = [...col.querySelectorAll('[role="button"],button,a,svg[aria-label]')].filter((el) => ig.visible(el) && !el.closest('#instazaa-labels') && el.getBoundingClientRect().top < top + 90 && el.getBoundingClientRect().left > col.getBoundingClientRect().left + col.getBoundingClientRect().width * 0.5)
      .map((el) => el.closest('[role="button"],button,a') || el)
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    let anchor = icons[0];
    while (anchor && anchor.parentElement && anchor.parentElement !== col && anchor.parentElement.children.length === 1) anchor = anchor.parentElement;
    if (anchor && anchor.parentElement) anchor.parentElement.insertBefore(lhost, anchor);
    else col.prepend(lhost);
    renderLabelBtn();
  }

  // ================= carteles en la lista de chats =================
  const pill = (text, bg, fg) => `<span style="display:inline-block;flex:none;padding:0 7px;border-radius:9px;font-size:11px;font-weight:700;line-height:17px;white-space:nowrap;background:${bg};color:${fg}">${esc(text)}</span>`;
  function paintList(rows) {
    const s = S().settings;
    const waits = s.showWaiting ? Object.fromEntries(IZ.track.waiting().map((w) => [w.name, w])) : {};
    const follows = s.showFollow ? Object.fromEntries(IZ.track.followups((Number(s.followMinutes) || 60) * MIN).map((w) => [w.name, w])) : {};
    for (const r of rows) {
      const parts = [];
      const w = waits[r.name];
      if (w) parts.push(pill('⏳ ' + IZ.fmtDur(w.wait), '#ffc83d', '#000'));
      const f = follows[r.name];
      if (f) parts.push(pill('↩ ' + IZ.fmtDur(f.wait), '#c13584', '#fff'));
      if (s.showLabels) for (const id of (contact(r.name).labels || []).slice(0, 3)) { const l = labelById(id); if (l) parts.push(pill(l.name, l.color + '33', l.color)); }
      let box = r.el.querySelector('.iz-deco');
      if (!parts.length) { if (box) box.remove(); continue; }
      const html = parts.join('');
      if (!box || box.previousElementSibling !== r.nameEl) {
        if (box) box.remove();
        box = document.createElement('span');
        box.className = 'iz-deco';
        box.style.cssText = 'display:inline-flex;gap:4px;margin-left:6px;vertical-align:middle;max-width:60%;overflow:hidden';
        r.nameEl.after(box);
      }
      if (box.dataset.sig !== html) { box.innerHTML = html; box.dataset.sig = html; }
    }
    const n = Object.keys(waits).length;
    let c = launcher.querySelector('.cnt');
    if (n && !c) { c = document.createElement('span'); c.className = 'cnt y'; launcher.appendChild(c); }
    if (c) { if (n) c.textContent = n; else c.remove(); }
  }

  async function openChat(name) {
    const r = ig.listRows().find((x) => x.name === name);
    if (r) { ig.realClick(r.el.querySelector('a[href]') || r.el); return true; }
    app.status('No encontré ese chat en la lista (buscalo arriba).', 'err');
    return false;
  }

  // ================= vistas del panel =================
  let q = '';
  const V = {};
  V.replies = () => {
    const nq = ig.norm(q);
    const list = S().replies.filter((r) => !nq || ig.norm(r.name + ' ' + (r.shortcut || '') + ' ' + preview(r)).includes(nq));
    return `<div class="row" style="margin-bottom:8px"><input data-q placeholder="Buscar" value="${esc(q)}"><button class="btn" data-x="new">Nueva</button></div>
      <p class="hint">Tocá una respuesta para enviarla al chat abierto. Arrastrá <b>⋮⋮</b> (o usá ▲▼) para cambiar el orden. En la caja de mensaje escribí <span class="kbd">;</span> para buscarlas.</p>
      <div class="rlist">${list.map((r) => `<div class="rcard ${busy.has(r.id) ? 'busy' : ''}" data-send="${r.id}" data-drag="${r.id}"><span class="grip" data-grip title="Arrastrá para cambiar el orden">${I('grip', 16)}</span>${typeIcon(r.type)}
        <div class="grow"><div class="nm">${esc(r.name)} ${r.shortcut ? `<span class="kbd">;${esc(r.shortcut)}</span>` : ''}</div>
          <div class="pv">${esc(preview(r))}</div>
          ${r.afterLabel && labelById(r.afterLabel) ? `<div style="margin-top:3px">${labelChip(labelById(r.afterLabel))}</div>` : ''}</div>
        <div class="acts"><button class="ib" data-up="${r.id}" title="Subir"><span class="flip">${I('chevronDown', 16)}</span></button><button class="ib" data-down="${r.id}" title="Bajar">${I('chevronDown', 16)}</button><button class="ib" data-fav="${r.id}" title="Favorito" style="color:${r.favorite ? '#ffc83d' : 'inherit'}">${r.favorite ? IZ.iconFilled('star', 16) : I('star', 16)}</button><button class="ib" data-edit="${r.id}" title="Editar">${I('edit', 16)}</button><button class="ib" data-del="${r.id}" title="Eliminar">${I('trash', 16)}</button></div>
      </div>`).join('')}</div>${list.length ? '' : `<div class="empty">${S().replies.length ? 'Sin resultados.' : 'Todavía no tenés respuestas.<br>Tocá <b>Nueva</b> para crear la primera.'}</div>`}`;
  };
  IZ.sortable(body, {
    active: () => app.tab === 'replies',
    onDrop: (id, to, after) => app.save({ replies: IZ.moveItem(S().replies, id, to, after) })
  });

  V.chats = () => {
    const s = S().settings;
    const waits = IZ.track.waiting();
    const follows = IZ.track.followups((Number(s.followMinutes) || 60) * MIN);
    const d = new Date(); d.setHours(0, 0, 0, 0);
    const today = IZ.track.compute(d.getTime(), Date.now());
    const nuevas = today.chats.filter((c) => c.nueva);
    const notClients = Object.entries(S().contacts).filter(([, c]) => c.notClient);
    const item = (w, kind) => `<div class="item"><div class="row"><span class="t grow" data-open="${esc(w.name)}" style="cursor:pointer">${esc(w.name)}</span>
        ${kind === 'w' ? pill('⏳ ' + IZ.fmtDur(w.wait), '#ffc83d', '#000') : kind === 'f' ? pill('↩ ' + IZ.fmtDur(w.wait), '#c13584', '#fff') : ''}
        <button class="ib" data-done="${esc(w.name)}" title="Conversación terminada (vuelve si te escribe)">${I('check', 16)}</button>
        <button class="ib" data-nc="${esc(w.name)}" title="No es cliente (no cuenta)">🚫</button></div></div>`;
    return `<div class="tiles" style="margin-bottom:6px">
        <div class="tile"><span>🆕 Nuevas hoy</span><b style="color:#2ecc71">${today.nuevas}</b></div>
        <div class="tile"><span>⏳ Esperando</span><b style="color:#ffc83d">${waits.length}</b></div>
        <div class="tile"><span>↩ Seguimiento</span><b style="color:#e1306c">${follows.length}</b></div></div>
      <p class="hint">✓ = conversación terminada (vuelve si te escribe) · 🚫 = no es cliente (no cuenta en nada)</p>
      <div class="sec">⏳ Esperando tu respuesta (${waits.length})</div>
      ${waits.map((w) => item(w, 'w')).join('') || '<div class="empty">Nadie esperando 🎉</div>'}
      <div class="sec">↩ Para hacer seguimiento (${follows.length})</div>
      <p class="hint" style="margin-top:-4px">No te contestan hace más de ${IZ.fmtDur((Number(s.followMinutes) || 60) * MIN)}.</p>
      ${follows.map((w) => item(w, 'f')).join('') || '<div class="empty">Nadie pendiente de seguimiento.</div>'}
      <div class="sec">🆕 Conversaciones nuevas de hoy (${nuevas.length})</div>
      ${nuevas.map((c) => item({ name: c.name }, 'n')).join('') || '<div class="empty">Todavía ninguna hoy.</div>'}
      ${notClients.length ? `<div class="sec">🚫 No son clientes (${notClients.length})</div>${notClients.map(([n]) => `<div class="item"><div class="row"><span class="t grow">${esc(n)}</span><button class="btn sm gray" data-unc="${esc(n)}">Volver a contar</button></div></div>`).join('')}` : ''}`;
  };

  let range = 1;
  V.stats = () => {
    const d = new Date(); d.setHours(0, 0, 0, 0);
    const from = d.getTime() - (range - 1) * 86400000;
    const st = IZ.track.compute(from, Date.now());
    const pct = st.conMsgCliente ? Math.round((st.respondidas / st.conMsgCliente) * 100) + '%' : '—';
    return `<div class="seg" style="margin-bottom:12px">${[[1, 'Hoy'], [7, '7 días'], [30, '30 días']].map(([v, l]) => `<button data-range="${v}" class="${range === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="tiles">
        <div class="tile"><span>🆕 Nuevas</span><b style="color:#2ecc71">${st.nuevas}</b><span>${st.nuevasCliente} del cliente · ${st.nuevasMias} tuyas</span></div>
        <div class="tile"><span>↩ Ya existían</span><b>${st.existentes}</b></div>
        <div class="tile"><span>Σ Totales</span><b style="color:#0095f6">${st.total}</b></div></div>
      <div class="tiles" style="margin-top:8px">
        <div class="tile"><span>Respondidas</span><b>${st.respondidas}/${st.conMsgCliente}</b><span>${pct}</span></div>
        <div class="tile"><span>Tiempo de respuesta</span><b style="font-size:20px">${IZ.fmtDur(st.avgRt)}</b></div>
        <div class="tile"><span>Mensajes</span><b style="font-size:20px">${st.recibidos}/${st.enviados}</b><span>recibidos / enviados</span></div></div>
      ${st.excluidos ? `<p class="hint">🚫 ${st.excluidos} chat(s) marcados como “no es cliente” no se cuentan.</p>` : ''}
      <p class="hint" style="line-height:1.6">Cómo se mide: Instazaa lee la lista de chats de Instagram mientras está abierta en esta compu. Cuenta desde que lo instalaste; “nuevas” son conversaciones que aparecieron después. Los horarios de antes de abrirlo son aproximados (Instagram muestra “3 h”, “1 d”…).</p>`;
  };

  V.settings = () => {
    const s = S().settings;
    const sw = (k, l) => `<div class="sw ${s[k] ? 'on' : ''}" data-sw="${k}"><span class="tx">${l}</span><span class="tr"></span></div>`;
    return `<div class="field"><label>Tu nombre <span class="opt">(variable “Tu nombre”)</span></label><input data-set="myName" value="${esc(s.myName)}"></div>
      <div class="sec">Lista de chats</div>
      ${sw('showWaiting', '⏳ Cartel amarillo en los chats que esperan tu respuesta')}
      ${sw('showFollow', '↩ Cartel de seguimiento (no te contestan)')}
      ${sw('showLabels', 'Mostrar etiquetas al lado del nombre')}
      <div class="row" style="margin:4px 0 8px"><span class="grow" style="color:var(--muted);font-size:13px">Seguimiento después de</span><input type="number" min="5" data-set="followMinutes" value="${s.followMinutes}" style="width:90px"><span style="color:var(--muted);font-size:13px">min</span></div>
      <div class="sec">Barra de respuestas</div>
      ${sw('showBar', 'Mostrar la barra debajo de la caja de mensaje')}
      <div class="sec">Etiquetas</div>
      ${S().labels.map((l) => `<div class="row" style="margin-bottom:6px"><input type="color" value="${esc(l.color)}" data-lc="${l.id}" style="width:40px;padding:0;height:34px;background:none"><input value="${esc(l.name)}" data-ln="${l.id}"><button class="ib" data-ld="${l.id}">${I('trash', 16)}</button></div>`).join('')}
      <button class="btn gray sm" data-x="addlabel">+ Nueva etiqueta</button>
      <div class="sec">Copia de seguridad</div>
      ${IZ.backup.canFolder() ? `<div class="row"><button class="btn grad grow" data-x="bksave">${I('download', 15)} Guardar backup</button><button class="btn gray grow" data-x="bkload">${I('upload', 15)} Cargar backup</button></div>
      <p class="hint">Elegí la <b>carpeta de Instazaa</b> (la que descomprimiste). Adentro se crea <b>${IZ.backup.FOLDER}</b> con tus mensajes, los <b>audios</b> y las <b>imágenes</b> como archivos normales. Para recuperar todo, tocá <b>Cargar backup</b> y elegí esa misma carpeta. Si actualizás Instazaa, no borres esa carpeta.</p>
      <p class="hint" style="margin-top:-6px">Último backup: <b>${s.lastBackup ? new Date(s.lastBackup).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca'}</b></p>` : ''}
      <p class="hint" style="font-size:12px">${IZ.backup.canFolder() ? 'O en un solo archivo: ' : ''}<a href="#" data-x="export" style="color:var(--blue)">descargar .json</a> · <a href="#" data-x="import" style="color:var(--blue)">cargar .json</a><input type="file" accept=".json" hidden data-imp></p>
      <div class="sec">Diagnóstico</div>
      <p class="hint">Si algo no funciona, tocá este botón y mandame lo que se copia (no incluye mensajes, sólo cómo ve Instazaa la página).</p>
      <button class="btn gray" data-x="diag">Copiar diagnóstico</button>
      <div class="sec">Uso responsable</div>
      <p class="hint">Instazaa sólo envía lo que vos tocás, en el chat abierto. No lo uses para spam: Instagram puede restringir cuentas.</p>`;
  };

  function render() {
    if (!app.open || !S()) return;
    root.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === app.tab));
    const a = root.activeElement;
    const keep = a && a.matches && a.matches('[data-q]') ? [a.selectionStart] : null;
    body.innerHTML = V[app.tab]();
    if (keep) { const i = body.querySelector('[data-q]'); i.focus(); i.setSelectionRange(keep[0], keep[0]); }
  }
  app.render = render;

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-up],[data-down],[data-tab],[data-x],[data-send],[data-edit],[data-del],[data-fav],[data-open],[data-done],[data-nc],[data-unc],[data-range],[data-sw],[data-ld]');
    if (!t) return;
    const d = t.dataset;
    if (d.tab) { app.tab = d.tab; return render(); }
    if (d.up || d.down) {
      e.stopPropagation();
      const n = IZ.neighbor(t.closest('[data-drag]'), d.up ? -1 : 1);
      if (!n) return toast(d.up ? 'Ya está primera' : 'Ya está última');
      return app.save({ replies: IZ.moveItem(S().replies, d.up || d.down, n, !!d.down) });
    }
    if (d.edit) { e.stopPropagation(); return editor(S().replies.find((r) => r.id === d.edit)); }
    if (d.del) {
      e.stopPropagation();
      const r = S().replies.find((x) => x.id === d.del);
      if (!confirm(`¿Eliminar “${r.name}”?`)) return;
      if (r.mediaId) await IZ.deleteMedia(r.mediaId);
      return app.save({ replies: S().replies.filter((x) => x.id !== r.id).map((x) => (x.type === 'sequence' ? { ...x, items: (x.items || []).filter((it) => it.replyId !== r.id) } : x)) });
    }
    if (d.fav) { e.stopPropagation(); return app.save({ replies: S().replies.map((x) => (x.id === d.fav ? { ...x, favorite: !x.favorite } : x)) }); }
    if (d.send) return app.send(d.send);
    if (d.open) return openChat(d.open);
    if (d.done) return app.setDone(d.done, true);
    if (d.nc) return app.setNotClient(d.nc, true);
    if (d.unc) return app.setNotClient(d.unc, false);
    if (d.range) { range = +d.range; return render(); }
    if (d.sw) return app.saveSettings({ [d.sw]: !S().settings[d.sw] });
    if (d.ld) { if (!confirm('¿Eliminar esta etiqueta?')) return; return app.save({ labels: S().labels.filter((l) => l.id !== d.ld) }); }
    switch (d.x) {
      case 'close': return app.close();
      case 'new': return pickType();
      case 'addlabel': return app.save({ labels: [...S().labels, { id: IZ.uid(), name: 'Nueva etiqueta', color: '#c13584' }] });
      case 'bksave': return folderBackup();
      case 'bkload': return folderRestore();
      case 'export': e.preventDefault(); return exportBackup();
      case 'import': e.preventDefault(); return body.querySelector('[data-imp]').click();
      case 'diag': return copyDiag();
    }
  });
  root.addEventListener('input', (e) => { if (e.target.matches('[data-q]')) { q = e.target.value; render(); } });
  root.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.dataset.set) return app.saveSettings({ [t.dataset.set]: t.dataset.set === 'followMinutes' ? Math.max(5, +t.value || 60) : t.value.trim() });
    if (t.dataset.lc) return app.save({ labels: S().labels.map((l) => (l.id === t.dataset.lc ? { ...l, color: t.value } : l)) });
    if (t.dataset.ln) return app.save({ labels: S().labels.map((l) => (l.id === t.dataset.ln ? { ...l, name: t.value.trim() || l.name } : l)) });
    if (t.matches('[data-imp]') && t.files[0]) return importBackup(t.files[0]);
  });

  // ================= editor =================
  function modal(html) { ov.innerHTML = `<div class="modal">${html}</div>`; ov.hidden = false; return ov.firstElementChild; }
  function closeModal() { if (rec) { rec.cancel = true; rec.mr.stop(); } ov.hidden = true; ov.innerHTML = ''; }
  ov.addEventListener('mousedown', (e) => { if (e.target === ov) closeModal(); });

  function pickType() {
    const m = modal(`<h3>Nueva respuesta rápida</h3><div class="mb"><div class="types">
      ${Object.entries(IZ.TYPES).map(([k, T]) => `<button class="tbtn" data-ty="${k}">${typeIcon(k, 22)}${T.label}</button>`).join('')}</div></div>
      <div class="mf"><button class="btn gray" data-c>Cancelar</button></div>`);
    m.onclick = (e) => { if (e.target.closest('[data-c]')) return closeModal(); const b = e.target.closest('[data-ty]'); if (b) editor(null, b.dataset.ty); };
  }

  let rec = null;
  async function editor(reply, type) {
    const d = reply ? structuredClone(reply) : { id: null, type, name: '', shortcut: '', text: '', caption: '', items: [], afterLabel: '' };
    if (d.mediaId) d._media = await IZ.getMedia(d.mediaId);
    let picker = false;
    const m = modal('');
    const draw = () => {
      const T = IZ.TYPES[d.type];
      let content = '';
      if (d.type === 'text') {
        content = `<div class="field"><label>Mensaje</label><textarea data-k="text" placeholder="Escribí el mensaje…">${esc(d.text)}</textarea>
          <div class="chips">${IZ.VARS.map(([v, l]) => `<button class="vchip" data-var="${v}">${l}</button>`).join('')}</div></div>`;
      } else if (d.type === 'audio' || d.type === 'image') {
        const mm = d._media;
        content = `<div class="field"><label>${d.type === 'audio' ? 'Audio' : 'Imagen'}</label>${mm
          ? `<div class="preview">${d.type === 'audio' ? `<audio controls src="${IZ.blobUrl(mm.dataUrl)}"></audio>` : `<img src="${IZ.blobUrl(mm.dataUrl)}">`}<button class="btn sm gray" data-clear>Cambiar</button></div>`
          : d.type === 'audio'
            ? `<div class="two"><button class="big ${rec ? 'rec' : ''}" data-rec>${I(rec ? 'stop' : 'mic', 22)}${rec ? 'Detener' : 'Grabar ahora'}${rec ? '<small>● grabando…</small>' : ''}</button><button class="big" data-file>${I('upload', 22)}Elegir archivo<small>mp3, wav, m4a, ogg…</small></button></div>`
            : `<button class="big" data-file style="width:100%">${I('image', 22)}Elegir imagen<small>jpg, png, webp</small></button>`}
          <input type="file" hidden data-fi accept="${d.type === 'audio' ? 'audio/*' : 'image/*'}"></div>
          ${d.type === 'audio' ? '<p class="hint">Llega como <b>mensaje de voz</b>. Se graba en el chat abierto: tarda lo que dura el audio y lo podés cancelar desde la barra de abajo.</p>' : `<div class="field"><label>Texto después de la imagen <span class="opt">(opcional)</span></label><textarea data-k="caption" style="min-height:50px">${esc(d.caption)}</textarea></div>`}`;
      } else {
        const avail = S().replies.filter((r) => r.type !== 'sequence' && r.id !== d.id);
        content = `<div class="field"><label>Mensajes en orden</label>
          ${d.items.map((it, i) => it.type === 'wait'
            ? `<div class="seqi">⏱ <span class="n">Esperar</span><input type="number" min="0" data-ws="${i}" value="${it.secs}"> s <button class="ib" data-rm="${i}">${I('x', 14)}</button></div>`
            : `<div class="seqi">${typeIcon((S().replies.find((r) => r.id === it.replyId) || { type: 'text' }).type, 14).replace(/44px/g, '28px')}<span class="n">${esc((S().replies.find((r) => r.id === it.replyId) || {}).name || '(borrada)')}</span><button class="ib" data-rm="${i}">${I('x', 14)}</button></div>`).join('')}
          <div class="two"><button class="btn gray" data-addr>+ Respuesta</button><button class="btn gray" data-addw>⏱ Temporizador</button></div>
          ${picker ? `<div class="picker">${avail.map((r) => `<div class="pi" data-pick="${r.id}">${esc(r.name)}</div>`).join('') || '<div class="pi">Primero creá respuestas de texto, audio o imagen.</div>'}</div>` : ''}</div>`;
      }
      m.innerHTML = `<h3>${reply ? 'Editar' : 'Nueva'} · ${T.label}</h3><div class="mb scroll">
        <div class="field"><label>Nombre</label><input data-k="name" value="${esc(d.name)}" placeholder="Cómo la vas a encontrar"></div>
        ${content}
        <div class="two"><div class="field"><label>Atajo <span class="opt">(opcional)</span></label><input data-k="shortcut" value="${esc(d.shortcut)}" placeholder="ej: hola"></div>
        <div class="field"><label>Después de enviar, poner etiqueta</label><select data-k="afterLabel"><option value="">Ninguna</option>${S().labels.map((l) => `<option value="${l.id}" ${d.afterLabel === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></div></div>
      </div><div class="mf"><button class="btn gray" data-c>Cancelar</button><button class="btn" data-save>Guardar</button></div>`;
    };
    draw();
    const setFile = async (f) => {
      if (!f) return;
      if (f.size > 40 * 1024 * 1024) return toast('El archivo es muy grande (máx. 40 MB)');
      d._media = { name: f.name, mime: f.type, dataUrl: await IZ.fileToDataUrl(f), _new: true };
      if (!d.name) d.name = f.name.replace(/\.[^.]+$/, '');
      draw();
    };
    m.oninput = (e) => {
      const t = e.target;
      if (t.dataset.k) d[t.dataset.k] = t.value;
      if (t.dataset.ws !== undefined) d.items[+t.dataset.ws].secs = Math.max(0, +t.value || 0);
    };
    m.onchange = (e) => { if (e.target.matches('[data-fi]')) setFile(e.target.files[0]); if (e.target.dataset.k === 'afterLabel') d.afterLabel = e.target.value; };
    m.onclick = async (e) => {
      const t = e.target.closest('button,[data-pick]');
      if (!t) return;
      if (t.matches('[data-c]')) return closeModal();
      if (t.dataset.var !== undefined) {
        const ta = m.querySelector('[data-k="text"]');
        const s = ta.selectionStart ?? ta.value.length;
        ta.value = ta.value.slice(0, s) + t.dataset.var + ta.value.slice(ta.selectionEnd ?? s);
        d.text = ta.value; ta.focus(); return;
      }
      if (t.matches('[data-file]')) return m.querySelector('[data-fi]').click();
      if (t.matches('[data-clear]')) { d._media = null; return draw(); }
      if (t.matches('[data-addr]')) { picker = !picker; return draw(); }
      if (t.matches('[data-addw]')) { d.items.push({ type: 'wait', secs: 3 }); return draw(); }
      if (t.dataset.pick) { d.items.push({ type: 'reply', replyId: t.dataset.pick }); picker = false; return draw(); }
      if (t.dataset.rm !== undefined) { d.items.splice(+t.dataset.rm, 1); return draw(); }
      if (t.matches('[data-rec]')) {
        if (rec) return rec.mr.stop();
        let stream;
        try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (err) {
          return toast(/denied|NotAllowed|permission/i.test(err.name + err.message)
            ? 'Chrome bloqueó el micrófono en Instagram: tocá el candado 🔒 a la izquierda de la dirección → Micrófono → Permitir, y recargá. O usá “Elegir archivo”.'
            : 'No se pudo usar el micrófono: ' + err.message, 8000);
        }
        const mr = new MediaRecorder(stream);
        const chunks = [];
        mr.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
        mr.onstop = async () => {
          stream.getTracks().forEach((x) => x.stop());
          const was = rec; rec = null;
          if (was && !was.cancel) { const b = new Blob(chunks, { type: mr.mimeType }); d._media = { name: 'grabacion.webm', mime: b.type, dataUrl: await IZ.fileToDataUrl(b), _new: true }; }
          if (ov.contains(m)) draw();
        };
        rec = { mr }; mr.start(); return draw();
      }
      if (t.matches('[data-save]')) {
        if (rec) return toast('Detené la grabación primero');
        if (!d.name.trim()) return toast('Ponele un nombre');
        if (d.type === 'text' && !d.text.trim()) return toast('Escribí el mensaje');
        if ((d.type === 'audio' || d.type === 'image') && !d._media) return toast('Falta el archivo');
        if (d.type === 'sequence' && !d.items.some((x) => x.type === 'reply')) return toast('Agregá al menos una respuesta');
        const sc = (d.shortcut || '').trim().replace(/^;+/, '').replace(/\s+/g, '');
        if (sc && S().replies.some((r) => r.shortcut === sc && r.id !== d.id)) return toast(`El atajo ;${sc} ya existe`);
        const { _media, ...clean } = d;
        clean.shortcut = sc;
        clean.name = d.name.trim();
        if (_media && _media._new) {
          const { _new, ...mm } = _media;
          const old = reply && reply.mediaId;
          clean.mediaId = (await IZ.saveMedia({ ...mm, id: undefined })).id;
          if (old) await IZ.deleteMedia(old);
        }
        if (!clean.id) { clean.id = IZ.uid(); clean.uses = 0; }
        const replies = reply ? S().replies.map((r) => (r.id === clean.id ? clean : r)) : [...S().replies, clean];
        await app.save({ replies });
        closeModal();
        toast('Respuesta guardada ✅');
      }
    };
  }

  // ================= copia de seguridad y diagnóstico =================
  async function exportBackup() {
    const all = await chrome.storage.local.get(null);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'instazaa', version: 1, data: all })], { type: 'application/json' }));
    a.download = `Instazaa-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    app.status('✅ Copia de seguridad descargada', 'ok');
  }
  async function importBackup(f) {
    try { await restore(await IZ.backup.readJsonFile(f)); } catch (err) { app.status('⚠️ ' + err.message, 'err'); }
    body.querySelector('[data-imp]') && (body.querySelector('[data-imp]').value = '');
  }
  const pickCancelled = (err) => err && (err.name === 'AbortError' || /aborted|cancel/i.test(err.message || ''));
  const pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  async function folderBackup() {
    // El selector de carpeta tiene que abrirse directo desde el clic.
    const p = IZ.backup.pickAndSave();
    try {
      const r = await p;
      await app.saveSettings({ lastBackup: Date.now() });
      app.status(`✅ Backup guardado en “${r.folder}”: ${pl(r.replies, 'respuesta', 'respuestas')}, ${pl(r.audios, 'audio', 'audios')} y ${pl(r.imagenes, 'imagen', 'imágenes')}`, 'ok');
    } catch (err) {
      if (pickCancelled(err)) return;
      app.status('⚠️ No se pudo guardar: ' + (err.name === 'NotAllowedError' ? 'no diste permiso para escribir en esa carpeta' : err.message), 'err');
    }
  }
  async function folderRestore() {
    const p = IZ.backup.pickAndRead();
    try { await restore(await p); } catch (err) { if (!pickCancelled(err)) app.status('⚠️ ' + err.message, 'err'); }
  }
  async function restore({ data, missing, createdAt }) {
    const n = (data.replies || []).length;
    const when = createdAt ? ` del ${new Date(createdAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}` : '';
    if (!confirm(`Backup${when} con ${n} respuestas.\n\nEsto reemplaza todo lo que tenés ahora en Instazaa. ¿Continuar?`)) return;
    await chrome.storage.local.clear();
    await chrome.storage.local.set(data);
    await IZ.track.load();
    if (missing.length) app.status(`⚠️ Backup cargado, pero faltan ${missing.length} archivos: ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}`, 'err');
    else app.status(`✅ Backup cargado: ${n} respuestas`, 'ok');
  }
  async function copyDiag() {
    const box = ig.composeBox();
    const area = box && ig.composeArea(box);
    const rows = ig.listRows();
    const d = {
      url: location.pathname.replace(/\/t\/[^/]+/, '/t/…'), ua: navigator.userAgent.slice(0, 80), version: chrome.runtime.getManifest().version,
      caja: !!box, cajaTipo: box ? box.tagName + ' ' + (box.getAttribute('aria-label') || '') : null,
      microfono: !!(area && ig.findMic(area)), microfonoEtiqueta: area && ig.findMic(area) ? (ig.findMic(area).getAttribute('aria-label') || (ig.findMic(area).querySelector('svg[aria-label]') || { getAttribute: () => '' }).getAttribute('aria-label') || '(sin etiqueta)') : null,
      ultimoErrorAudio: IZ.lastVoiceError || null, permisoMic: await navigator.permissions.query({ name: 'microphone' }).then((p) => p.state).catch(() => '?'), fotoInput: !!(ig.conversationColumn() && ig.conversationColumn().querySelector('input[type=file]')),
      botones: area ? [...area.querySelectorAll('[aria-label],svg[aria-label]')].map((e) => e.getAttribute('aria-label')).filter(Boolean).slice(0, 15) : [],
      chat: ig.chatInfo() ? { nombre: !!ig.chatInfo().name, usuario: !!ig.chatInfo().username } : null,
      bandeja: !!ig.inboxColumn(), filas: rows.length,
      muestras: rows.slice(0, 8).map((r, i) => ({ fila: i + 1, vistaPrevia: r.preview.replace(/[\p{L}]/gu, (c, k) => (k < 18 ? c : '•')).slice(0, 40), hace: r.ago, mio: r.mine, sinLeer: r.unread, link: !!r.href }))
    };
    const txt = JSON.stringify(d, null, 1);
    try { await navigator.clipboard.writeText(txt); app.status('📋 Diagnóstico copiado: pegámelo en el chat', 'ok'); }
    catch (_) { modal(`<h3>Diagnóstico</h3><div class="mb"><textarea style="min-height:300px">${esc(txt)}</textarea></div><div class="mf"><button class="btn" onclick="">Cerrar</button></div>`).onclick = (e) => { if (e.target.closest('.btn')) closeModal(); }; }
  }

  // ================= arranque =================
  async function boot() {
    app.state = await IZ.getAll();
    placeLauncher();
    await IZ.track.load();
    IZ.onChange(async () => {
      app.state = await IZ.getAll();
      const a = root.activeElement;
      if (!(a && body.contains(a) && a.matches('input,textarea,select'))) render();
      renderBar(); renderLabelBtn(); if (lopen) renderLabelMenu();
    });
    const tick = () => {
      try {
        const rows = IZ.track.scan();
        paintList(rows);
        mountBar();
        mountLabelBtn();
        syncLauncher();
        const nw = S().settings.showWaiting ? IZ.track.waiting().length : 0;
        const cb = bar.querySelector('[data-b="panel"] .cnt');
        if ((cb ? +cb.textContent : 0) !== nw) renderBar();
      } catch (e) { console.warn('Instazaa', e); }
    };
    tick();
    setInterval(tick, 1500);
    setInterval(IZ.track.flush, 5000);
    setInterval(() => { if (app.open && (app.tab === 'chats' || app.tab === 'stats')) { const a = root.activeElement; if (!(a && a.matches && a.matches('input'))) render(); } }, 20000);
    let lastChat = null;
    setInterval(() => { const c = ig.chatInfo(); const n = c && c.name; if (n !== lastChat) { lastChat = n; lopen = false; renderLabelMenu(); renderLabelBtn(); app.resetBar(); } }, 800);
    window.addEventListener('beforeunload', () => IZ.track.flush());
  }
  boot();
})();
