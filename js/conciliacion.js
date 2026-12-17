/* ══════════════════════════════════════════════════════════
   CONTROL · NUMMEROS — Conciliación con Impuestos Nacionales
   El Excel (Registro de Compras de MILTHAGOR) es la verificación real:
   subir la factura al Portal es solo una pre-aprobación.
   Se recorre CADA FILA del Excel y se busca un pago que deba factura:
   · alcanza con nombre + importe; si tenemos el NIT, también se compara
   · una factura por pago, y cada fila del Excel se usa una sola vez
   · cada semana se puede facturar desde el martes después de su cierre
   Todo Excel cargado queda guardado en «cruces» para la auditoría:
   el resumen en {id} y las filas en {id}_p1, _p2… (texto JSON, sin campo
   «cuando»: así la lista no las lee y se gastan pocas lecturas).
   ══════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var X = window.CTRL, S = X.S, D = X.D;
  var esc = X.esc, ic = X.ic, entero = X.entero, bs = X.bs;
  var TAM_PARTE = 1000;

  var RES = {
    coincide: ['ok', 'Coincide con un pago', 'ok'],
    importe: ['mal', 'Importe no autorizado', 'mal'],
    suma: ['mal', 'Suma varios pagos', 'mal'],
    nitDistinto: ['mal', 'NIT distinto', 'mal'],
    fechaAntes: ['mal', 'Emitida antes de tiempo', 'mal'],
    dudosa: ['pend', 'Revisar a mano', 'mal'],
    duplicada: ['pend', 'Factura duplicada', 'demas'],
    sinPago: ['pend', 'Emitida de más', 'demas'],
    anulada: ['mal', 'Anulada', 'anulada'],
    otros: ['neutro', 'No es de repartidores', 'otros'],
    usada: ['neutro', 'Ya verificada antes', 'ya'],
    noEsta: ['mal', 'Posible fraude: no está en el Excel', 'portal'],
    contaxFalta: ['pend', 'Marcada por CONTAX, no está en el Excel', 'portal'],
    espera: ['neutro', 'Espera el Excel de sus fechas', 'portal']
  };
  var TXT_IMPORTE = 'No cuentas con un importe de pago autorizado por la app, te recomendamos que revises y anules la factura ya que no se aprobará ni abonará.';
  /* 1283,44 · 1283.44 · 1.283,44: el importe se encuentra como lo escribas */
  function formasImporte(v) { v = Number(v); if (!v) return ''; var t = v.toFixed(2); return t + ' ' + t.replace('.', ',') + ' ' + bs(v); }
  function grupo(r) { return (RES[r] || [0, 0, 'mal'])[2]; }

  /* ── Lectura del Excel ── */
  function limpiaNum(n) { return String(n == null ? '' : n).replace(/\D/g, '').replace(/^0+/, ''); }
  function fechaRCV(v) {
    if (typeof v === 'number') return new Date(Date.UTC(1899, 11, 30) + v * 864e5).toISOString().slice(0, 10);
    var m = String(v || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[0] : '';
  }
  function claveAut(v) { return String(v || '').replace(/\s+/g, '').toUpperCase(); }
  /* El N.º se repite en facturas del mismo repartidor (empieza de nuevo cada tanto): si las dos tienen código de autorización, manda el código.
     La IA a veces lee mal una letra del código: con el mismo NIT, N.º e importe sigue siendo la misma factura. */
  function esLaMisma(f, x) {
    if (!f) return false;
    var a = claveAut(f.autorizacion), b = claveAut(x.aut);
    return !a || !b || a === b || Math.abs((Number(f.importe) || 0) - x.imp) <= 0.05;
  }
  /* v119 · La IA lee mal fotos de facturas: confunde letras y números del código (P↔9, V↔9…) y a veces el N.º (4↔6).
     Dos códigos «parecidos» = mismo largo (±2) y al menos 75 % de letras iguales en su lugar (dos facturas distintas
     del mismo NIT comparten solo el comienzo, que es igual para todas: ~30 %). */
  function autParecida(a, b) {
    a = claveAut(a); b = claveAut(b);
    if (a.length < 20 || b.length < 20 || Math.abs(a.length - b.length) > 2) return false;
    var n = Math.min(a.length, b.length), iguales = 0;
    for (var i = 0; i < n; i++) if (a[i] === b[i]) iguales++;
    return iguales / Math.max(a.length, b.length) >= 0.75;
  }
  function leerFilas(filas, c) {
    var txt = function (f, k) { return c[k] >= 0 ? String(f[c[k]] == null ? '' : f[c[k]]).trim() : ''; };
    return filas.map(function (f) {
      return { num: limpiaNum(f[c.num]), imp: X.numero(f[c.imp]) || 0, nit: c.nit >= 0 ? limpiaNum(f[c.nit]) : '', nom: txt(f, 'nom'), est: txt(f, 'est'),
        fecha: c.fecha >= 0 ? fechaRCV(f[c.fecha]) : '', aut: txt(f, 'aut') };
    }).filter(function (x) { return x.num || x.nit; }); // las filas de totales no traen ni número ni NIT
  }

  /* ── Fechas: SEM44G2026 cierra el domingo 01/11 y se factura desde el martes 03/11 ── */
  function desdeCuando(semana) {
    var o = X.ordenSemana(semana), y = Math.floor(o / 100), w = o % 100; if (!y || !w) return '';
    var d = new Date(Date.UTC(y, 0, 4)), dia = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() - dia + 1 + (w - 1) * 7 + 8); // lunes de la semana + 8 días
    return d.toISOString().slice(0, 10);
  }

  /* ── Nombres: todas las palabras del nombre más corto deben estar en el otro (mínimo 2) ── */
  var FUERA = { DEL: 1, LAS: 1, LOS: 1 };
  function palabras(t) {
    var vistas = {};
    return X.normal(t).split(/[^A-Z]+/).filter(function (w) { if (w.length < 3 || FUERA[w] || vistas[w]) return false; vistas[w] = 1; return true; });
  }
  /* ¿El importe sale de sumar dos o más pagos del repartidor? */
  function esSuma(pool, imp) {
    var meta = Math.round(imp * 100), hechas = { 0: 0 };
    pool.forEach(function (p) {
      var c = Math.round(p.importe * 100);
      Object.keys(hechas).forEach(function (k) {
        var n = Number(k) + c; if (n > meta + 5) return;
        if ((hechas[n] || 0) < hechas[k] + 1) hechas[n] = hechas[k] + 1;
      });
    });
    return Object.keys(hechas).some(function (k) { return Math.abs(Number(k) - meta) <= 5 && hechas[k] >= 2; });
  }

  function datosFactura(f) { return f ? { fnum: String(f.numero || ''), fimp: Number(f.importe) || 0, ffecha: fechaRCV(f.fechaEmision), fnit: limpiaNum(f.nitEmisor) } : {}; }
  /* Lo que el repartidor debe, para comparar a simple vista */
  function textoPagos(l) {
    return l.slice().sort(function (a, b) { return X.ordenSemana(a.semana) - X.ordenSemana(b.semana); }).map(function (p) {
      return X.semanaCorta(p.semana) + ' · ' + bs(p.importe) + (p.f ? ' · factura N.º ' + (p.f.numero || 's/n') + (p.f.verificacion ? ' verificada' : '') : '');
    }).join(' | ');
  }

  /* ── El cruce. No escribe nada.
     ctx: pagos [{id, uid, nombre, semana, importe, tipo, f}], facturas, nombres [{id, nombre}], nits {id: [nit]}, pagadas {clave: 1} ── */
  function cruzar(lista, ctx) {
    var facturas = (ctx.facturas || []).filter(function (f) { return f.estado !== 'anulada'; });
    var porAut = {}, porNitNum = {}, porIdNum = {}, pagosDe = {}, idxNit = {}, idxPal = {}, nombres = ctx.nombres || [], nits = ctx.nits || {}, pagadas = ctx.pagadas || {};
    var gemelos = ctx.gemelos || {}; // mismo repartidor con dos IDs de Yango (mismo celular y nombre)
    var conGemelos = function (o) { var l = []; o.ids.forEach(function (id) { [String(id)].concat(gemelos[id] || []).forEach(function (j) { if (l.indexOf(j) < 0) l.push(j); }); }); o.ids = l; return o; };
    facturas.forEach(function (f) {
      var a = claveAut(f.autorizacion), n = limpiaNum(f.numero), t = limpiaNum(f.nitEmisor || (f.verificacion && f.verificacion.nit));
      if (a) porAut[a] = f;
      if (n && t) porNitNum[t + '|' + n] = f;
      if (n) porIdNum[f.id + '|' + n] = f;
    });
    (ctx.pagos || []).forEach(function (p) { (pagosDe[p.id] = pagosDe[p.id] || []).push(p); });
    Object.keys(nits).forEach(function (id) { nits[id].forEach(function (n) { var l = idxNit[n] = idxNit[n] || []; if (l.indexOf(id) < 0) l.push(id); }); });
    var pals = nombres.map(function (x) { return palabras(x.nombre); });
    pals.forEach(function (ws, i) { ws.forEach(function (w) { (idxPal[w] = idxPal[w] || []).push(i); }); });

    function porNombre(nom) {
      var ws = palabras(nom), cuenta = {}, ids = {}, exactos = {};
      ws.forEach(function (w) { (idxPal[w] || []).forEach(function (i) { cuenta[i] = (cuenta[i] || 0) + 1; }); });
      Object.keys(cuenta).forEach(function (i) {
        var n = pals[i].length, c = cuenta[i];
        if (c >= 2 && c >= Math.min(ws.length, n)) { ids[nombres[i].id] = 1; if (c === ws.length && c === n) exactos[nombres[i].id] = 1; }
      });
      return { ids: Object.keys(ids), exactos: exactos };
    }
    var contadorDe = ctx.contadorDe || function () { return ''; };
    var nombreDe = {}; nombres.forEach(function (x) { if (!nombreDe[x.id]) nombreDe[x.id] = x.nombre; });
    var usados = {}, vistas = {}, cubre = {};
    var abierto = function (p, link) { return !usados[p.id + '|' + p.semana] && !(p.f && p.f.verificacion && !(link && p.f._id === link._id)); };
    var orden = function (a, b) { return X.ordenSemana(a.semana) - X.ordenSemana(b.semana); };
    var igual = function (a, b) { return Math.abs(a - b) <= 0.05; };
    function elegir(eq, row, link) {
      var l = eq.slice().sort(orden), una = function (fn) { return l.filter(fn)[0]; };
      return (link && una(function (p) { return String(p.id) === String(link.id) && (link.semanas || []).indexOf(p.semana) >= 0; })) ||
        una(function (p) { return p.f && p.f.origen === 'contax' && !limpiaNum(p.f.numero); }) ||
        una(function (p) { return p.f && p.f.estado !== 'rechazada' && limpiaNum(p.f.numero) === row.num && esLaMisma(p.f, row); }) ||
        una(function (p) { return !p.f || p.f.estado === 'rechazada'; }) || null;
    }
    var filas = lista.map(function (x) {
      var porNum = x.nit && x.num && porNitNum[x.nit + '|' + x.num];
      return { x: x, link: (claveAut(x.aut) && porAut[claveAut(x.aut)]) || (esLaMisma(porNum, x) ? porNum : null) };
    });
    // Primero las que ya se subieron al Portal: así ninguna otra les quita su semana
    var turno = function (o) { return !o.link ? 1 : o.link.caso ? 2 : 0; }; // las ya marcadas como duplicadas, al final
    filas.sort(function (a, b) { return turno(a) - turno(b) || String(a.x.fecha).localeCompare(String(b.x.fecha)); });
    var ligadas = {};
    var res = filas.map(function (o) {
      var x = o.x, link = o.link, leidaMal = false, reemplaza = false;
      var fin = function (r, det, p, como, id) {
        var f = link;
        if (!f && !reemplaza && r !== 'duplicada' && p && p.f && p.f.estado !== 'rechazada') f = p.f; // la factura que cubre el pago no es la duplicada
        if (f) ligadas[f._id] = 1;
        var quien = p ? p.id : (id || (f ? f.id : '')), lista = pagosDe[quien] || [];
        return Object.assign({}, x, { r: r, det: det || '', como: como || '', id: quien, nombre: p ? p.nombre : (f ? f.nombre : (lista[0] ? lista[0].nombre : nombreDe[quien] || '')), semana: p ? p.semana : '',
          pago: p ? p.importe : 0, tipo: p ? p.tipo : '', uid: p ? p.uid : (f ? f.uid : (lista[0] ? lista[0].uid : '')), fid: f ? f._id : '', fest: f ? f.estado : '', forig: f ? (f.origen || '') : '', fmotivo: f ? (f.motivo || '') : '',
          cnit: (nits[quien] || []).join(', '), contador: contadorDe(quien), abiertos: r === 'coincide' ? '' : textoPagos(lista), leidaMal: leidaMal && f ? 1 : 0, reemplaza: reemplaza ? 1 : 0 }, datosFactura(f));
      };
      var ident = function () {
        if (link) return conGemelos({ ids: [String(link.id)], por: 'factura' });
        if (x.nit && idxNit[x.nit]) return conGemelos({ ids: idxNit[x.nit].slice(), por: 'nit' });
        var n = porNombre(x.nom); return { ids: n.ids, por: 'nombre', exactos: n.exactos };
      };
      if (/ANULAD/.test(X.normal(x.est))) return fin('anulada', link && link.estado === 'aprobada' ? 'Estaba aprobada: revísala' : '', null, '', ident().ids[0]);
      var clave = x.aut ? claveAut(x.aut) : x.nit + '|' + x.num;
      if (vistas[clave]) return fin('usada', 'Fila repetida en el Excel');
      vistas[clave] = 1;
      // Verificada antes pero nunca aprobada (sigue «Por revisar»): vuelve a cruzarse para poder aprobarla
      if (link && link.verificacion && link.estado !== 'recibida') return fin('usada', 'Ya verificada en una conciliación anterior');
      var pagada = pagadas[claveAut(x.aut)] || pagadas[x.nit + '|' + x.num];
      if (pagada) return fin('usada', 'Ya se pagó con esta factura' + (typeof pagada === 'string' ? ' · ' + pagada : ''), null, '', ident().ids[0]);

      var who = ident();
      if (!who.ids.length) return fin('otros');
      var pool = [];
      who.ids.forEach(function (id) { (pagosDe[id] || []).forEach(function (p) { if (abierto(p, link)) pool.push(p); }); });
      var eq = pool.filter(function (p) { return igual(p.importe, x.imp); });
      if (!eq.length) {
        // Muchos emiten dos veces: el pago ya está cubierto y esta es una factura extra
        var todos = []; who.ids.forEach(function (id) { todos = todos.concat(pagosDe[id] || []); });
        var cubierta = function (p) { return 'N.º ' + (cubre[p.id + '|' + p.semana] || (p.f && p.f.numero) || 's/n'); };
        var gemela = todos.filter(function (p) { return igual(p.importe, x.imp); })[0];
        if (gemela) return fin('duplicada', X.semanaCorta(gemela.semana) + ' ya lo cubre la factura ' + cubierta(gemela), gemela);
        if (!pool.length) return fin('sinPago', todos.length ? 'Sus pagos ya están cubiertos: ' + todos.map(function (p) { return X.semanaCorta(p.semana) + ' con la ' + cubierta(p); }).join(', ') : 'No tiene pagos pendientes', null, '', who.ids[0]);
        if (esSuma(pool, x.imp)) return fin('suma', 'Cada pago necesita su propia factura', null, '', who.ids[0]);
        return fin('importe', TXT_IMPORTE, null, '', who.ids[0]);
      }
      if (who.por === 'nombre') {
        var gente = {}; eq.forEach(function (p) { gente[p.id] = 1; });
        if (Object.keys(gente).length > 1) {
          var ex = eq.filter(function (p) { return who.exactos[p.id]; }), gx = {};
          ex.forEach(function (p) { gx[p.id] = 1; });
          if (Object.keys(gx).length !== 1) return fin('dudosa', 'Hay ' + Object.keys(gente).length + ' repartidores con ese nombre e importe');
          eq = ex;
        }
      }
      if (!link) { var mismo = eq[0] && porIdNum[eq[0].id + '|' + x.num]; if (mismo && mismo.estado !== 'rechazada' && esLaMisma(mismo, x)) link = mismo; }
      // v119 · La factura que subió es esta misma, pero la IA leyó mal el N.º o el código: mismo importe, misma fecha,
      // mismo NIT (o sin NIT) y código casi igual. Se toma como la misma y al registrarla se corrigen N.º y código con Impuestos.
      if (!link) {
        var lm = eq.map(function (q) { return q.f; }).filter(function (f) {
          return f && f.estado !== 'rechazada' && !f.verificacion && f.origen !== 'contax' && igual(Number(f.importe) || 0, x.imp) &&
            (!limpiaNum(f.nitEmisor) || !x.nit || limpiaNum(f.nitEmisor) === x.nit) && x.fecha && fechaRCV(f.fechaEmision) === x.fecha && autParecida(f.autorizacion, x.aut);
        })[0];
        if (lm) { link = lm; leidaMal = true; }
      }
      var p = elegir(eq, x, link);
      // v119 · Ese pago tiene una factura OBSERVADA (hay que volver a emitirla) y esta es la nueva, del mismo importe: la reemplaza
      if (!p && !link) { p = eq.slice().sort(orden).filter(function (q) { return q.f && q.f.estado === 'observada' && !q.f.verificacion; })[0] || null; if (p) reemplaza = true; }
      if (!p) return fin('dudosa', 'Ese pago ya tiene otra factura con otro número', eq[0]);
      usados[p.id + '|' + p.semana] = 1; cubre[p.id + '|' + p.semana] = x.num;
      var conocidos = nits[p.id] || [];
      if (x.nit && conocidos.length && conocidos.indexOf(x.nit) < 0) return fin('nitDistinto', 'Tenemos el NIT ' + conocidos[0], p);
      var min = desdeCuando(p.semana);
      if (x.fecha && min && x.fecha < min) return fin('fechaAntes', 'Esa semana se podía facturar desde el ' + X.fecha(min), p);
      if (leidaMal) return fin('coincide', 'La IA leyó mal la foto (N.º ' + (link.numero || 's/n') + '): se corrigen N.º y código con Impuestos', p, 'factura del Portal, leída mal por la IA');
      if (reemplaza) return fin('coincide', 'Reemplaza a la factura observada N.º ' + (p.f.numero || 's/n'), p, who.por === 'nit' ? 'NIT e importe · nueva factura' : 'nombre e importe · nueva factura');
      return fin('coincide', '', p, who.por === 'nombre' ? (conocidos.length ? 'nombre, NIT e importe' : 'nombre e importe') : who.por === 'nit' ? 'NIT e importe' : 'factura del Portal');
    });

    var desde = '', hasta = '';
    lista.forEach(function (x) { if (x.fecha) { if (!desde || x.fecha < desde) desde = x.fecha; if (!hasta || x.fecha > hasta) hasta = x.fecha; } });
    // Al revés: lo que está en CONTROL y no apareció en el Excel
    facturas.forEach(function (f) {
      if (f.verificacion || ligadas[f._id] || f.estado === 'rechazada' || (f.caso && !(f.semanas || []).length)) return;
      var fe = fechaRCV(f.fechaEmision), dentro = fe && desde && fe >= desde && fe <= hasta;
      res.push(Object.assign({ num: limpiaNum(f.numero), imp: Number(f.importe) || 0, nit: limpiaNum(f.nitEmisor), nom: f.razonEmisor || '', est: '', fecha: fe, aut: f.autorizacion || '',
        r: !dentro ? 'espera' : f.origen === 'contax' ? 'contaxFalta' : 'noEsta', det: '', como: '', id: f.id, nombre: f.nombre, semana: (f.semanas || []).join(', '), pago: 0, tipo: '', uid: f.uid,
        fid: f._id, fest: f.estado, forig: f.origen || '', fmotivo: f.motivo || '', cnit: (nits[f.id] || []).join(', '), contador: contadorDe(f.id), portal: 1 }, datosFactura(f)));
    });
    var enExcel = res.filter(function (r) { return !r.portal; }), n = function (g) { return enExcel.filter(function (r) { return grupo(r.r) === g; }).length; };
    var pagos = ctx.pagos || [], antes = pagos.filter(function (p) { return p.f && p.f.verificacion; }).length, nuevos = n('ok'), cubiertos = {};
    enExcel.forEach(function (r) { if (r.r === 'coincide') cubiertos[r.id + '|' + r.semana] = 1; });
    return { filas: res, desde: desde, hasta: hasta, resumen: {
      filasExcel: enExcel.length, repartidores: n('ok') + n('mal') + n('ya') + n('demas'), otros: n('otros'), anuladas: n('anulada'), coinciden: nuevos, noCuadran: n('mal'), deMas: n('demas'), yaVerificadas: n('ya'),
      posibleFraude: res.filter(function (r) { return r.r === 'noEsta'; }).length, contaxFaltan: res.filter(function (r) { return r.r === 'contaxFalta'; }).length, esperan: res.filter(function (r) { return r.r === 'espera'; }).length,
      pagos: pagos.length, verificadosAntes: antes, quedan: pagos.filter(function (p) { return !(p.f && p.f.verificacion) && !cubiertos[p.id + '|' + p.semana]; }).length } };
  }

  /* ¿Lo atiende CONTAX u otro contador? Mismo criterio que la lista de facturación */
  function contadorVivo(id) {
    if (!id) return '';
    var r = D.repartidores && D.repartidores.get(X.idSeguro(id));
    return X.clienteDe(r || { id: id, nombre: '' }) ? 'CONTAX' : 'Otro';
  }
  function contadorFila(x) { return x.contador || contadorVivo(x.id); } // las conciliaciones anteriores no lo guardaron

  /* ── Datos para cruzar ── */
  function contexto() {
    var noHay = function () { return null; };
    return Promise.all([X.padron.cargar().catch(noHay), X.dbP.collection('perfiles').get().catch(noHay)]).then(function (r) {
      var nits = {}, nombres = [], vistos = {}, pagadas = {};
      X.nombresFacturas();
      var nit = function (id, v) { id = String(id); v = limpiaNum(v); if (v.length < 5) return; var l = nits[id] = nits[id] || []; if (l.indexOf(v) < 0) l.push(v); };
      var nom = function (id, v) { var k = id + '|' + X.normal(v); if (!v || vistos[k]) return; vistos[k] = 1; nombres.push({ id: String(id), nombre: v }); };
      if (D.repartidores) D.repartidores.forEach(function (x) { nom(x.id, x.nombre); var d = X.padron.dato(x.id); if (d) { nom(x.id, d.nombre); nit(x.id, d.nit); } });
      // Dos IDs de Yango con el mismo celular y el mismo nombre son la misma persona: el NIT puede estar solo en uno
      var gemelos = {}, grupos = {};
      if (D.repartidores) D.repartidores.forEach(function (x) {
        var cel = String(x.celular || '').replace(/\D/g, ''), k = palabras(x.nombre).sort().join(' ');
        if (cel.length >= 7 && k) { var g = grupos[cel + '|' + k] = grupos[cel + '|' + k] || []; if (g.indexOf(String(x.id)) < 0) g.push(String(x.id)); }
      });
      Object.keys(grupos).forEach(function (g) { var l = grupos[g]; if (l.length > 1) l.forEach(function (id) { gemelos[id] = l.filter(function (j) { return j !== id; }); }); });
      ((D.bdyango && D.bdyango.lista) || []).forEach(function (x) { nom(x.id, x.nombre); nit(x.id, x.nit); });
      if (r[1]) r[1].forEach(function (d) { var p = d.data(), x = D.repartidores && D.repartidores.get(d.id), id = x ? x.id : d.id; nit(id, p.nit); nom(id, p.razonSocial); });
      (D.facturas || []).forEach(function (f) { if (f.estado === 'aprobada' || f.estado === 'recibida') nit(f.id, f.nitEmisor); });
      (D.hist || []).forEach(function (h) {
        nom(h.id, h.nombre); nit(h.id, h.nit);
        if (!/^\s*\d+\s*$/.test(String(h.factura || ''))) return;
        var txt = X.semanaCorta(h.semana) + ' pagada el ' + X.fecha(h.fecha);
        if (h.autorizacion) pagadas[claveAut(h.autorizacion)] = txt;
        else if (limpiaNum(h.nit)) pagadas[limpiaNum(h.nit) + '|' + limpiaNum(h.factura)] = txt; // sin código, solo queda NIT + N.º
      });
      var pagos = X.listaFacturacionDatos().map(function (x) { return { id: x.id, uid: x.r ? x.r.uid : X.idSeguro(x.id), nombre: x.nombre, semana: x.semana, importe: x.importe, tipo: x.tipo, f: x.f }; });
      return { pagos: pagos, facturas: D.facturas || [], nombres: nombres, nits: nits, pagadas: pagadas, contadorDe: contadorVivo, gemelos: gemelos };
    });
  }

  /* ── Auditoría ── */
  function guardar(c, archivo) {
    var col = X.dbC.collection('cruces'), ref = col.doc(), lote = X.dbC.batch(), partes = Math.ceil(c.filas.length / TAM_PARTE);
    lote.set(ref, Object.assign({ cuando: X.servidor(), quien: S.usuario.email, archivo: archivo, desde: c.desde, hasta: c.hasta, partes: partes, aplicadas: 0, observadas: 0 }, c.resumen));
    for (var i = 0; i < partes; i++) lote.set(col.doc(ref.id + '_p' + (i + 1)), { parteDe: ref.id, n: i + 1, filas: JSON.stringify(c.filas.slice(i * TAM_PARTE, (i + 1) * TAM_PARTE)) });
    return lote.commit().then(function () {
      X.bitacora('Conciliación con Impuestos', archivo + ' · ' + c.resumen.filasExcel + ' en el Excel · ' + c.resumen.repartidores + ' de repartidores · ' + c.resumen.coinciden + ' coinciden');
      return ref.id;
    });
  }
  function leerFilasGuardadas(c) {
    var col = X.dbC.collection('cruces'), l = [];
    for (var i = 1; i <= (c.partes || 0); i++) l.push(col.doc(c._id + '_p' + i).get());
    return Promise.all(l).then(function (ds) { return ds.reduce(function (a, d) { return a.concat(d.exists ? JSON.parse(d.data().filas || '[]') : []); }, []); });
  }

  /* ── Aplicar el resultado ── */
  function periodoDe(c) { return c.desde ? X.fecha(c.desde) + ' al ' + X.fecha(c.hasta) : 'período del archivo'; }
  /* Las duplicadas de clientes CONTAX son responsabilidad nuestra: las anula el equipo y al repartidor no se le avisa */
  function esDeContax(x) { return (x.r === 'duplicada' || x.r === 'sinPago') && contadorFila(x) === 'CONTAX'; }
  function textoDuplicada(x) {
    var buena = (String(x.det || '').match(/N\.º\s*(\S+)/) || [])[1] || 's/n';
    return 'La factura N.º ' + x.num + ' se encuentra duplicada ya que nuestro sistema aprobó la factura N.º ' + buena + '. Por favor, ponte en contacto con tu contador para que la anule. Antes de ello, solicita a CONTAX que desvincule tu factura en el portal de impuestos para que la pueda anular, ya que ese es el proceso que efectuamos por seguridad.';
  }
  function motivo(x, periodo) {
    var n = 'La factura N.º ' + x.num;
    if (x.r === 'nitDistinto') return n + ' figura en Impuestos Nacionales con el NIT ' + x.nit + ', distinto al que tenemos registrado.';
    if (x.r === 'fechaAntes') return n + ' tiene fecha ' + X.fecha(x.fecha) + ', anterior al día en que se podía emitir la factura de esa semana.';
    if (x.r === 'suma') return n + ' suma varios pagos. Cada pago necesita su propia factura: anúlala y emite una por cada pago.';
    if (x.r === 'anulada') return n + ' figura anulada en Impuestos Nacionales.';
    if (x.r === 'duplicada') return textoDuplicada(x);
    if (x.r === 'sinPago') return n + ' por ' + bs(x.imp) + ' fue emitida de más: no corresponde a ningún pago pendiente. ' + x.det + '.';
    if (x.r === 'noEsta') return n + ' no figura en el Registro de Compras de Impuestos Nacionales de MILTHAGOR (' + periodo + '). Si la anulaste, emite una nueva y súbela.';
    return TXT_IMPORTE;
  }
  function nuevaFactura(x, estado, extra) {
    return Object.assign({ uid: x.uid || X.idSeguro(x.id), id: String(x.id), nombre: x.nombre || x.nom, semanas: [x.semana], numero: x.num, importe: X.redondear(x.imp), fechaEmision: x.fecha, nitEmisor: x.nit, razonEmisor: x.nom,
      autorizacion: x.aut, estado: estado, origen: 'impuestos', conPdf: false, nombreArchivo: '', subido: X.servidor(), revisado: X.servidor(), revisadoPor: S.usuario.email, registradoPor: S.usuario.email, motivo: '' }, extra);
  }
  function opsVerificar(c) {
    var col = X.dbP.collection('facturas'), periodo = periodoDe(c), porId = {}; (D.facturas || []).forEach(function (f) { porId[f._id] = f; });
    return c.filas.filter(function (x) { return x.r === 'coincide' || (x.r === 'usada' && x.fest === 'recibida'); }).map(function (x) {
      if (x.r === 'usada') return { tipo: 'update', ref: col.doc(x.fid), datos: { estado: 'aprobada', revisadoPor: S.usuario.email, revisado: X.servidor(), motivo: '' } };
      var v = { verificacion: { cuando: X.servidor(), quien: S.usuario.email, archivo: c.archivo, periodo: periodo, como: x.como, nit: x.nit, autorizacion: x.aut, conciliacion: c._id || '' } };
      if (!x.fid) return { tipo: 'set', ref: col.doc(), datos: nuevaFactura(x, 'aprobada', v) };
      var f = porId[x.fid] || {}, d = v;
      if (f.estado !== 'aprobada') Object.assign(d, { estado: 'aprobada', revisadoPor: S.usuario.email, revisado: X.servidor(), motivo: '' });
      if (!limpiaNum(f.numero)) d.numero = x.num;           // las de CONTAX se marcan sin número: se completan con el Excel
      if (x.leidaMal && x.num && limpiaNum(f.numero) !== x.num) { d.numero = x.num; d.numeroLeidoIA = f.numero || ''; } // v119: manda el N.º de Impuestos
      if (x.leidaMal && x.fecha && fechaRCV(f.fechaEmision) !== x.fecha) d.fechaEmision = x.fecha;
      if (!limpiaNum(f.nitEmisor)) d.nitEmisor = x.nit;
      if (!f.razonEmisor) d.razonEmisor = x.nom;
      if (x.aut && claveAut(f.autorizacion) !== claveAut(x.aut)) d.autorizacion = x.aut; // manda el código del Excel
      if ((f.semanas || []).length !== 1 || f.semanas[0] !== x.semana) d.semanas = [x.semana];
      return { tipo: 'update', ref: col.doc(x.fid), datos: d };
    });
  }
  function opsObservar(c, filas) {
    var col = X.dbP.collection('facturas'), periodo = periodoDe(c), ops = [], porId = {}; (D.facturas || []).forEach(function (f) { porId[f._id] = f; });
    (filas || c.filas).forEach(function (x) {
      if (x.observada || ['nitDistinto', 'fechaAntes', 'importe', 'suma', 'anulada', 'noEsta', 'duplicada', 'sinPago'].indexOf(x.r) < 0) return;
      if (esDeContax(x)) {
        // Sin «uid»: el repartidor no la ve en su Portal. El equipo la anula desde Facturación del Panel.
        if (!x.fid && x.id) ops.push({ fila: x, interna: true, tipo: 'set', ref: col.doc(), datos: nuevaFactura(x, 'porAnular', { uid: '', caso: 'duplicadaContax', semanas: [], detalle: x.det || '' }) });
        return;
      }
      var estado = x.r === 'suma' ? 'rechazada' : 'observada', m = motivo(x, periodo), extra = x.r === 'duplicada' || x.r === 'sinPago';
      if (x.fid) {
        if ((x.fest !== 'recibida' && x.fest !== 'observada') || (x.fest === estado && x.fmotivo === m)) return;
        var d = { estado: estado, revisadoPor: S.usuario.email, revisado: X.servidor(), motivo: m, caso: x.r };
        // Una factura extra no debe tapar a la que cubre el pago
        if (extra) { d.semanas = []; d.semanasAntes = (porId[x.fid] || {}).semanas || []; }
        ops.push({ fila: x, tipo: 'update', ref: col.doc(x.fid), datos: d });
      } else if (x.id && x.r !== 'anulada' && x.r !== 'noEsta') {
        var cubre = x.r === 'nitDistinto' || x.r === 'fechaAntes';
        ops.push({ fila: x, tipo: 'set', ref: col.doc(), datos: nuevaFactura(x, estado, { motivo: m, caso: x.r, semanas: cubre ? [x.semana] : [] }) });
      }
    });
    return ops;
  }
  /* Duplicadas de CONTAX que todavía no están en el Panel. Sirve también en cruces guardados: se compara con las facturas de hoy */
  function dupsPanel(c) {
    var hay = {}; (D.facturas || []).forEach(function (f) { if (f.autorizacion) hay[claveAut(f.autorizacion)] = 1; else if (f.numero) hay[limpiaNum(f.nitEmisor) + '|' + limpiaNum(f.numero)] = 1; });
    return c.filas.filter(function (x) { return esDeContax(x) && x.id && !x.fid && !x.observada && !(x.aut && hay[claveAut(x.aut)]) && !hay[x.nit + '|' + x.num]; });
  }
  function mandarDups(l, listo) {
    var col = X.dbP.collection('facturas'), ops = l.map(function (x) { return { tipo: 'set', ref: col.doc(), datos: nuevaFactura(x, 'porAnular', { uid: '', caso: 'duplicadaContax', semanas: [], detalle: x.det || '' }) }; });
    X.clasicos(true, 'Arquímedes está mandando las duplicadas al Panel…');
    X.semanas.escribir(ops).then(function () {
      X.bitacora('Mandó duplicadas de la conciliación al Panel', ops.length + ' facturas');
      X.clasicos(false); X.aviso(ops.length + ' facturas en el Panel para anular.'); listo();
    }, function (e) { console.error(e); X.clasicos(false); X.aviso('No se pudo guardar. Revisa tu conexión o tus permisos.'); });
  }
  function aplicar(c, ops, campo, texto, listo) {
    X.clasicos(true, 'Arquímedes está guardando ' + ops.length + ' facturas…');
    X.semanas.escribir(ops).then(function () {
      var d = {}; d[campo] = ops.length;
      if (c._id) X.dbC.collection('cruces').doc(c._id).update(d).catch(function (e) { console.error(e); });
      X.bitacora(texto, (c.archivo || '') + ' · ' + ops.length + ' facturas');
      X.clasicos(false); X.aviso(ops.length + ' facturas guardadas'); listo();
    }, function (e) { console.error(e); X.clasicos(false); X.aviso('No se pudo guardar. Revisa tus permisos.'); });
  }

  /* ── «Aceptar igual» (2.4.90, solo admin): emitida antes del martes después del cierre, pero el importe y el NIT
     coinciden con el pago (el cruce solo llega a «fechaAntes» después de comprobar eso). Queda verificada con
     verificacion.excepcionFecha (quién, cuándo y por qué). Caso real: Efrain Cruz Flores, SEM48, emitida el lunes 30/11. ── */
  function facturaDeFila(x) {
    var a = claveAut(x.aut);
    return (D.facturas || []).filter(function (f) { return f.estado !== 'anulada' && (f._id === x.fid || (a && claveAut(f.autorizacion) === a)); })[0] || null;
  }
  function puedeAceptar(x) {
    if (x.r !== 'fechaAntes' || !x.id || !X.esAdmin() || esDeContax(x)) return false;
    var f = facturaDeFila(x); return !(f && f.verificacion);
  }
  function opsAceptar(c, x) {
    var col = X.dbP.collection('facturas'), f = facturaDeFila(x), quien = S.usuario.email, min = desdeCuando(x.semana);
    var v = { cuando: X.servidor(), quien: quien, archivo: c.archivo || '', periodo: periodoDe(c), como: x.como || '', nit: x.nit, autorizacion: x.aut, conciliacion: c._id || '',
      excepcionFecha: { motivo: 'Emitida el ' + X.fecha(x.fecha) + (min ? ' (se podía desde el ' + X.fecha(min) + ')' : '') + '. Está en el Excel de Impuestos con el mismo importe del pago: aceptada a mano.', quien: quien, cuando: new Date().toISOString() } };
    if (!f) return [{ tipo: 'set', ref: col.doc(), datos: nuevaFactura(x, 'aprobada', { verificacion: v }) }];
    var d = { verificacion: v, estado: 'aprobada', revisadoPor: quien, revisado: X.servidor(), motivo: '', caso: '' };
    if (x.aut && claveAut(f.autorizacion) !== claveAut(x.aut)) d.autorizacion = x.aut;
    if (!limpiaNum(f.numero)) d.numero = x.num;
    if (!limpiaNum(f.nitEmisor)) d.nitEmisor = x.nit;
    if ((f.semanas || []).length !== 1 || f.semanas[0] !== x.semana) d.semanas = [x.semana];
    return [{ tipo: 'update', ref: col.doc(f._id), datos: d }];
  }
  function CTRL_abrir(id) { if ((D.facturas || []).some(function (f) { return f._id === id; })) X.abrirFactura(id); else X.aviso('Esa factura ya no está en la lista.'); }

  /* ── Pantalla del resultado (la misma para un cruce nuevo y para uno guardado) ── */
  var PEST = [['', 'Todas'], ['ok', 'Coinciden'], ['mal', 'Algo no cuadra'], ['demas', 'Duplicadas o de más'], ['anulada', 'Anuladas'], ['otros', 'No son de repartidores'], ['ya', 'Ya verificadas'], ['portal', 'En CONTROL y no en el Excel']];
  /* Las filas «portal» no están en el Excel: sus datos son de CONTROL y las columnas del Excel quedan vacías */
  var vacia = '<span class="muted">—</span>';
  var deExcel = function (fn) { return function (x) { return x.portal ? vacia : fn(x); }; };
  var estadoF = { recibida: 'Por revisar', aprobada: 'Aprobada', observada: 'Observada', rechazada: 'Rechazada', porAnular: 'Por anular (CONTAX)' };
  function textoFactura(x) {
    if (!x.fid) return '';
    var num = x.fnum != null ? x.fnum : x.num, imp = x.fimp != null ? x.fimp : 0;
    return (x.forig === 'contax' ? 'CONTAX' : x.forig === 'impuestos' ? 'Del Excel' : 'Portal') + ' · N.º ' + (num || 's/n') + (x.ffecha ? ' · ' + X.fecha(x.ffecha) : '') + (imp ? ' · ' + bs(imp) : '') + ' · ' + (estadoF[x.fest] || x.fest || '');
  }
  /* ¿Quién puso la factura en el sistema y cuándo? Se lee de la factura viva: sirve también para conciliaciones ya guardadas */
  function cargaFila(x) {
    if (!x.fid || x.forig === 'impuestos') return { k: 'sin', t: 'No la cargó' };
    if (x.forig === 'contax') return { k: 'contax', t: 'Emitida por CONTAX' };
    if (x.forig === 'migracion') return { k: 'migrada', t: 'Sistema anterior' };
    var f = (D.facturas || []).filter(function (y) { return y._id === x.fid; })[0];
    var tarde = !!f && contadorFila(x) !== 'CONTAX' && X.facturaTarde(f, true);
    return { k: tarde ? 'tarde' : 'cargo', t: 'La cargó el repartidor', cuando: f && f.subidoF ? X.fechaHora(f.subidoF) : '', tarde: tarde };
  }
  function textoCarga(x) { var c = cargaFila(x); return c.t + (c.cuando ? ' · ' + c.cuando : '') + (c.tarde ? ' · Después del corte' : ''); }
  function textoDetalle(x) {
    if (esDeContax(x)) return x.fid ? 'Duplicada de CONTAX: revísala a mano. No se avisa al repartidor.' : 'Duplicada de CONTAX: la anula nuestro equipo desde Facturación del Panel. No se avisa al repartidor.';
    if (x.r === 'importe') return TXT_IMPORTE;
    if (x.r === 'duplicada') return textoDuplicada(x);
    return x.det || (x.como ? 'por ' + x.como : '');
  }
  var COLS = [
    { g: 'e', k: 'fecha', t: 'Fecha', v: function (x) { return x.portal ? '' : x.fecha; }, html: deExcel(function (x) { return x.fecha ? X.fecha(x.fecha) : vacia; }) },
    { g: 'e', k: 'num', t: 'N.º', n: 1, v: function (x) { return x.portal ? 0 : Number(x.num) || 0; }, html: deExcel(function (x) { return '<b class="num">' + esc(x.num || '—') + '</b>'; }) },
    { g: 'e', k: 'nit', t: 'NIT', v: function (x) { return x.portal ? '' : x.nit; }, html: deExcel(function (x) { return '<span class="num">' + esc(x.nit || '—') + '</span>'; }) },
    { g: 'e', k: 'nom', t: 'Razón social', v: function (x) { return x.portal ? '' : X.normal(x.nom); }, html: deExcel(function (x) { return esc(x.nom || '—'); }) },
    { g: 'e', k: 'imp', t: 'Importe', n: 1, clase: 'monto', v: function (x) { return x.portal ? 0 : x.imp; }, html: deExcel(function (x) { return '<b>' + bs(x.imp) + '</b>'; }) },
    { g: 'e', k: 'est', t: 'Estado', v: function (x) { return x.portal ? '' : X.normal(x.est); }, html: deExcel(function (x) { return esc(x.est || '—'); }) },
    { g: 'e', k: 'aut', t: 'Autorización', v: function (x) { return x.portal ? '' : x.aut; }, html: deExcel(function (x) { var a = String(x.aut || ''); return a ? '<span class="num" title="' + esc(a) + '">' + esc(a.length > 14 ? a.slice(0, 6) + '…' + a.slice(-6) : a) + '</span>' : vacia; }) },
    { g: 'c', k: 'id', t: 'ID', v: function (x) { return x.id || ''; }, html: function (x) { return x.id ? '<span class="num">' + esc(x.id) + '</span>' : vacia; } },
    { g: 'c', k: 'nombre', t: 'Repartidor', v: function (x) { return X.normal(x.nombre); }, html: function (x) { return x.nombre ? '<b>' + esc(x.nombre) + '</b>' : vacia; } },
    { g: 'c', k: 'contador', t: 'Contador', v: contadorFila, html: function (x) { var c = contadorFila(x); return c === 'CONTAX' ? X.chip('contax', 'CONTAX') : c ? '<span class="muted">Otro</span>' : vacia; } },
    { g: 'c', k: 'cnit', t: 'NIT registrado', v: function (x) { return x.cnit || ''; }, html: function (x) { return x.cnit ? '<span class="num">' + esc(x.cnit) + '</span>' : vacia; } },
    { g: 'c', k: 'semana', t: 'Pago', v: function (x) { return X.ordenSemana(x.semana); }, n: 1, html: function (x) { return x.semana ? esc(X.semanaCorta(x.semana)) + (x.pago ? ' · ' + bs(x.pago) : '') + (x.tipo === 'retenido' ? '<span class="sub">Ya pagado con retención</span>' : '') : vacia; } },
    { g: 'c', k: 'fac', t: 'Factura en CONTROL', v: textoFactura, html: function (x) { return textoFactura(x) ? esc(textoFactura(x)) : vacia; } },
    { g: 'c', k: 'carga', t: 'Carga de la factura', v: textoCarga, html: function (x) { var c = cargaFila(x); return (c.k === 'contax' ? X.chip('contax', c.t) : esc(c.t)) + (c.cuando ? '<span class="sub">' + esc(c.cuando) + '</span>' : '') + (c.tarde ? '<span class="sub">' + X.chip('pend', 'Después del corte') + '</span>' : ''); } },
    { g: 'c', k: 'abiertos', t: 'Pagos del repartidor', v: function (x) { return x.abiertos || ''; }, html: function (x) { return x.abiertos ? esc(x.abiertos).replace(/ \| /g, '<br>') : vacia; } },
    { g: 'r', k: 'r', t: 'Resultado', v: function (x) { return (RES[x.r] || [0, x.r])[1]; }, html: function (x) { var e = RES[x.r] || ['neutro', x.r]; return X.chip(e[0], e[1]); } },
    { g: 'r', k: 'det', t: 'Detalle', v: textoDetalle, html: function (x) { return esc(textoDetalle(x)) || vacia; } },
    { g: 'r', k: 'hab', t: 'Habilitar', v: function () { return ''; }, html: function (x) { return x.id ? X.botonHabilitar(x.id) : ''; } },
    { g: 'r', k: 'acc', t: 'Acción', v: function (x) { return x._obs ? 1 : 0; }, html: function (x) {
      var acep = x.aceptada ? '<span class="muted">Aceptada</span>' : puedeAceptar(x) ? '<button class="btn chico" data-acep="' + x._i + '" title="Está en el Excel de Impuestos con el mismo importe: verificarla aunque se emitió antes">' + ic('check') + 'Aceptar igual</button>' : '';
      var obs = x._obs >= 0 ? '<button class="btn sec chico" data-obs1="' + x._obs + '">Observar</button>' : x.observada ? '<span class="muted">Hecho</span>' : '';
      return acep && obs ? '<div class="fila-acc">' + acep + obs + '</div>' : acep || obs; } }
  ];
  function tablaHTML(l, E) {
    var n = function (g) { return COLS.filter(function (c) { return c.g === g; }).length; };
    var trozo = l.slice(E.pag * 100, E.pag * 100 + 100), total = Math.ceil(l.length / 100);
    return '<div class="tabla cn-caja"><table class="cn"><thead><tr class="cn-grupos"><th class="cn-e" colspan="' + n('e') + '">Datos del Excel de Impuestos</th><th class="cn-c" colspan="' + n('c') + '">Datos de CONTROL</th><th class="cn-r" colspan="' + n('r') + '">Resultado del cruce</th></tr><tr>' +
      COLS.map(function (c, i) {
        var marca = E.orden === c.k ? (E.dir > 0 ? ' ▲' : ' ▼') : '', ini = i && COLS[i - 1].g !== c.g;
        return '<th class="' + (c.clase || '') + (ini ? ' cn-ini' : '') + '" data-ord="' + c.k + '" title="Ordenar">' + c.t + marca + '</th>';
      }).join('') + '</tr></thead><tbody>' +
      trozo.map(function (x, i) {
        return '<tr' + (x.fid ? ' class="clic" data-abrir="' + esc(x.fid) + '"' : '') + '>' + COLS.map(function (c, j) { return '<td class="' + (c.clase || '') + (j && COLS[j - 1].g !== c.g ? ' cn-ini' : '') + '">' + c.html(x) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>' +
      (total > 1 ? '<div class="fila-acc" style="margin-top:10px"><button class="btn sec chico" data-pag="' + (E.pag - 1) + '"' + (E.pag ? '' : ' disabled') + '>Anterior</button><span class="muted">Página ' + (E.pag + 1) + ' de ' + total + '</span><button class="btn sec chico" data-pag="' + (E.pag + 1) + '"' + (E.pag >= total - 1 ? ' disabled' : '') + '>Siguiente</button></div>' : '');
  }
  function exportar(c, filas) {
    X.excel([{ nombre: 'Conciliación', filas: [['Excel: Fecha', 'Excel: N.º factura', 'Excel: NIT', 'Excel: Razón social', 'Excel: Importe', 'Excel: Estado', 'Excel: Autorización', 'CONTROL: ID', 'CONTROL: Repartidor', 'CONTROL: Contador', 'CONTROL: NIT registrado', 'CONTROL: Semana', 'CONTROL: Importe del pago', 'CONTROL: Factura', 'CONTROL: Carga de la factura', 'CONTROL: Pagos del repartidor', 'Resultado', 'Detalle']].concat(filas.map(function (x) {
      var e = x.portal ? ['', '', '', '', '', '', ''] : [x.fecha, x.num, x.nit, x.nom, x.imp, x.est, x.aut];
      return e.concat([x.id, x.nombre, contadorFila(x), x.cnit || '', x.semana, x.pago || '', textoFactura(x), textoCarga(x), x.abiertos || '', (RES[x.r] || [0, x.r])[1], textoDetalle(x)]);
    })) }], 'Conciliacion-' + (c.hasta || X.hoyISO()));
  }
  function pintar(cu, c, cerrar, vivo) {
    var E = { g: c.resumen.noCuadran ? 'mal' : '', pag: 0, buscar: '', res: '', sem: '', cont: '', carga: '', orden: 'nombre', dir: 1 }, r = c.resumen, zona = document.createElement('div');
    if (cu.parentNode) cu.parentNode.classList.add('completa');
    c.filas.forEach(function (x, i) { x._i = i; });
    var verif = vivo ? opsVerificar(c) : [], obs = vivo ? opsObservar(c) : [];
    var dups = dupsPanel(c);
    var aprobadasMal = c.filas.filter(function (x) { return x.fest === 'aprobada' && ['importe', 'suma', 'nitDistinto', 'fechaAntes', 'anulada', 'noEsta'].indexOf(x.r) >= 0; }).length;
    cu.innerHTML = '<div class="aviso-caja mb">' + ic('ayuda') + '<div><b>' + entero(r.filasExcel) + ' en el Excel · ' + entero(r.repartidores) + ' de repartidores · ' + entero(r.otros) + ' de otros · ' + entero(r.anuladas) + ' anuladas</b>' + (r.deMas ? entero(r.deMas) + ' facturas duplicadas o emitidas de más: el pago ya tiene otra factura. ' : '') + +
        'De ' + entero(r.pagos) + ' pagos que deben factura, quedan ' + entero(r.quedan) + ' por emitir o verificar.' + (vivo && verif.length ? ' <b>Las facturas todavía no cambiaron: toca «Registrar» antes de cerrar.</b>' : '') + '</div></div>' +
      '<div class="rejilla r4 mb">' +
        '<button class="kpi" data-kc="ok"><small>Coinciden</small><b class="num">' + entero(r.coinciden) + '</b><em>facturas que cubren un pago</em></button>' +
        '<button class="kpi' + (r.noCuadran ? ' alerta' : '') + '" data-kc="mal"><small>Algo no cuadra</small><b class="num">' + entero(r.noCuadran) + '</b><em>son de repartidores, para revisar</em></button>' +
        '<button class="kpi' + (r.posibleFraude ? ' alerta' : '') + '" data-kc="noEsta"><small>Posible fraude</small><b class="num">' + entero(r.posibleFraude) + '</b><em>en el Portal, no en el Excel de sus fechas</em></button>' +
        '<button class="kpi" data-kc="portal"><small>Quedan por emitir</small><b class="num">' + entero(r.quedan) + '</b><em>' + entero(r.esperan) + ' facturas esperan el Excel de sus fechas</em></button>' +
      '</div>' +
      (dups.length ? '<div class="aviso-caja mb" id="cnDupCaja">' + ic('ayuda') + '<div><b>' + entero(dups.length) + (dups.length === 1 ? ' factura duplicada' : ' facturas duplicadas') + ' de clientes CONTAX sin mandar al Panel · ' + bs(dups.reduce(function (s, x) { return s + x.imp; }, 0)) + '</b>Las anula nuestro equipo desde Facturación del Panel. Al repartidor no se le avisa.' +
        '<div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn sec" id="cnDupVer">' + ic('buscar') + 'Ver las duplicadas</button>' + (X.puedeEditar() ? '<button class="btn" id="cnDupPanel">' + ic('check') + 'Mandar ' + entero(dups.length) + ' al Panel</button>' : '') + '</div></div></div>' : '') +
      (r.contaxFaltan ? '<div class="aviso-caja mb">' + ic('ayuda') + '<div><b>' + entero(r.contaxFaltan) + ' marcadas como emitidas por CONTAX no están en este Excel</b>Puede faltar confirmarlas en Impuestos. No se cambian solas.</div></div>' : '') +
      (aprobadasMal ? '<div class="aviso-caja error mb">' + ic('excepcion') + '<div><b>' + aprobadasMal + ' facturas ya aprobadas tienen un problema</b>Revísalas una por una. No se cambian solas.</div></div>' : '') +
      '<div class="fila-acc mb">' +
        (X.puedeEditar() && verif.length ? '<button class="btn" id="cnVer">' + ic('check') + 'Registrar las ' + entero(verif.length) + ' verificadas</button>' : '') +
        (X.puedeEditar() && obs.length ? '<button class="btn sec" id="cnObs">Observar todas (' + entero(obs.length) + ')</button>' : '') +
        '<button class="btn sec" id="cnExc">' + ic('descargar') + 'Excel</button></div>';
    var semanas = {}, resultados = {};
    c.filas.forEach(function (x) { if (x.semana) semanas[x.semana] = 1; resultados[x.r] = (resultados[x.r] || 0) + 1; });
    var filtros = document.createElement('div'); filtros.className = 'herr';
    filtros.innerHTML = '<div class="buscar">' + ic('buscar') + '<input type="search" id="cnBus" placeholder="Buscar por nombre, razón social, ID, celular, NIT, N.º, autorización o importe"></div>' +
      '<select id="cnRes" aria-label="Filtrar por resultado"><option value="">Todos los resultados</option>' + Object.keys(RES).filter(function (k) { return resultados[k]; }).map(function (k) { return '<option value="' + k + '">' + esc(RES[k][1]) + ' (' + entero(resultados[k]) + ')</option>'; }).join('') + '</select>' +
      '<select id="cnCont" aria-label="Filtrar por contador"><option value="">CONTAX y otros</option><option value="CONTAX">Clientes CONTAX</option><option value="Otro">Otro contador</option></select>' +
      '<select id="cnCarga" aria-label="Filtrar por carga de la factura"><option value="">Toda carga</option><option value="cargo">La cargó el repartidor</option><option value="tarde">Después del corte</option><option value="contax">Emitida por CONTAX</option><option value="migrada">Sistema anterior</option><option value="sin">No la cargó</option></select>' +
      '<select id="cnSem" aria-label="Filtrar por semana"><option value="">Todas las semanas</option>' + Object.keys(semanas).sort(function (a, b) { return X.ordenSemana(b) - X.ordenSemana(a); }).map(function (k) { return '<option value="' + esc(k) + '">' + esc(k) + '</option>'; }).join('') + '</select>';
    cu.appendChild(filtros); cu.appendChild(zona);
    var col = function (k) { return COLS.filter(function (x) { return x.k === k; })[0]; };
    function visibles() {
      var b = X.normal(E.buscar), o = col(E.orden);
      return c.filas.filter(function (x) {
        if (!X.esFijo(x.id)) return false;
        if (E.g && grupo(x.r) !== E.g) return false;
        if (E.res && x.r !== E.res) return false;
        if (E.sem && x.semana !== E.sem) return false;
        if (E.cont && contadorFila(x) !== E.cont) return false;
        if (E.carga) { var ck = cargaFila(x).k; if (E.carga === 'cargo' ? ck !== 'cargo' && ck !== 'tarde' : ck !== E.carga) return false; }
        return !b || X.normal([x.nombre, x.nom, x.id, x.nit, x.cnit, x.num, x.fnum, x.aut, X.celularDe(x.id), formasImporte(x.imp), formasImporte(x.pago), formasImporte(x.fimp)].join(' ')).indexOf(b) >= 0;
      }).sort(function (p, q) {
        var a = o.v(p), z = o.v(q);
        return E.dir * (o.n ? (Number(a) || 0) - (Number(z) || 0) : String(a || '').localeCompare(String(z || '')));
      });
    }
    function tabla() {
      var l = visibles();
      zona.innerHTML = '<div class="pestanas">' + PEST.map(function (p) {
        var k = p[0] ? c.filas.filter(function (x) { return grupo(x.r) === p[0]; }).length : c.filas.length;
        return '<button aria-selected="' + (E.g === p[0]) + '" data-gr="' + p[0] + '">' + p[1] + ' <em class="num">' + entero(k) + '</em></button>';
      }).join('') + '</div>' + botonPestana() + '<p class="muted mb">' + entero(l.length) + ' filas. Toca el título de una columna para ordenar; toca una fila con factura para abrirla.</p>' + (l.length ? tablaHTML(l, E) : X.vacio('Nada con estos filtros', ''));
      zona.querySelectorAll('[data-gr]').forEach(function (b) { b.addEventListener('click', function () { E.g = b.getAttribute('data-gr'); E.pag = 0; tabla(); }); });
      zona.querySelectorAll('[data-pag]').forEach(function (b) { b.addEventListener('click', function () { E.pag = Number(b.getAttribute('data-pag')); tabla(); }); });
      zona.querySelectorAll('[data-ord]').forEach(function (b) { b.addEventListener('click', function () { var k = b.getAttribute('data-ord'); if (E.orden === k) E.dir = -E.dir; else { E.orden = k; E.dir = 1; } E.pag = 0; tabla(); }); });
      zona.querySelectorAll('[data-abrir]').forEach(function (t) { t.addEventListener('click', function () { CTRL_abrir(t.getAttribute('data-abrir')); }); });
      zona.querySelectorAll('[data-acep]').forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); aceptar(c.filas[Number(b.getAttribute('data-acep'))]); }); });
      zona.querySelectorAll('[data-obs1]').forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); var o = c.filas[Number(b.getAttribute('data-obs1'))]; observar(opsObservar(c, [o]), 'Observar la factura N.º ' + (o.num || o.fnum || 's/n')); }); });
      var bt = zona.querySelector('#cnObsTab'); if (bt) bt.addEventListener('click', function () { var l2 = opsPestana(); observar(l2, 'Observar ' + l2.length + ' de esta pestaña'); });
    }
    /* Tres formas de observar: todas, las de una pestaña o una sola fila */
    function opsPestana() { return E.g ? opsObservar(c, c.filas.filter(function (x) { return grupo(x.r) === E.g; })) : []; }
    function botonPestana() {
      if (!vivo || !X.puedeEditar()) return '';
      var n = opsPestana().length;
      return n ? '<div class="fila-acc mb"><button class="btn sec" id="cnObsTab">Observar las ' + entero(n) + ' de esta pestaña</button></div>' : '';
    }
    function marcar() {
      if (!vivo || !X.puedeEditar()) return;
      c.filas.forEach(function (x) { x._obs = -1; });
      opsObservar(c).forEach(function (o) { o.fila._obs = c.filas.indexOf(o.fila); });
    }
    function aceptar(x) {
      if (!x || !puedeAceptar(x)) { X.aviso('Esa factura ya está verificada o no se puede aceptar.'); return; }
      var min = desdeCuando(x.semana);
      X.confirmar('Aceptar la factura N.º ' + esc(x.num || 's/n'), '<b>' + esc(x.nombre || x.nom || '') + '</b> · ' + esc(X.semanaCorta(x.semana)) + ' · ' + bs(x.imp) +
        '<br>Se emitió el <b>' + esc(X.fecha(x.fecha)) + '</b>' + (min ? ', antes del ' + esc(X.fecha(min)) : '') + ', pero está en el Excel de Impuestos con el mismo importe del pago. Queda <b>verificada</b> (con la nota de que se aceptó a mano) y su pago puede entrar a la planilla.', function () {
        aplicar(c, opsAceptar(c, x), 'aceptadas', 'Aceptó factura emitida antes de tiempo: ' + (x.nombre || x.nom || '') + ' · ID ' + x.id + ' · ' + x.semana + ' · N.º ' + (x.num || 's/n') + ' · ' + bs(x.imp) + ' · emitida ' + X.fecha(x.fecha), function () {
          x.aceptada = true; x.observada = false; marcar(); tabla();
        });
      }, 'Aceptar igual');
    }
    function observar(ops, titulo) {
      if (!ops.length) return;
      var internas = ops.filter(function (o) { return o.interna; }).length, avisos = ops.length - internas;
      X.confirmar(titulo, (avisos ? '<b>' + entero(avisos) + '</b> repartidores verán el motivo en «Mis facturas», y queda en su ficha de CONTROL y en Conciliaciones → Observaciones. Las que suman varios pagos quedan <b>rechazadas</b>. ' : '') +
        (internas ? '<b>' + entero(internas) + '</b> duplicadas de CONTAX van a Facturación del Panel para que el equipo las anule: <b>al repartidor no se le avisa</b>.' : ''), function () {
        aplicar(c, ops, 'observadas', 'Observó facturas por conciliación', function () {
          ops.forEach(function (o) { o.fila.observada = true; });
          marcar();
          var bo = cu.querySelector('#cnObs'), n = opsObservar(c).length;
          if (bo) { if (n) bo.textContent = 'Observar todas (' + entero(n) + ')'; else bo.remove(); }
          tabla();
        });
      }, 'Observar');
    }
    filtros.querySelector('#cnBus').addEventListener('input', X.debounce(function (e) { E.buscar = filtros.querySelector('#cnBus').value; if (E.buscar) E.g = ''; E.pag = 0; tabla(); }, 200));
    filtros.querySelector('#cnRes').addEventListener('change', function (e) { E.res = e.target.value; if (E.res) E.g = ''; E.pag = 0; tabla(); });
    filtros.querySelector('#cnCont').addEventListener('change', function (e) { E.cont = e.target.value; E.pag = 0; tabla(); });
    filtros.querySelector('#cnCarga').addEventListener('change', function (e) { E.carga = e.target.value; E.pag = 0; tabla(); });
    filtros.querySelector('#cnSem').addEventListener('change', function (e) { E.sem = e.target.value; E.pag = 0; tabla(); });
    marcar();
    tabla();
    cu.querySelectorAll('[data-kc]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-kc'), res = RES[k] ? k : '';
        E.g = res ? '' : k; E.res = res; E.pag = 0;
        filtros.querySelector('#cnRes').value = res;
        cu.querySelectorAll('[data-kc]').forEach(function (o) { o.classList.toggle('activo', o === b); });
        tabla(); zona.scrollIntoView({ block: 'start' });
      });
    });
    var dv = cu.querySelector('#cnDupVer'), dp = cu.querySelector('#cnDupPanel');
    if (dv) dv.addEventListener('click', function () {
      E.g = 'demas'; E.res = ''; E.cont = 'CONTAX'; E.pag = 0;
      filtros.querySelector('#cnRes').value = ''; filtros.querySelector('#cnCont').value = 'CONTAX';
      tabla(); zona.scrollIntoView({ block: 'start' });
    });
    if (dp) dp.addEventListener('click', function () {
      var l = dupsPanel(c); if (!l.length) return;
      X.confirmar('Mandar al Panel', 'Se mandan <b>' + entero(l.length) + '</b> facturas a Facturación del Panel para que el equipo las anule. <b>Al repartidor no se le avisa.</b>', function () {
        mandarDups(l, function () {
          l.forEach(function (x) { x.observada = true; });
          marcar();
          var caja = cu.querySelector('#cnDupCaja'); if (caja) caja.remove();
          var bo = cu.querySelector('#cnObs'), n = vivo ? opsObservar(c).length : 0;
          if (bo) { if (n) bo.textContent = 'Observar todas (' + entero(n) + ')'; else bo.remove(); }
          tabla();
        });
      }, 'Mandar');
    });
    cu.querySelector('#cnExc').addEventListener('click', function () { exportar(c, visibles()); });
    var bv = cu.querySelector('#cnVer');
    if (bv) bv.addEventListener('click', function () {
      X.confirmar('Registrar ' + verif.length + ' facturas verificadas', 'Quedan como <b>verificadas en Impuestos</b> y aprobadas. El repartidor las ve en su portal. Las que no subió se registran solas y las de CONTAX se completan con el N.º, el NIT y la autorización del Excel.', function () {
        aplicar(c, verif, 'aplicadas', 'Registró facturas verificadas', function () { bv.remove(); });
      }, 'Registrar');
    });
    var bo = cu.querySelector('#cnObs');
    if (bo) bo.addEventListener('click', function () { var l2 = opsObservar(c); observar(l2, 'Observar ' + l2.length + ' facturas'); });
  }

  /* ── Entrada: lo llama «Cruzar con Impuestos» de Facturas ── */
  function conciliar(filas, cols, archivo) {
    if (!D.facturas || !D.hist || !D.bdyango || !(D.bdyango.lista || []).length) { X.aviso('Todavía están cargando los datos. Espera unos segundos y vuelve a intentar.'); return; }
    X.clasicos(true, 'Arquímedes está cruzando el Excel con los pagos…');
    contexto().then(function (ctx) {
      var c = cruzar(leerFilas(filas, cols), ctx); c.archivo = archivo;
      return (X.puedeEditar() ? guardar(c, archivo) : Promise.resolve('')).then(function (id) { c._id = id; C.lista = null; return c; });
    }).then(function (c) {
      X.clasicos(false);
      X.cajon('Resultado de la conciliación', esc(archivo) + ' · ' + esc(periodoDe(c)), '', function (cu, cerrar) { pintar(cu, c, cerrar, true); });
    }).catch(function (e) { console.error(e); X.clasicos(false); X.aviso('No se pudo hacer el cruce. Revisa tu conexión o tus permisos.'); });
  }

  /* ── Página Conciliaciones ── */
  var C = { lista: null, leyendo: false, error: '' };
  function cargarLista() {
    if (C.leyendo) return; C.leyendo = true;
    X.dbC.collection('cruces').orderBy('cuando', 'desc').limit(60).get().then(function (q) {
      C.lista = q.docs.map(function (d) { return Object.assign({ _id: d.id }, d.data()); }); C.leyendo = false; C.error = ''; X.refrescar();
    }, function (e) { console.error(e); C.leyendo = false; C.lista = []; C.error = 'No se pudo leer la lista.'; X.refrescar(); });
  }
  function abrir(c) {
    if (!c.partes) { X.aviso('Este cruce es anterior: solo se guardó su resumen.'); return; }
    X.cajon('Conciliación del ' + X.fecha(c.cuando), esc(c.archivo || '') + ' · ' + esc(periodoDe(c)) + ' · ' + esc(c.quien || ''), X.cargaN('Trayendo las filas', ''), function (cu, cerrar) {
      leerFilasGuardadas(c).then(function (filas) {
        pintar(cu, { filas: filas, resumen: c, archivo: c.archivo, desde: c.desde, hasta: c.hasta, _id: c._id }, cerrar, false);
      }, function (e) { console.error(e); cu.innerHTML = X.vacio('No se pudieron leer las filas', 'Revisa tu conexión.'); });
    });
  }
  /* ── Observaciones: el resumen de los casos, siempre a mano ── */
  var O = { vista: 'lista', buscar: '', caso: '', pag: 0 };
  function observadas() {
    X.nombresFacturas();
    return (D.facturas || []).filter(function (f) { return f.estado === 'observada' || f.estado === 'rechazada'; }).sort(function (a, b) { return (X.aFecha(b.revisado) || 0) - (X.aFecha(a.revisado) || 0); });
  }
  function observacionesDe(id) { return observadas().filter(function (f) { return String(f.id) === String(id); }); }
  function casoDe(f) { return f.caso && RES[f.caso] ? RES[f.caso][1] : 'Otra observación'; }
  var COLS_OBS = [
    { t: 'Observada', html: function (f) { return X.fechaHora(f.revisado) + '<span class="sub">' + esc(f.revisadoPor || '') + '</span>'; } },
    { t: 'Repartidor', html: function (f) { return '<b>' + esc(f.nombre || '—') + '</b><span class="sub num">ID ' + esc(f.id) + '</span>'; } },
    { t: 'Factura', html: function (f) { return '<b class="num">N.º ' + esc(f.numero || 's/n') + '</b><span class="sub">' + X.fecha(f.fechaEmision) + (f.nitEmisor ? ' · NIT ' + esc(f.nitEmisor) : '') + '</span>'; } },
    { t: 'Importe', clase: 'monto', html: function (f) { return '<b>' + bs(f.importe) + '</b>'; } },
    { t: 'Semana', html: function (f) { var l = (f.semanas || []).concat(f.semanasAntes || []); return l.length ? esc(l.map(X.semanaCorta).join(', ')) : '<span class="muted">—</span>'; } },
    { t: 'Caso', html: function (f) { return X.chip(f.estado === 'rechazada' ? 'mal' : 'pend', casoDe(f)); } },
    { t: 'Motivo que ve el repartidor', html: function (f) { return esc(f.motivo || '—'); } }
  ];
  function obsFiltradas() {
    var b = X.normal(O.buscar);
    return observadas().filter(function (f) {
      if (!X.esFijo(f.id)) return false;
      if (O.caso && casoDe(f) !== O.caso) return false;
      return !b || X.normal([f.nombre, f.razonEmisor, f.id, f.nitEmisor, f.numero, f.motivo, f.autorizacion, X.celularDe(f.id), formasImporte(f.importe)].join(' ')).indexOf(b) >= 0;
    });
  }
  function obsTabla() { var l = obsFiltradas(); return '<p class="muted mb">' + entero(l.length) + ' observaciones · ' + bs(X.redondear(l.reduce(function (s, f) { return s + (Number(f.importe) || 0); }, 0))) + '</p>' + (l.length ? X.tabla(COLS_OBS, l, { clic: true, tam: 100, pag: O.pag }) : X.vacio('No hay observaciones con estos filtros', '')); }
  function obsHTML() {
    var casos = {}; observadas().forEach(function (f) { var c = casoDe(f); casos[c] = (casos[c] || 0) + 1; });
    return '<div class="herr"><div class="buscar">' + ic('buscar') + '<input type="search" id="obBus" placeholder="Buscar por nombre, razón social, ID, celular, NIT, N.º, autorización o importe" value="' + esc(O.buscar) + '"></div>' +
      '<select id="obCaso" aria-label="Filtrar por caso"><option value="">Todos los casos</option>' + Object.keys(casos).sort().map(function (k) { return '<option value="' + esc(k) + '"' + (O.caso === k ? ' selected' : '') + '>' + esc(k) + ' (' + entero(casos[k]) + ')</option>'; }).join('') + '</select>' +
      '<button class="btn sec" id="obExc">' + ic('descargar') + 'Excel</button></div><div id="obZona">' + obsTabla() + '</div>';
  }
  function obsEnlazar(el) {
    var zona = el.querySelector('#obZona');
    var pintarObs = function () {
      zona.innerHTML = obsTabla(); var l = obsFiltradas();
      zona.querySelectorAll('[data-pag]').forEach(function (b) { b.addEventListener('click', function () { O.pag = Number(b.getAttribute('data-pag')); pintarObs(); }); });
      zona.querySelectorAll('tr[data-fila]').forEach(function (tr) { tr.addEventListener('click', function () { var f = l[Number(tr.getAttribute('data-fila'))]; if (f) X.abrirFactura(f._id); }); });
    };
    pintarObs();
    el.querySelector('#obBus').addEventListener('input', X.debounce(function () { O.buscar = el.querySelector('#obBus').value; O.pag = 0; pintarObs(); }, 200));
    el.querySelector('#obCaso').addEventListener('change', function (e) { O.caso = e.target.value; O.pag = 0; pintarObs(); });
    el.querySelector('#obExc').addEventListener('click', function () {
      X.excel([{ nombre: 'Observaciones', filas: [['Observada', 'Por', 'ID', 'Repartidor', 'N.º factura', 'Fecha factura', 'NIT', 'Importe', 'Semana', 'Caso', 'Estado', 'Motivo']].concat(obsFiltradas().map(function (f) {
        return [X.fechaHora(f.revisado), f.revisadoPor || '', f.id, f.nombre, f.numero, f.fechaEmision, f.nitEmisor || '', Number(f.importe) || 0, (f.semanas || []).concat(f.semanasAntes || []).join(', '), casoDe(f), f.estado === 'rechazada' ? 'Rechazada' : 'Observada', f.motivo || ''];
      })) }], 'Observaciones-' + X.hoyISO());
    });
  }
  X.pagina('conciliaciones', {
    t: 'Conciliaciones', i: 'cruzar', orden: 2.5, sec: 'Operación',
    render: function () {
      var cab = X.titulo('Conciliaciones', 'Cada Excel de Impuestos Nacionales que se cargó, con todas sus filas, y el resumen de las facturas observadas.');
      var pest = '<div class="pestanas">' + [['lista', 'Excel cargados'], ['obs', 'Observaciones']].map(function (p) { return '<button aria-selected="' + (O.vista === p[0]) + '" data-cv="' + p[0] + '">' + p[1] + (p[0] === 'obs' ? ' <em class="num">' + entero(observadas().length) + '</em>' : '') + '</button>'; }).join('') + '</div>';
      if (O.vista === 'obs') return cab + '<div class="card">' + pest + (D.facturas ? obsHTML() : X.cargaN('Trayendo las facturas', '')) + '</div>';
      if (!C.lista) { cargarLista(); return cab + X.cargaN('Trayendo las conciliaciones', ''); }
      if (!C.lista.length) return cab + '<div class="card">' + pest + X.vacio(C.error || 'Todavía no hay conciliaciones', 'Se cargan desde Facturas → «Cruzar con Impuestos».') + '</div>';
      var v = function (x, k) { return x.partes ? entero(x[k] || 0) : '<span class="muted">—</span>'; };
      return cab + '<div class="card">' + pest + X.tabla([
        { t: 'Fecha', html: function (x) { return X.fechaHora(x.cuando) + '<span class="sub">' + esc(x.quien || '') + '</span>'; } },
        { t: 'Archivo', html: function (x) { return '<b>' + esc(x.archivo || '—') + '</b><span class="sub">' + esc(periodoDe(x)) + '</span>'; } },
        { t: 'En el Excel', clase: 'monto', html: function (x) { return entero(x.filasExcel || 0); } },
        { t: 'Repartidores', clase: 'monto', html: function (x) { return v(x, 'repartidores'); } },
        { t: 'Otros', clase: 'monto', html: function (x) { return v(x, 'otros'); } },
        { t: 'Coinciden', clase: 'monto', html: function (x) { return entero(x.coinciden || 0); } },
        { t: 'No cuadran', clase: 'monto', html: function (x) { return v(x, 'noCuadran'); } },
        { t: 'Duplicadas', clase: 'monto', html: function (x) { return v(x, 'deMas'); } },
        { t: 'Registradas', clase: 'monto', html: function (x) { return v(x, 'aplicadas'); } },
        { t: 'Observadas', clase: 'monto', html: function (x) { return v(x, 'observadas'); } }
      ], C.lista, { clic: true, tam: 60 }) + '</div>';
    },
    despues: function (el) {
      el.querySelectorAll('[data-cv]').forEach(function (b) { b.addEventListener('click', function () { O.vista = b.getAttribute('data-cv'); X.refrescar(); }); });
      if (O.vista === 'obs') { if (el.querySelector('#obZona')) obsEnlazar(el); return; }
      el.querySelectorAll('tr[data-fila]').forEach(function (tr) { tr.addEventListener('click', function () { var c = C.lista[Number(tr.getAttribute('data-fila'))]; if (c) abrir(c); }); });
    }
  });

  X.conciliacion = { conciliar: conciliar, observacionesDe: observacionesDe, casoDe: casoDe, _puro: { nuevaFactura: nuevaFactura, contadorVivo: contadorVivo, cruzar: cruzar, opsObservar: opsObservar, contexto: contexto, pintar: pintar, leerFilas: leerFilas, desdeCuando: desdeCuando, esSuma: esSuma, limpiaNum: limpiaNum, fechaRCV: fechaRCV } };
})();
