/* tablas.js · NUMMEROS (mismo archivo en el Panel `NUMMEROS_CRM/tablas.js` y en CONTROL `js/tablas.js`: si se cambia uno, copiar al otro)
   Todas las tablas del Panel: títulos oscuros (color de la barra de menú) y, como en Google Sheets,
   botón ▾ en cada título para ordenar A→Z / Z→A y filtrar por valores. Clic en el título = ordenar.
   Funciona solo: vigila la página y mejora cada tabla nueva (las vistas se vuelven a dibujar seguido).
   El orden y los filtros se recuerdan por tabla mientras la página está abierta.
   Para que una tabla NO tenga esto: <table data-tbl-no>. Las que ya traen su propio orden (Riders,
   Recepción → Lista, Facturas pendientes) solo reciben el filtro. */
(function () {
  "use strict";
  const css = `
  table:not(.rid-tabla) > thead > tr:not(.cn-grupos) > th{background:#0B2B26 !important;color:#fff !important;border-bottom:1px solid #051F20 !important}
  table:not(.rid-tabla) > thead > tr > th a{color:#DAF1DE}
  html.dark table:not(.rid-tabla) > thead > tr:not(.cn-grupos) > th,:root[data-theme="oscuro"] table:not(.rid-tabla) > thead > tr:not(.cn-grupos) > th{background:#051F20 !important}
  th.tf-th{cursor:pointer;user-select:none;white-space:nowrap}
  th.tf-th:hover{background:#163832 !important}
  .tf-btn{display:inline-flex;align-items:center;justify-content:center;margin-left:6px;width:18px;height:18px;border-radius:5px;border:1px solid rgba(218,241,222,.35);background:transparent;color:#DAF1DE;font-size:10px;line-height:1;cursor:pointer;padding:0;vertical-align:middle}
  .tf-btn:hover{background:#235347}
  .tf-btn.on{background:#8EB69B;color:#051F20;border-color:#8EB69B}
  .tf-dir{margin-left:4px;color:#8EB69B;font-size:11px}
  .tf-menu{position:fixed;z-index:10000;width:270px;max-width:94vw;background:var(--panel,#fff);color:var(--txt,#111);border:1px solid var(--line,#ccd);border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.28);padding:10px;font-size:13px;text-transform:none;letter-spacing:0;font-weight:400}
  .tf-menu button.tf-op{display:block;width:100%;text-align:left;background:transparent;border:0;padding:7px 8px;border-radius:7px;color:inherit;cursor:pointer;font-size:13px}
  .tf-menu button.tf-op:hover{background:var(--panel2,#eef)}
  .tf-menu .tf-t{font-weight:700;margin:8px 4px 6px;font-size:12px;color:var(--muted,#667)}
  .tf-menu input.tf-q{width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid var(--line,#ccd);border-radius:7px;font-size:13px;background:var(--panel,#fff);color:inherit}
  .tf-menu .tf-ls{max-height:230px;overflow:auto;border:1px solid var(--line,#ccd);border-radius:7px;margin:6px 0;padding:4px 0}
  .tf-menu .tf-ls label{display:flex;gap:7px;align-items:flex-start;padding:4px 8px;cursor:pointer;margin:0;font-weight:400;font-size:13px;color:inherit}
  .tf-menu .tf-ls label:hover{background:var(--panel2,#eef)}
  .tf-menu .tf-ls small{margin-left:auto;color:var(--muted,#667)}
  .tf-menu .tf-lk{display:flex;gap:12px;font-size:12px;margin:6px 2px}
  .tf-menu .tf-lk a{color:#235347;cursor:pointer;text-decoration:underline}
  html.dark .tf-menu .tf-lk a{color:#8EB69B}
  .tf-menu .tf-pie{display:flex;gap:8px;justify-content:flex-end;margin-top:6px}
  .tf-menu .tf-pie button{padding:6px 12px;border-radius:8px;border:1px solid var(--line,#ccd);background:var(--panel2,#eef);color:inherit;cursor:pointer;font-size:13px}
  .tf-menu .tf-pie button.ok{background:#235347;border-color:#235347;color:#fff}`;
  const st = document.createElement("style"); st.id = "tablas-css"; st.textContent = css;
  (document.head || document.documentElement).appendChild(st);

  const ESTADO = new Map();          // clave de la tabla → { col, dir, filt: { idx: [valores ocultos] } }
  const norm = s => String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  const VACIO = "(Vacías)";

  // Texto de una celda (sin los botones que agrega el sistema, como 👁 o 🔗)
  function txt(c) {
    if (!c) return "";
    if (c.dataset && c.dataset.v != null) return norm(c.dataset.v);
    const f = c.querySelector("select,input:not([type=checkbox]):not([type=radio]),textarea");
    if (f && !norm(c.textContent)) return norm(f.tagName === "SELECT" ? (f.options[f.selectedIndex] || {}).text : f.value);
    const k = c.cloneNode(true); k.querySelectorAll("button,script,style,.fi-ojo").forEach(x => x.remove());
    return norm(k.textContent);
  }
  // Valor para ordenar: fechas y números se ordenan como tales
  function clave(t) {
    let m;
    if ((m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return +(m[3] + m[2].padStart(2, "0") + m[1].padStart(2, "0"));
    if ((m = t.match(/^(\d{4})-(\d{2})-(\d{2})/))) return +(m[1] + m[2] + m[3]);
    let y = t.replace(/^(bs\.?|\$|usd)\s*/i, "").replace(/\s/g, "").replace(/%$/, "");
    if (!/^-?[\d.,]+$/.test(y) || !/\d/.test(y)) return null;
    const lc = y.lastIndexOf(","), lp = y.lastIndexOf(".");
    if (lc > -1 && lp > -1) y = lc > lp ? y.replace(/\./g, "").replace(",", ".") : y.replace(/,/g, "");
    else if (lc > -1) y = /^-?\d{1,3}(,\d{3})+$/.test(y) ? y.replace(/,/g, "") : y.replace(",", ".");
    else if (lp > -1 && /^-?\d{1,3}(\.\d{3})+$/.test(y)) y = y.replace(/\./g, "");
    const v = parseFloat(y); return isNaN(v) ? null : v;
  }
  function comparar(a, b) {
    if (a === b) return 0; if (!a) return 1; if (!b) return -1;
    const x = clave(a), y = clave(b);
    if (x != null && y != null) return x - y;
    return a.localeCompare(b, "es", { numeric: true, sensitivity: "base" });
  }

  function cabecera(t) {   // la última fila de títulos (si hay una fila de grupos arriba, se usa la de abajo)
    const h = t.tHead; if (!h || !h.rows.length) return null;
    const r = h.rows[h.rows.length - 1]; if (!r.cells.length || [...r.cells].some(c => (c.colSpan || 1) > 1)) return null;
    return r;
  }
  function filasDe(t, n) {   // filas de datos: mismo número de celdas que los títulos
    const out = [];
    [...t.tBodies].forEach(tb => [...tb.rows].forEach(r => { if (r.cells.length === n && ![...r.cells].some(c => (c.colSpan || 1) > 1)) out.push(r); }));
    return out;
  }
  function sePuedeOrdenar(t, n) {
    if (t._tfPropia || t.tBodies.length !== 1) return false;
    const rows = [...t.tBodies[0].rows]; const ok = rows.filter(r => r.cells.length === n && ![...r.cells].some(c => (c.colSpan || 1) > 1));
    return ok.length >= 2 && ok.length === rows.length;
  }

  function aplicar(t) {
    const e = ESTADO.get(t._tfKey) || {}, hr = cabecera(t); if (!hr) return;
    const n = hr.cells.length, filt = e.filt || {};
    hr.querySelectorAll(".tf-btn").forEach(b => b.classList.toggle("on", !!(filt[b.dataset.i] && filt[b.dataset.i].length)));
    hr.querySelectorAll(".tf-dir").forEach(s => s.remove());
    if (e.col != null && sePuedeOrdenar(t, n)) {
      const tb = t.tBodies[0], rows = [...tb.rows];
      const k = new Map(rows.map(r => [r, txt(r.cells[e.col])]));
      rows.sort((a, b) => e.dir * comparar(k.get(a), k.get(b)));
      if (rows.some((r, j) => r !== tb.rows[j])) rows.forEach(r => tb.appendChild(r));
      const th = hr.cells[e.col]; if (th) { const s = document.createElement("span"); s.className = "tf-dir"; s.textContent = e.dir > 0 ? "▲" : "▼"; th.insertBefore(s, th.querySelector(".tf-btn")); }
    }
    filasDe(t, n).forEach(r => {
      const oc = Object.keys(filt).some(i => filt[i] && filt[i].length && filt[i].indexOf(txt(r.cells[i]) || VACIO) >= 0);
      if (oc) { if (r.style.display !== "none") { r.style.display = "none"; r.dataset.tfOc = "1"; } }
      else if (r.dataset.tfOc) { r.style.display = ""; delete r.dataset.tfOc; }
    });
    t._tfN = t.rows.length;
  }

  function mejorar(t) {
    t._tfHecha = true;
    if (t.hasAttribute("data-tbl-no") || t.classList.contains("rid-tabla") || t.closest(".tf-menu")) return;
    const hr = cabecera(t); if (!hr) return;
    const n = hr.cells.length;
    if (t.querySelector("td[rowspan]:not([rowspan='1']),th[rowspan]:not([rowspan='1'])")) return;
    if (filasDe(t, n).length < 2) { t._tfHecha = false; return; }   // se vuelve a mirar cuando tenga datos
    t._tfPropia = !!hr.querySelector("th[data-ord],th[data-yford],th.th-ord,th.ord");
    const cont = t.closest("[id]"), mismas = cont ? [...cont.querySelectorAll("table")] : [t];
    t._tfKey = (cont ? cont.id : "doc") + "#" + mismas.indexOf(t) + "#" + [...hr.cells].map(c => norm(c.textContent)).join("|");
    [...hr.cells].forEach((th, i) => {
      if (!norm(th.textContent) || th.querySelector("input,select")) return;
      const b = document.createElement("button"); b.type = "button"; b.className = "tf-btn"; b.dataset.i = i; b.title = "Ordenar y filtrar"; b.textContent = "▾";
      b.addEventListener("click", ev => { ev.stopPropagation(); ev.preventDefault(); menu(t, i, b); });
      th.appendChild(b);
      if (!t._tfPropia) {
        th.classList.add("tf-th"); th.title = "Clic para ordenar A→Z / Z→A";
        th.addEventListener("click", ev => {
          if (ev.target.closest("input,button,a,select,label,textarea")) return;
          const e = ESTADO.get(t._tfKey) || {}; e.dir = e.col === i ? -e.dir : 1; e.col = i; ESTADO.set(t._tfKey, e); aplicar(t);
        });
      }
    });
    aplicar(t);
  }

  let abierto = null;
  function cerrar() { if (abierto) { abierto.remove(); abierto = null; document.removeEventListener("mousedown", fuera, true); document.removeEventListener("keydown", esc, true); } }
  function fuera(ev) { if (abierto && !abierto.contains(ev.target)) cerrar(); }
  function esc(ev) { if (ev.key === "Escape") { ev.stopPropagation(); cerrar(); } }

  function menu(t, i, btn) {
    cerrar();
    const hr = cabecera(t), n = hr.cells.length, e = ESTADO.get(t._tfKey) || {}; e.filt = e.filt || {};
    const cuenta = {}; filasDe(t, n).forEach(r => { const v = txt(r.cells[i]) || VACIO; cuenta[v] = (cuenta[v] || 0) + 1; });
    const vals = Object.keys(cuenta).sort(comparar);
    const ocultos = new Set(e.filt[i] || []);
    const ordenable = sePuedeOrdenar(t, n);
    const m = document.createElement("div"); m.className = "tf-menu";
    const esc_ = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const hayFiltros = Object.keys(e.filt).some(k => e.filt[k] && e.filt[k].length);
    m.innerHTML = (ordenable ? `<button class="tf-op" data-o="1">↑ Ordenar A → Z</button><button class="tf-op" data-o="-1">↓ Ordenar Z → A</button>` : (t._tfPropia ? `<div class="tf-t" style="margin-top:0">Para ordenar, toca el título.</div>` : "")) +
      `<div class="tf-t">Filtrar por valores · ${esc_(norm(hr.cells[i].textContent).replace(/[▾▲▼]/g, ""))}</div>
      <input class="tf-q" placeholder="Buscar valor…">
      <div class="tf-lk"><a data-a="todo">Seleccionar todo</a><a data-a="nada">Borrar</a>${hayFiltros ? `<a data-a="quitar" style="margin-left:auto">Quitar todos los filtros</a>` : ""}</div>
      <div class="tf-ls"></div>
      <div class="tf-pie"><button data-a="cancel">Cancelar</button><button class="ok" data-a="ok">Aceptar</button></div>`;
    const ls = m.querySelector(".tf-ls"), q = m.querySelector(".tf-q");
    const pintar = () => {
      const f = norm(q.value).toLowerCase();
      const vis = vals.filter(v => !f || v.toLowerCase().indexOf(f) >= 0).slice(0, 600);
      ls.innerHTML = vis.map(v => `<label><input type="checkbox" data-v="${esc_(v)}" ${ocultos.has(v) ? "" : "checked"}><span>${esc_(v.length > 70 ? v.slice(0, 70) + "…" : v)}</span><small>${cuenta[v]}</small></label>`).join("") || `<div style="padding:6px 8px;color:var(--muted,#667)">Sin coincidencias</div>`;
      ls.querySelectorAll("input").forEach(c => c.onchange = () => { c.checked ? ocultos.delete(c.dataset.v) : ocultos.add(c.dataset.v); });
    };
    q.oninput = pintar; pintar();
    m.addEventListener("click", ev => {
      const o = ev.target.closest("[data-o]"), a = ev.target.closest("[data-a]");
      if (o) { e.col = i; e.dir = Number(o.dataset.o); ESTADO.set(t._tfKey, e); aplicar(t); cerrar(); return; }
      if (!a) return;
      const f = norm(q.value).toLowerCase(), enVista = vals.filter(v => !f || v.toLowerCase().indexOf(f) >= 0);
      if (a.dataset.a === "todo") { enVista.forEach(v => ocultos.delete(v)); pintar(); }
      else if (a.dataset.a === "nada") { enVista.forEach(v => ocultos.add(v)); pintar(); }
      else if (a.dataset.a === "cancel") cerrar();
      else if (a.dataset.a === "quitar") { e.filt = {}; ESTADO.set(t._tfKey, e); aplicar(t); cerrar(); }
      else if (a.dataset.a === "ok") {
        // Si escribió algo en «Buscar» y no tocó casillas, como Sheets: quedan solo los que coinciden
        if (f && ocultos.size === (e.filt[i] || []).length) vals.forEach(v => { if (v.toLowerCase().indexOf(f) < 0) ocultos.add(v); });
        e.filt[i] = [...ocultos]; ESTADO.set(t._tfKey, e); aplicar(t); cerrar();
      }
    });
    q.addEventListener("keydown", ev => { if (ev.key === "Enter") { ev.preventDefault(); m.querySelector('[data-a="ok"]').click(); } });
    document.body.appendChild(m); abierto = m;
    const r = btn.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px";
    m.style.top = (r.bottom + 6 + h > innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + "px";
    setTimeout(() => { document.addEventListener("mousedown", fuera, true); document.addEventListener("keydown", esc, true); q.focus(); }, 0);
  }

  function revisar() {
    document.querySelectorAll("table").forEach(t => {
      if (!t._tfHecha) mejorar(t);
      else if (t._tfKey && t._tfN !== t.rows.length) aplicar(t);   // le agregaron o quitaron filas
    });
  }
  // Se corre apenas cambia la página (antes de que se vea), así no parpadea el orden. Nuestros propios cambios
  // vuelven a llamar al observador, pero no encuentran nada nuevo que hacer.
  const obs = new MutationObserver(() => { try { revisar(); } catch (e) { console.warn("tablas.js", e); } });
  function iniciar() { revisar(); obs.observe(document.body, { childList: true, subtree: true }); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
  window.TablasNummeros = { revisar };
})();
