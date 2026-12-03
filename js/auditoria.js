/* ══════════════════════════════════════════════════════════
   CONTROL · NUMMEROS — Extracto de auditoría
   Auditoría nos pasa un Excel del banco de MILTHAGOR («PAGOS RIDERS NOV-26»):
   FECHA · NRO. TRANSAC. · DESCRIPCIÓN («Pago a Proveedores - Nro. 5,BANCO FIE
   Nombre Apellido Cta. 123») · DÉBITO. No trae ID, semana ni estado: solo lo que
   salió del banco. Se cruza por importe + nombre (mín. 2 palabras) contra el
   historial de pagos, «Enviado a pagar» y pendientes, y muestra observaciones:
   enviados que ya salieron, fechas distintas, pagados que no figuran, filas del
   extracto sin pago en CONTROL y posibles pagos dobles.
   El cruce no escribe nada: cada corrección se confirma con un botón.
   ══════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var X = window.CTRL, D = X.D;
  var esc = X.esc, ic = X.ic, entero = X.entero, bs = X.bs;

  /* ── Lectura ── */
  function z2(n) { return (n < 10 ? '0' : '') + n; }
  function fechaDe(v) {
    if (typeof v === 'number' && v > 20000) return new Date(Date.UTC(1899, 11, 30) + v * 864e5).toISOString().slice(0, 10);
    if (v instanceof Date) return v.getFullYear() + '-' + z2(v.getMonth() + 1) + '-' + z2(v.getDate());
    var m = String(v || '').match(/^\s*(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/); if (m) return m[3] + '-' + z2(+m[2]) + '-' + z2(+m[1]);
    m = String(v || '').match(/^\s*(\d{4})-(\d{2})-(\d{2})/); return m ? m[1] + '-' + m[2] + '-' + m[3] : '';
  }
  /* «Nro. 5,BANCO FIE Naval Arias Erick Cta. 400» → banco, nombre y cuenta.
     El banco viene en MAYÚSCULAS y el nombre no: las primeras palabras en mayúsculas son el banco. */
  /* Bancos conocidos (algunos titulares vienen en MAYÚSCULAS y no se distinguen del banco) */
  var BANCOS = /^(BANCO (FIE|DE CREDITO|NACIONAL DE BOLIVIA( S\.A\.)?|MERCANTIL SANTA CRUZ|UNION|BISA|ECONOMICO|SOLIDARIO|FORTALEZA|GANADERO|PRODEM|PYME [A-Z]+)|COOPERATIVA (JESUS NAZARENO|SAN MARTIN|FATIMA|LA MERCED|SAN PEDRO|QUILLACOLLO))\s/;
  function leerDescripcion(t) {
    t = String(t || '').replace(/\s+/g, ' ').trim();
    // El banco corta las descripciones largas: entonces no hay cuenta (o queda «Cta.» suelto)
    var m = t.match(/Nro\.\s*\d+\s*[,\s]\s*(.+?)\s+(Nro\.\s*Cuenta|Cta\.)\s*(\d+)/i) || t.match(/Nro\.\s*\d+\s*[,\s]\s*(.+?)(?:\s+(Nro\.\s*Cuenta|Cta)\.?)?\s*()$/i);
    if (!m) return { banco: '', nombre: t.replace(/^.*?-\s*/, ''), cuenta: '' };
    m = [m[0], m[1], m[3]].concat(/Cuenta/i.test(m[2] || '') ? ['Banco Ganadero'] : []);
    if (m[3]) return { banco: m[3], nombre: m[1], cuenta: m[2] };
    var b = m[1].match(BANCOS);
    if (b && b[0].length < m[1].length) return { banco: b[0].trim(), nombre: m[1].slice(b[0].length).trim(), cuenta: m[2] };
    var ws = m[1].split(' '), i = 0;
    while (i < ws.length - 1 && ws[i] === ws[i].toUpperCase() && /[A-ZÑ.&]/.test(ws[i])) i++;
    var banco = ws.slice(0, i).join(' '), nombre = ws.slice(i).join(' ');
    if (!nombre || i === 0) { banco = ''; nombre = m[1]; }
    return { banco: banco, nombre: nombre, cuenta: m[2] };
  }
  function leerExtracto(hojas) {
    var filas = [];
    hojas.forEach(function (h) {
      var enc = h.enc.map(X.normal), c = function (re) { for (var i = 0; i < enc.length; i++) if (re.test(enc[i])) return i; return -1; };
      var k = { fecha: c(/^FECHA/), trans: c(/TRANSAC/), desc: c(/^DESCRIP|^GLOSA|^DETALLE/), monto: c(/^DEBITO|^MONTO|^IMPORTE/) };
      if (k.fecha < 0 || k.desc < 0 || k.monto < 0) return;
      h.filas.forEach(function (f) {
        var fecha = fechaDe(f[k.fecha]), imp = X.redondear(X.numero(f[k.monto]) || 0);
        if (!fecha || !(imp > 0)) return; // filas de título o de totales
        var d = leerDescripcion(f[k.desc]);
        filas.push({ i: filas.length, fila: f._fila, fecha: fecha, trans: k.trans >= 0 ? String(f[k.trans] || '') : '', desc: String(f[k.desc] || ''), banco: d.banco, nombre: d.nombre, cuenta: d.cuenta, importe: imp });
      });
    });
    return filas;
  }

  /* ── Nombres: al menos 2 palabras en común (o todas las del más corto si tiene una sola) ── */
  function palabras(t) { var v = {}; return X.normal(t).split(/[^A-Z]+/).filter(function (w) { if (w.length < 3 || v[w]) return false; v[w] = 1; return true; }); }
  function mismoNombre(a, b) {
    var pa = palabras(a), pb = ' ' + palabras(b).join(' ') + ' ';
    var n = pa.filter(function (w) { return pb.indexOf(' ' + w + ' ') >= 0; }).length;
    // Apellidos pegados en CONTROL («Floresflores Jhoel» = «Jhoel Flores Flores»)
    if (n < 2) { var junto = pb.replace(/ /g, ''); n = Math.max(n, pa.filter(function (w) { return junto.indexOf(w) >= 0; }).length); }
    return n >= 2 || (n === 1 && pa.length === 1);
  }
  function dias(a, b) { return Math.round((Date.parse(a) - Date.parse(b)) / 864e5); }
  function sumarDias(iso, n) { var d = new Date(Date.parse(iso) + n * 864e5); return d.toISOString().slice(0, 10); }
  function cent(v) { return Math.round(Number(v) * 100); }

  /* ── El cruce (no escribe nada) ── */
  function cruzar(filas) {
    var fechas = filas.map(function (f) { return f.fecha; }).sort();
    var r = { filas: filas, desde: fechas[0].slice(0, 8) + '01', hasta: fechas[fechas.length - 1], primera: fechas[0],
      ok: [], fecha: [], enviado: [], pendiente: [], nombre: [], sinControl: [], noFigura: [], dobles: [] };
    var ini = sumarDias(r.desde, -10), fin = sumarDias(r.hasta, 10);
    // Candidatos de CONTROL
    var cands = [];
    (D.hist || []).forEach(function (h) { if (h.fecha >= ini && h.fecha <= fin) cands.push({ tipo: 'hist', h: h, id: h.id, nombre: h.nombre, semana: h.semana, importe: h.importe, fecha: h.fecha }); });
    (X.semanas ? X.semanas.enviados() : []).forEach(function (s) { cands.push({ tipo: 'enviado', s: s, id: s.id, nombre: s.nombre, semana: s.semana, importe: Number(s.importe) || 0, fecha: '' }); });
    (D.semanas || []).forEach(function (s) { if (s.estado === 'pendiente' && Number(s.importe) > 0) cands.push({ tipo: 'pendiente', s: s, id: s.id, nombre: s.nombre, semana: s.semana, importe: Number(s.importe) || 0, fecha: '' }); });
    var porCent = {}; cands.forEach(function (c, i) { c.k = i; (porCent[cent(c.importe)] = porCent[cent(c.importe)] || []).push(c); });
    var usado = {}, hecha = {};
    var rango = function (c, f) { return c.tipo === 'hist' ? (c.fecha === f.fecha ? 0 : 2 + Math.abs(dias(c.fecha, f.fecha)) / 100) : c.tipo === 'enviado' ? 1 : 3; };
    var poner = function (f, c, nombreOk) {
      usado[c.k] = 1; hecha[f.i] = 1;
      var x = { f: f, c: c };
      if (!nombreOk) r.nombre.push(x);
      else if (c.tipo === 'hist') (c.fecha === f.fecha ? r.ok : r.fecha).push(x);
      else r[c.tipo].push(x);
    };
    // 1) importe + nombre
    filas.forEach(function (f) {
      var l = (porCent[cent(f.importe)] || []).filter(function (c) { return !usado[c.k] && mismoNombre(f.nombre, c.nombre); });
      l.sort(function (a, b) { return rango(a, f) - rango(b, f); });
      if (l[0]) poner(f, l[0], true);
    });
    // 2) solo importe (historial o enviados del mismo período): se revisan a mano
    filas.forEach(function (f) {
      if (hecha[f.i]) return;
      var l = (porCent[cent(f.importe)] || []).filter(function (c) { return !usado[c.k] && c.tipo !== 'pendiente' && (c.tipo === 'enviado' || Math.abs(dias(c.fecha, f.fecha)) <= 3); });
      l.sort(function (a, b) { return rango(a, f) - rango(b, f); });
      if (l[0]) poner(f, l[0], false);
    });
    // 3) filas del extracto sin pago en CONTROL, con pista
    filas.forEach(function (f) {
      if (hecha[f.i]) return;
      var x = { f: f, pista: '' };
      var otra = filas.filter(function (g) { return g !== f && cent(g.importe) === cent(f.importe) && mismoNombre(f.nombre, g.nombre); });
      if (otra.length) x.pista = 'Misma persona e importe que otra fila del ' + otra.map(function (g) { return X.fecha(g.fecha); }).join(', ') + ': posible pago doble en el banco';
      else {
        var c = cands.filter(function (c) { return mismoNombre(f.nombre, c.nombre) && (c.tipo !== 'hist' || Math.abs(dias(c.fecha, f.fecha)) <= 10); })[0];
        if (c) { x.c = c; x.pista = 'En CONTROL figura con ' + bs(c.importe) + ' · ' + X.semanaCorta(c.semana) + ' (' + (c.tipo === 'hist' ? 'pagado el ' + X.fecha(c.fecha) : c.tipo === 'enviado' ? 'enviado a pagar' : 'pendiente') + ')'; }
        else x.pista = 'No encontramos a esta persona en CONTROL';
      }
      r.sinControl.push(x);
    });
    // 4) pagados en CONTROL dentro del período que no figuran en el extracto
    cands.forEach(function (c) { if (c.tipo === 'hist' && !usado[c.k] && c.fecha >= r.desde && c.fecha <= r.hasta) r.noFigura.push({ c: c }); });
    // 5) la misma semana de un repartidor pagada dos veces en CONTROL
    var vis = {};
    (D.hist || []).forEach(function (h) { var k = String(h.id) + '|' + h.semana; (vis[k] = vis[k] || []).push(h); });
    Object.keys(vis).forEach(function (k) {
      var l = vis[k]; if (l.length < 2 || !l.some(function (h) { return h.fecha >= r.desde && h.fecha <= r.hasta; })) return;
      var enExt = l.filter(function (h) { return cands.some(function (c) { return c.h === h && usado[c.k]; }); }).length;
      var fuera = l.filter(function (h) { return h.fecha < r.desde || h.fecha > r.hasta; }).length;
      r.dobles.push({ l: l, enExt: enExt, fuera: fuera });
    });
    r.total = X.redondear(filas.reduce(function (t, f) { return t + f.importe; }, 0));
    return r;
  }

  /* ── Ventana ── */
  function quien(x) { var c = x.c || {}; return '<b>' + esc(c.nombre || x.f.nombre) + '</b><span class="sub num">ID ' + esc(c.id || '—') + (c.semana ? ' · ' + esc(X.semanaCorta(c.semana)) : '') + '</span>'; }
  function delExtracto(f) { return esc(f.nombre) + '<span class="sub num">' + esc(X.fecha(f.fecha)) + (f.banco ? ' · ' + esc(f.banco) : '') + (f.cuenta ? ' · Cta. ' + esc(f.cuenta) : '') + '</span>'; }
  function bloque(titulo, ayuda, cols, l, extra) {
    if (!l.length) return '';
    return '<div class="card" style="margin-top:14px"><div class="h2">' + titulo + ' <small>' + entero(l.length) + ' · ' + bs(l.reduce(function (t, x) { return t + (x.f ? x.f.importe : x.c.importe); }, 0)) + '</small></div>' +
      '<p class="muted" style="margin:0 0 10px">' + ayuda + '</p>' + (extra || '') + X.tabla(cols, l, { tam: 1000, clic: true }) + '</div>';
  }
  function abrir() {
    if (!X.semanas || !X.semanas.puedePagar()) { X.aviso('Tu usuario no puede cambiar pagos (es de solo lectura).'); return; }
    if (!D.hist || !D.semanas) { X.aviso('Todavía están cargando los datos. Espera unos segundos y vuelve a intentar.'); return; }
    X.ventana('Revisar con extracto de auditoría', 'Excel de pagos que nos pasa auditoría (FECHA · NRO. TRANSAC. · DESCRIPCIÓN · DÉBITO)',
      '<div class="fm"><div class="fila"><label for="auArch">Excel del extracto</label><input id="auArch" type="file" accept=".xlsx,.xls,.csv"></div></div>' +
      '<div class="aviso-caja">' + ic('ayuda') + '<div><b>Qué hace</b>Compara cada pago del extracto con CONTROL por importe y nombre. Muestra los «Enviado a pagar» que ya salieron, las fechas distintas, los pagos que tenemos como pagados y no figuran, y los posibles pagos dobles. No cambia nada hasta que tú lo confirmes. Este extracto no muestra rebotes: para eso sigue usando «Conciliar extracto» con el del banco.</div></div>' +
      '<div id="auRes"></div>',
      '<button class="btn sec" data-cerrar>Cerrar</button>',
      function (v, cerrar) {
        v.classList.add('ventana-graf');
        var caja = v.querySelector('#auRes'), R = null;
        v.querySelector('#auArch').addEventListener('change', function (e) {
          var a = e.target.files[0]; if (!a) return;
          caja.innerHTML = '<p class="muted">' + X.anilloBoton() + 'Leyendo…</p>';
          X.semanas.leerLibro(a).then(function (hojas) {
            var filas = leerExtracto(hojas);
            if (!filas.length) { caja.innerHTML = '<p class="login-err">No se encontraron las columnas FECHA, DESCRIPCIÓN y DÉBITO. ¿Es el extracto de auditoría?</p>'; return; }
            R = cruzar(filas); pintar();
          }).catch(function (ex) { console.error(ex); caja.innerHTML = '<p class="login-err">' + esc(ex.message || 'No se pudo leer el archivo.') + '</p>'; });
        });
        function pintar() {
          var kpi = function (t, n, sub) { return '<div class="dato"><small>' + t + '</small><b class="num">' + entero(n) + '</b>' + (sub ? '<span class="sub num">' + sub + '</span>' : '') + '</div>'; };
          var tot = function (l) { return bs(l.reduce(function (t, x) { return t + (x.f ? x.f.importe : x.c.importe); }, 0)); };
          var puedeFecha = X.semanas.puedeCorregir();
          var html = '<p class="muted" style="margin:14px 0 8px">Extracto del ' + esc(X.fecha(R.primera)) + ' al ' + esc(X.fecha(R.hasta)) + ' · <b>' + entero(R.filas.length) + ' pagos · ' + bs(R.total) + '</b>. Pagos de CONTROL revisados: del ' + esc(X.fecha(R.desde)) + ' al ' + esc(X.fecha(R.hasta)) + '.</p>' +
            '<div class="datos">' +
            kpi('Coinciden', R.ok.length, tot(R.ok)) + kpi('Enviados que ya salieron', R.enviado.length, tot(R.enviado)) + kpi('Fecha distinta', R.fecha.length, tot(R.fecha)) +
            kpi('Pendientes ya pagados', R.pendiente.length, tot(R.pendiente)) + kpi('Revisar nombre', R.nombre.length, tot(R.nombre)) +
            kpi('Pagado en CONTROL, no figura', R.noFigura.length, tot(R.noFigura)) + kpi('En el extracto, no en CONTROL', R.sinControl.length, tot(R.sinControl)) + kpi('Semana pagada 2 veces', R.dobles.length, '') + '</div>';
          var cImp = { t: 'Importe', clase: 'monto', html: function (x) { return bs(x.f ? x.f.importe : x.c.importe); } };
          html += bloque('Enviados a pagar que ya salieron', 'Siguen «Enviado a pagar» en CONTROL, pero el banco ya los pagó. Se marcan como pagados con la fecha del extracto.',
            [{ t: 'Repartidor', html: quien }, { t: 'En el extracto', html: function (x) { return delExtracto(x.f); } }, cImp], R.enviado,
            '<div class="fila-acc" style="margin-bottom:10px"><label class="interruptor"><input type="checkbox" id="auAvisar" checked>Avisar a los repartidores «Recibiste tu pago»</label><button class="btn chico" id="auPagar">' + ic('check') + 'Marcar ' + entero(R.enviado.length) + ' como pagados</button></div>');
          html += bloque('Fecha de pago distinta', 'El mismo pago, con otra fecha en CONTROL. ' + (puedeFecha ? 'Se corrige a la fecha del extracto (historial, semana y portal del repartidor).' : 'Solo un administrador puede corregir la fecha.'),
            [{ t: 'Repartidor', html: quien }, { t: 'En CONTROL', html: function (x) { return esc(X.fecha(x.c.fecha)); } }, { t: 'En el extracto', html: function (x) { return delExtracto(x.f); } }, cImp], R.fecha,
            puedeFecha ? '<div class="fila-acc" style="margin-bottom:10px"><button class="btn chico" id="auFechas">' + ic('reloj') + 'Corregir ' + entero(R.fecha.length) + ' fechas</button></div>' : '');
          html += bloque('Pendientes que el banco ya pagó', 'En CONTROL siguen pendientes, pero figuran pagados en el extracto. Revisa cada uno y márcalo como pagado.',
            [{ t: 'Repartidor', html: quien }, { t: 'En el extracto', html: function (x) { return delExtracto(x.f); } }, cImp,
              { t: '', html: function (x) { return '<button class="btn sec chico" data-pend-pagado="' + esc(x.c.s._id) + '" data-f-doc="" data-verif="">' + ic('check') + 'Marcar pagado</button>'; } }], R.pendiente);
          html += bloque('Revisar: mismo importe, otro nombre', 'El importe coincide pero el nombre del extracto no se parece al de CONTROL. Puede ser el mismo pago con otro titular de cuenta.',
            [{ t: 'En CONTROL', html: function (x) { return quien(x) + '<span class="sub">' + (x.c.tipo === 'hist' ? 'Pagado el ' + esc(X.fecha(x.c.fecha)) : 'Enviado a pagar') + '</span>'; } }, { t: 'En el extracto', html: function (x) { return delExtracto(x.f); } }, cImp], R.nombre);
          html += bloque('Pagado en CONTROL, no figura en el extracto', 'Los tenemos como pagados en este período, pero el banco no los muestra. Revisa si rebotaron o si se pagaron con otra fecha (toca la fila para ver el informe).',
            [{ t: 'Repartidor', html: quien }, { t: 'Pagado el', html: function (x) { return esc(X.fecha(x.c.fecha)); } }, cImp], R.noFigura);
          html += bloque('En el extracto, no en CONTROL', 'Salieron del banco, pero no encontramos el pago en CONTROL con ese importe.',
            [{ t: 'En el extracto', html: function (x) { return delExtracto(x.f); } }, cImp, { t: 'Qué pasó', html: function (x) { return esc(x.pista); } }], R.sinControl);
          if (R.dobles.length) html += '<div class="card" style="margin-top:14px"><div class="h2">Semana pagada 2 veces en CONTROL <small>' + entero(R.dobles.length) + '</small></div>' +
            '<p class="muted" style="margin:0 0 10px">La misma semana del mismo repartidor está 2 veces en el historial. Si el extracto muestra los dos pagos, se pagó doble; si muestra uno, sobra un registro.</p>' +
            X.tabla([{ t: 'Repartidor', html: function (d) { return '<b>' + esc(d.l[0].nombre) + '</b><span class="sub num">ID ' + esc(d.l[0].id) + ' · ' + esc(X.semanaCorta(d.l[0].semana)) + '</span>'; } },
              { t: 'Pagos en CONTROL', html: function (d) { return d.l.map(function (h) { return esc(X.fecha(h.fecha)) + ' · ' + bs(h.importe); }).join('<br>'); } },
              { t: 'En el extracto', html: function (d) { return d.enExt >= 2 ? X.chip('mal', 'Figuran ' + d.enExt + ': pagado doble') : d.enExt === 1 && d.fuera ? X.chip('pend', 'Figura 1; el otro es de otro mes: revisa ese extracto') : d.enExt === 1 ? X.chip('pend', 'Figura 1: sobra un registro') : X.chip('neutro', 'Ninguno en este extracto'); } }], R.dobles, { tam: 1000, clic: true }) + '</div>';
          html += '<div class="fila-acc" style="margin-top:14px"><button class="btn sec chico" id="auExcel">' + ic('descargar') + 'Excel de observaciones</button></div>';
          caja.innerHTML = html;
          // Tocar una fila abre el informe del repartidor
          caja.querySelectorAll('.card').forEach(function (card, bi) {
            var listas = [R.enviado, R.fecha, R.pendiente, R.nombre, R.noFigura, R.sinControl, R.dobles].filter(function (l) { return l.length; });
            var l = listas[bi]; if (!l) return;
            card.querySelectorAll('tr[data-fila]').forEach(function (tr) {
              tr.addEventListener('click', function (ev) {
                if (ev.target.closest('button')) return;
                var x = l[Number(tr.getAttribute('data-fila'))], id = x && (x.c ? x.c.id : x.l ? x.l[0].id : '');
                if (id && X.informe) { cerrar(); X.informe.abrir(id); }
              });
            });
          });
          var bp = caja.querySelector('#auPagar'); if (bp) bp.addEventListener('click', function () { pagarEnviados(bp); });
          var bf = caja.querySelector('#auFechas'); if (bf) bf.addEventListener('click', function () { corregirFechas(bf); });
          caja.querySelector('#auExcel').addEventListener('click', excelObs);
        }
        function pagarEnviados(b) {
          var fecha = {}; R.enviado.forEach(function (x) { fecha[x.c.s._id] = x.f.fecha; });
          b.disabled = true; b.innerHTML = X.anilloBoton() + 'Guardando';
          X.semanas.pagarEnviados(Object.keys(fecha), function (doc) { return fecha[doc]; }, v.querySelector('#auAvisar').checked, 'extracto de auditoría').then(function (n) {
            cerrar(); X.aviso(entero(n) + ' pagos quedaron como pagados.'); X.semanas.cargarHistorial(); X.recargarTodo();
          }, function (e) { console.error(e); b.disabled = false; b.innerHTML = ic('check') + 'Reintentar'; X.aviso('No se pudo guardar. Reintenta: lo ya marcado no se repite.'); });
        }
        function corregirFechas(b) {
          var l = R.fecha.slice(), hechos = 0, fallas = [];
          b.disabled = true;
          l.reduce(function (p, x) {
            return p.then(function () {
              b.innerHTML = X.anilloBoton() + entero(hechos + fallas.length + 1) + ' de ' + entero(l.length);
              return X.semanas.moverPago(x.c.h, x.f.fecha).then(function () { hechos++; }, function (e) { console.warn(e); fallas.push(x.c.nombre + ' (' + (e.message || 'error') + ')'); });
            });
          }, Promise.resolve()).then(function () {
            return X.bitacora('Corrigió fechas con extracto de auditoría', hechos + ' pagos' + (fallas.length ? ' · ' + fallas.length + ' no se pudieron' : ''));
          }).then(function () {
            cerrar(); X.aviso(entero(hechos) + ' fechas corregidas' + (fallas.length ? ' · ' + fallas.length + ' no se pudieron: ' + fallas.slice(0, 3).join(', ') : '') + '.');
            X.semanas.cargarHistorial(); X.recargarTodo();
          });
        }
        function excelObs() {
          var filas = [['Observación', 'ID', 'Nombre en CONTROL', 'Semana', 'Fecha en CONTROL', 'Estado en CONTROL', 'Fecha extracto', 'Nombre en extracto', 'Banco', 'Cuenta', 'Nro. transacción', 'Importe', 'Detalle']];
          var est = function (c) { return !c ? '' : c.tipo === 'hist' ? 'Pagado' : c.tipo === 'enviado' ? 'Enviado a pagar' : 'Pendiente'; };
          var fila = function (t, x, det) { var c = x.c || {}, f = x.f || {}; return [t, c.id || '', c.nombre || '', c.semana || '', c.fecha ? X.fecha(c.fecha) : '', est(x.c), f.fecha ? X.fecha(f.fecha) : '', f.nombre || '', f.banco || '', f.cuenta || '', f.trans || '', f.importe || c.importe || 0, det || '']; };
          R.enviado.forEach(function (x) { filas.push(fila('Enviado a pagar que ya salió', x)); });
          R.fecha.forEach(function (x) { filas.push(fila('Fecha distinta', x)); });
          R.pendiente.forEach(function (x) { filas.push(fila('Pendiente que el banco ya pagó', x)); });
          R.nombre.forEach(function (x) { filas.push(fila('Mismo importe, otro nombre', x)); });
          R.noFigura.forEach(function (x) { filas.push(fila('Pagado en CONTROL, no figura en el extracto', x)); });
          R.sinControl.forEach(function (x) { filas.push(fila('En el extracto, no en CONTROL', x, x.pista)); });
          R.dobles.forEach(function (d) { d.l.forEach(function (h) { filas.push(fila('Semana pagada 2 veces en CONTROL', { c: { tipo: 'hist', id: h.id, nombre: h.nombre, semana: h.semana, fecha: h.fecha, importe: h.importe } }, 'En el extracto: ' + d.enExt)); }); });
          X.excel([{ nombre: 'Observaciones', importe: 11, filas: filas }], 'Observaciones-extracto-auditoria-' + R.hasta.slice(0, 7), X.banco && X.banco.estiloDetalle);
        }
      });
  }

  X.auditoria = { abrir: abrir, _puro: { leerDescripcion: leerDescripcion, fechaDe: fechaDe, mismoNombre: mismoNombre, cruzar: cruzar, leerExtracto: leerExtracto } };
})();
