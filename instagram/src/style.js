// Estilos de Instazaa (estilo Instagram oscuro). Van dentro de Shadow DOM.
globalThis.IZ.CSS = `
:host { all: initial; }
* { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
.iz {
  --bg: #000; --bg2: #121212; --bg3: #262626; --line: #262626; --line2: #363636;
  --fg: #f5f5f5; --muted: #a8a8a8; --muted2: #737373;
  --blue: #0095f6; --blue2: #1877f2; --red: #ed4956; --yellow: #ffc83d; --green: #2ecc71;
  --grad: linear-gradient(45deg, #feda75, #fa7e1e 25%, #d62976 50%, #962fbf 75%, #4f5bd5);
  color: var(--fg); font-size: 14px; line-height: 1.4;
}
button { font: inherit; color: inherit; }
svg { display: block; flex: none; }
input, textarea, select { font: inherit; font-size: 14px; color: var(--fg); background: var(--bg3); border: 1px solid transparent; border-radius: 10px; padding: 9px 12px; outline: none; width: 100%; }
input::placeholder, textarea::placeholder { color: var(--muted2); }
input:focus, textarea:focus, select:focus { border-color: var(--line2); }
textarea { resize: vertical; min-height: 80px; }
.scroll::-webkit-scrollbar { width: 8px; } .scroll::-webkit-scrollbar-thumb { background: var(--line2); border-radius: 8px; }

.btn { border: 0; border-radius: 8px; padding: 8px 16px; cursor: pointer; font-weight: 600; font-size: 14px; background: var(--blue); color: #fff; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
.btn:hover { background: var(--blue2); }
.btn:disabled { opacity: .4; cursor: default; }
.btn.gray { background: var(--bg3); color: var(--fg); }
.btn.gray:hover { background: var(--line2); }
.btn.danger { background: transparent; color: var(--red); border: 1px solid var(--line2); }
.btn.grad { background: var(--grad); }
.btn.sm { padding: 5px 10px; font-size: 13px; }
.ib { background: transparent; border: 0; cursor: pointer; color: var(--fg); padding: 6px; border-radius: 50%; display: inline-grid; place-items: center; }
.ib:hover { background: var(--bg3); }

/* lanzador y panel */
.launcher { position: fixed; right: 24px; bottom: 24px; z-index: 2147482990; width: 52px; height: 52px; border-radius: 50%; border: 0; background: var(--grad); color: #fff; cursor: pointer; box-shadow: 0 6px 20px rgba(0,0,0,.45); display: grid; place-items: center; touch-action: none; cursor: grab; }
.launcher .cnt { position: absolute; top: -2px; right: -2px; }
.launcher[hidden] { display: none; }
.cnt { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--red); color: #fff; font-size: 11px; font-weight: 700; display: grid; place-items: center; }
.cnt.y { background: var(--yellow); color: #000; }
.panel { position: fixed; top: 0; right: 0; bottom: 0; width: 380px; z-index: 2147482995; background: var(--bg); border-left: 1px solid var(--line); display: flex; flex-direction: column; box-shadow: -10px 0 30px rgba(0,0,0,.5); }
.panel[hidden] { display: none; }
.ph { display: flex; align-items: center; gap: 8px; padding: 16px 14px 10px 18px; }
.ph h2 { margin: 0; font-size: 20px; font-weight: 700; flex: 1; display: flex; align-items: center; gap: 10px; }
.logo { width: 28px; height: 28px; border-radius: 8px; background: var(--grad); display: grid; place-items: center; color: #fff; }
.tabs { display: flex; border-bottom: 1px solid var(--line); padding: 0 6px; }
.tabs button { flex: 1; background: none; border: 0; padding: 12px 4px; cursor: pointer; color: var(--muted); font-weight: 600; font-size: 13.5px; border-bottom: 1px solid transparent; margin-bottom: -1px; }
.tabs button.on { color: var(--fg); border-bottom-color: var(--fg); }
.pb { flex: 1; overflow-y: auto; padding: 12px 16px 20px; }
.status { border-top: 1px solid var(--line); padding: 9px 16px; font-size: 13px; color: var(--muted); min-height: 36px; }
.status:empty { display: none; }
.status.err { color: var(--red); } .status.ok { color: var(--green); }
.hint { color: var(--muted); font-size: 13px; margin: 6px 0 12px; }
.sec { font-size: 12px; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: .4px; margin: 18px 0 8px; }
.kbd { font-family: ui-monospace, monospace; background: var(--bg3); border-radius: 4px; padding: 0 5px; font-size: 12px; }
.row { display: flex; gap: 8px; align-items: center; }
.grow { flex: 1; min-width: 0; }
.empty { color: var(--muted); text-align: center; padding: 26px 8px; line-height: 1.6; }

/* respuestas */
.rcard { display: flex; gap: 12px; align-items: center; padding: 10px 8px; border-radius: 12px; cursor: pointer; position: relative; }
.rcard:hover { background: var(--bg2); }
.ticon { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; flex: none; }
.rcard .nm { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rcard .pv { color: var(--muted); font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rcard .acts { display: none; gap: 2px; }
.rcard:hover .acts { display: flex; }
.rcard.busy { opacity: .5; }
.rcard .grip { color: var(--muted); cursor: grab; touch-action: none; display: grid; place-items: center; margin: 0 -6px 0 -4px; padding: 6px 2px; opacity: .6; }
.rcard:hover .grip { opacity: 1; }
.rcard .grip:active { cursor: grabbing; }
.rcard.dragging { opacity: .4; }
.rcard.drop-before { box-shadow: 0 -3px 0 0 var(--blue); }
.rcard.drop-after { box-shadow: 0 3px 0 0 var(--blue); }
.flip { display: inline-flex; transform: rotate(180deg); }
.lchip { display: inline-flex; align-items: center; gap: 4px; border-radius: 10px; padding: 0 8px; font-size: 11px; font-weight: 700; line-height: 18px; white-space: nowrap; }
.item { background: var(--bg2); border-radius: 12px; padding: 12px 14px; margin-bottom: 8px; }
.item .t { font-weight: 600; }
.item .m { color: var(--muted); font-size: 13px; margin-top: 2px; }
.tiles { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }
.tile { background: var(--bg2); border-radius: 12px; padding: 12px; text-align: center; }
.tile b { display: block; font-size: 26px; font-weight: 800; margin-top: 2px; }
.tile span { color: var(--muted); font-size: 12px; }
.seg { display: flex; background: var(--bg3); border-radius: 10px; padding: 3px; gap: 3px; }
.seg button { flex: 1; border: 0; background: transparent; padding: 6px 8px; border-radius: 8px; cursor: pointer; color: var(--muted); font-weight: 600; }
.seg button.on { background: var(--fg); color: #000; }
.sw { display: flex; align-items: center; gap: 12px; padding: 9px 0; cursor: pointer; user-select: none; }
.sw .tx { flex: 1; }
.sw .tr { width: 40px; height: 24px; border-radius: 12px; background: var(--line2); position: relative; flex: none; transition: background .15s; }
.sw .tr::after { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: left .15s; }
.sw.on .tr { background: var(--blue); }
.sw.on .tr::after { left: 19px; }
.field { margin-bottom: 14px; }
.field > label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 6px; }
.field > label .opt { font-weight: 400; color: var(--muted); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.vchip { background: var(--bg3); border: 0; border-radius: 14px; padding: 4px 10px; font-size: 12px; cursor: pointer; color: var(--fg); }
.vchip:hover { background: var(--line2); }

/* modal */
.ov { position: fixed; inset: 0; z-index: 2147483100; background: rgba(0,0,0,.65); display: grid; place-items: center; padding: 20px; }
.ov[hidden] { display: none; }
.modal { background: var(--bg3); border-radius: 14px; width: min(520px, 100%); max-height: calc(100vh - 40px); display: flex; flex-direction: column; overflow: hidden; }
.modal h3 { margin: 0; padding: 14px; text-align: center; font-size: 16px; font-weight: 700; border-bottom: 1px solid var(--line2); }
.modal .mb { overflow-y: auto; padding: 16px; flex: 1; }
.modal .mf { display: flex; gap: 8px; justify-content: flex-end; padding: 12px 16px; border-top: 1px solid var(--line2); }
.modal input, .modal textarea, .modal select { background: var(--bg2); }
.types { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.tbtn { background: var(--bg2); border: 0; border-radius: 12px; padding: 16px 10px; cursor: pointer; display: flex; flex-direction: column; align-items: center; gap: 8px; font-weight: 600; color: var(--fg); }
.tbtn:hover { background: #1c1c1c; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.big { border: 1px dashed var(--line2); border-radius: 12px; padding: 16px 8px; text-align: center; cursor: pointer; background: transparent; display: flex; flex-direction: column; align-items: center; gap: 6px; font-weight: 600; color: var(--fg); }
.big:hover { background: var(--bg2); }
.big.rec { border-color: var(--red); color: var(--red); }
.big small { color: var(--muted); font-weight: 400; }
.preview { display: flex; align-items: center; gap: 10px; background: var(--bg2); border-radius: 12px; padding: 10px; }
.preview audio { flex: 1; height: 36px; }
.preview img { max-height: 120px; max-width: 200px; border-radius: 8px; }
.seqi { display: flex; align-items: center; gap: 8px; background: var(--bg2); border-radius: 10px; padding: 8px 10px; margin-bottom: 6px; }
.seqi .n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.seqi input { width: 64px; padding: 4px 6px; }
.picker { max-height: 220px; overflow: auto; background: var(--bg2); border-radius: 10px; margin-top: 6px; }
.picker .pi { padding: 8px 10px; cursor: pointer; display: flex; gap: 8px; align-items: center; }
.picker .pi:hover { background: var(--bg3); }

/* barra de respuestas */
.cbar { display: flex; align-items: center; gap: 8px; padding: 8px 16px; background: var(--bg); overflow: hidden; }
.circle { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; flex: none; border: 0; cursor: pointer; background: var(--grad); color: #fff; padding: 0; }
.circle.gray { background: var(--bg3); color: var(--fg); }
.chiprow { display: flex; gap: 8px; overflow-x: auto; flex: 1; min-width: 0; scrollbar-width: none; }
.chiprow::-webkit-scrollbar { display: none; }
.chip { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; border: 0; border-radius: 16px; padding: 6px 12px; cursor: pointer; background: var(--bg3); color: var(--fg); font-size: 13px; font-weight: 600; flex: none; }
.chip:hover { background: var(--line2); }
.chip.busy { opacity: .5; }
.jobs { display: flex; gap: 6px; flex: 0 1 auto; max-width: 55%; overflow-x: auto; scrollbar-width: none; }
.jobs:empty { display: none; }
.jobchip { background: rgba(237,73,86,.18); color: #ff8a94; }
.jobchip b { color: #fff; }
.jobchip b:empty { display: none; }
.jobchip .x { display: inline-grid; place-items: center; width: 16px; height: 16px; border-radius: 50%; background: rgba(237,73,86,.5); color: #fff; }
.spin { width: 10px; height: 10px; border-radius: 50%; border: 2px solid rgba(255,138,148,.35); border-top-color: #ff8a94; animation: izspin .8s linear infinite; }
@keyframes izspin { to { transform: rotate(360deg); } }

/* popups */
.pop, .menu2 { position: fixed; z-index: 2147483050; background: var(--bg3); border-radius: 12px; box-shadow: 0 10px 30px rgba(0,0,0,.6); padding: 6px; }
.pop { max-height: 300px; overflow-y: auto; min-width: 320px; }
.pop[hidden], .menu2[hidden] { display: none; }
.pop .it, .lr { padding: 8px 10px; border-radius: 8px; cursor: pointer; display: flex; gap: 10px; align-items: center; }
.pop .it.on, .pop .it:hover, .lr:hover { background: var(--line2); }
.pop .hd2, .menu2 .hd2 { color: var(--muted); font-size: 12px; padding: 6px 10px; }
.lr .c { width: 14px; height: 14px; border-radius: 50%; flex: none; }
.lr .n { flex: 1; }
.lr .ck { width: 18px; height: 18px; border-radius: 5px; border: 1.5px solid var(--muted); display: grid; place-items: center; color: #fff; }
.lr.on .ck { background: var(--blue); border-color: var(--blue); }
.toast { position: fixed; left: 50%; bottom: 110px; transform: translateX(-50%); z-index: 2147483200; background: var(--bg3); color: var(--fg); padding: 10px 16px; border-radius: 10px; font-weight: 600; box-shadow: 0 6px 20px rgba(0,0,0,.5); }
`;
