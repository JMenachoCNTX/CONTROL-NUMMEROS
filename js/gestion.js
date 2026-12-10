/* ══════════════════════════════════════════════════════════
   CONTROL · NUMMEROS — CONTAX y Sistema
   Clientes CONTAX (con sus accesos), Excepciones de pago, Equipo,
   Bitácora y Ayuda. Esto vive en el proyecto propio de CONTROL:
   los repartidores nunca lo ven.
   ══════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var X = window.CTRL, S = X.S, D = X.D, C = X.C;
  var esc = X.esc, ic = X.ic, entero = X.entero, bs = X.bs;

  /* ══════════ CLIENTES CONTAX ══════════
     Son los clientes «Activos» de Panel NUMMEROS → Clientes (colección `bdclientes` de crm-contax).
     Se editan en el Panel; aquí solo se ven, y se reconoce cuáles son repartidores de Yango
     (por NIT o celular, cruzando con BDYango y el portal). */
  var CL = { buscar: '', filtro: 'todos', ciudad: '', pag: 0 };
  var cargandoPanel = null;
  function cargarPanelClientes(forzar) {
    if (cargandoPanel && !forzar) return cargandoPanel;
    if (forzar) D.panelClientes = null;
    // Con copia local: solo se leen los clientes con «_upd» nuevo (el Panel lo pone en cada cambio). Antes se leía toda la base cada vez.
    var col = X.dbPn.collection('bdclientes');
    cargandoPanel = X.leerConCopia('bdclientes', { completa: col, cambios: col, campo: '_upd', dueno: S.panelUsuario && S.panelUsuario.uid }).then(function (res) {
      var l = [];
      Object.keys(res.docs).forEach(function (id) { if (id === '_meta') return; var x = res.docs[id]; x._id = id; l.push(x); });
      D.panelClientes = { lista: l, leido: new Date() };
      escucharEnVivo('bdclientes');
    }, function (e) { console.warn('Clientes del Panel:', e); D.panelClientes = { lista: [], error: 'No se pudo leer la base de clientes del Panel. Revisa que tu usuario del Panel tenga permiso para ver Clientes.' }; })
      .then(function () { if (/^(clientes|facturas|pagos|tablero)$/.test(S.pagina) && !document.querySelector('.velo')) X.refrescar(); });
    return cargandoPanel;
  }
  // Valor de una columna de BDCONTAX aunque el título tenga número adelante («2. NIT»)
  function pv(x, titulo) {
    var t = X.normal(titulo);
    for (var k in x) if (X.normal(String(k).replace(/^\s*\d+\s*[.\-)]\s*/, '')) === t) return String(x[k] == null ? '' : x[k]).trim();
    return '';
  }
  var digitos = function (v, n) { var d = String(v || '').replace(/\D/g, ''); return n ? d.slice(-n) : d; };
  function activosPanel() {
    var P = D.panelClientes; if (!P || !P.lista) return [];
    var porNit = {}, porCel = {};
    ((D.bdyango && D.bdyango.lista) || []).forEach(function (y) { if (y.nit) porNit[digitos(y.nit)] = y; if (y.telefono) porCel[digitos(y.telefono, 8)] = porCel[digitos(y.telefono, 8)] || y; });
    if (D.repartidores) X.lista().forEach(function (r) { var c = digitos(r.celular, 8); if (c) porCel[c] = r; });
    return P.lista.filter(function (x) { return /^(ACTIVO|SUSCRIPCION (DE )?FACTURACION)$/.test(X.normal(pv(x, 'Estado Usuario'))); }).map(function (x) {
      var c = { x: x, nombre: pv(x, 'NOMBRE') || pv(x, 'Nombre o Razón Social'), codigo: pv(x, 'Codigo de ID'), nit: pv(x, 'NIT'), ci: pv(x, 'C.I.'), celular: pv(x, 'Celular'),
        usuario: pv(x, 'Usuario'), clave: pv(x, 'Contraseña'), claveSiat: pv(x, 'Contraseña SIAT'), brinda: pv(x, 'Brinda Servicios A'), costo: pv(x, 'Costo Servicio Mensual') };
      var y = (c.nit && porNit[digitos(c.nit)]) || (digitos(c.celular, 8).length === 8 && porCel[digitos(c.celular, 8)]) || porNombre(c.nombre);
      c.idYango = y ? String(y.id) : '';
      return c;
    });
  }
  /* Respaldo por nombre (muchos repartidores no tienen NIT en BDYango y cambian de celular):
     todas las palabras del nombre del repartidor (mín. 2) están en el nombre del cliente, y es uno solo */
  var NOM = { clave: '', idx: null };
  function palabras(t) { return X.normal(t).split(/[^A-Z]+/).filter(function (w) { return w.length >= 3; }); }
  function porNombre(nombre) {
    if (!D.repartidores || !nombre) return null;
    var bl = (D.bdyango && D.bdyango.lista) || [], clave = D.repartidores.size + '|' + bl.length;
    if (NOM.clave !== clave) {
      NOM.idx = {}; NOM.clave = clave;
      var porId = {}, poner = function (r, n) { var p = palabras(n); if (p.length >= 2) (NOM.idx[p[0]] = NOM.idx[p[0]] || []).push({ r: r, p: p }); };
      D.repartidores.forEach(function (r) { porId[r.id] = r; poner(r, r.nombre); });
      // También el nombre de BDYango: a veces la ficha del robot lo tiene mal escrito (ej. «Ilcha» / «Ilicha»)
      bl.forEach(function (y) { if (y.nombre) poner(porId[y.id] || y, y.nombre); });
    }
    var mias = palabras(nombre), hay = {}, cands = [];
    mias.forEach(function (w) { hay[w] = 1; });
    mias.forEach(function (w) { (NOM.idx[w] || []).forEach(function (x) { if (cands.indexOf(x) < 0 && x.p.every(function (q) { return hay[q]; })) cands.push(x); }); });
    var ids = {}; cands.forEach(function (x) { ids[x.r.id] = x.r; });
    var k = Object.keys(ids); return k.length === 1 ? ids[k[0]] : null;
  }
  /* Clientes CONTAX por ID de Yango (para «CONTAX debe emitir» y la lista de facturación) */
  var MAPA = { clave: '', m: {}, n: {}, act: [] };
  function porIdYango() {
    var P = D.panelClientes; if (!P || !P.lista) return {};
    var clave = (P.leido ? P.leido.getTime() : 0) + '|' + ((D.bdyango && D.bdyango.lista) || []).length + '|' + (D.repartidores ? D.repartidores.size : 0) + '|' + (D.padron ? 1 : 0);
    if (MAPA.clave !== clave) {
      MAPA.m = {}; MAPA.n = {}; MAPA.act = activosPanel();
      MAPA.act.forEach(function (c) { if (c.idYango) MAPA.m[c.idYango] = c; c.pal = palabras(c.nombre); });
      MAPA.clave = clave;
    }
    return MAPA.m;
  }
  /* Igual que el Panel (Facturación → Repartidores Yango): si no salió por ID, se busca desde el repartidor.
     Todas las palabras de su nombre (mín. 2) están en el nombre del cliente. Sirve cuando el repartidor tiene más de un ID. */
  function porRepartidor(r) {
    var m = porIdYango(), id = String(r.id || ''); if (m[id]) return m[id];
    if (id in MAPA.n) return MAPA.n[id];
    var tam = function (c) { return Object.keys(c.pal.reduce(function (o, w) { o[w] = 1; return o; }, {})).length; };
    var buscar = function (nombre) {
      var p = palabras(nombre); if (p.length < 2) return null;
      var l = (MAPA.act || []).filter(function (c) { return p.every(function (w) { return c.pal.indexOf(w) >= 0; }); });
      if (l.length > 1) l = l.filter(function (c) { return tam(c) === p.length; });
      return l.length && l.every(function (c) { return tam(c) === tam(l[0]); }) ? l[0] : null;
    };
    // Con el nombre de la ficha y, si no sale, con el de BDYango (puede estar escrito distinto)
    var y = ((D.bdyango && D.bdyango.lista) || []).filter(function (b) { return b.id === id; })[0];
    return (MAPA.n[id] = buscar(r.nombre) || (y && y.nombre && X.normal(y.nombre) !== X.normal(r.nombre) ? buscar(y.nombre) : null) || porOtroId(id, m, [r.nombre, y && y.nombre]));
  }
  /* Un mismo repartidor puede tener 2 ID (uno por ciudad). Si otro ID con su mismo CI o NIT (BDYango o base propia)
     es cliente CONTAX, este también lo es: así se le emiten las facturas de ambos ID. */
  var HER = { clave: '', idx: {} };
  function otrosIds(id) {
    var bl = (D.bdyango && D.bdyango.lista) || [], pm = D.padron || {}, clave = bl.length + '|' + (D.padron ? 1 : 0);
    if (HER.clave !== clave) {
      HER.clave = clave; HER.idx = {}; HER.de = {};
      var pon = function (x) {
        if (!x || !x.id) return;
        var ci = String(x.ci || '').replace(/\D/g, ''), nit = String(x.nit || '').replace(/\D/g, ''), k = [];
        if (ci.length >= 5) k.push('C' + ci);
        if (nit.length >= 5) k.push('N' + nit);
        k.forEach(function (c) { var l = HER.idx[c] || (HER.idx[c] = []); if (l.indexOf(String(x.id)) < 0) l.push(String(x.id)); });
        HER.de[String(x.id)] = (HER.de[String(x.id)] || []).concat(k);
      };
      Object.keys(pm).forEach(function (k) { pon(pm[k]); });
      bl.forEach(pon);
    }
    var otros = {};
    (HER.de[id] || []).forEach(function (c) { (HER.idx[c] || []).forEach(function (o) { if (o !== id) otros[o] = 1; }); });
    return Object.keys(otros);
  }
  /* Además del CI o NIT, deben coincidir al menos 2 palabras del nombre (hay CI/NIT repetidos entre personas distintas) */
  function porOtroId(id, m, nombres) {
    var mias = {}; (nombres || []).forEach(function (n) { palabras(n).forEach(function (w) { mias[w] = 1; }); });
    var l = otrosIds(id);
    for (var i = 0; i < l.length; i++) {
      var c = m[l[i]]; if (!c) continue;
      var comunes = (c.pal || palabras(c.nombre)).filter(function (w, k, a) { return mias[w] && a.indexOf(w) === k; }).length;
      if (comunes >= 2) return c;
    }
    return null;
  }
  /* ══════════ COBERTURA: LO QUE EL CLIENTE PAGÓ (igual que el Panel v153) ══════════
     Un pago cubre las facturas de las semanas cargadas en CONTROL hasta el mes de ese pago (también las atrasadas).
     Mes cubierto de cada recepción (crm-contax/recepciones, solo Facturación y Declaración) = el mayor entre el mes en que pagó,
     el mes en que se recepcionó y el período: facturación del mes M → M; declaración del período P → P+1 (se paga al mes siguiente).
     No cuentan las eliminadas, rechazadas ni las de deudor. Una semana la emite CONTAX si mes cubierto ≥ mes en que se cargó.
     A los dados de baja (reconocidos por NIT o celular) solo se les emite si pagaron desde oct-2026.
     Las semanas en que CONTAX «desistió» (Panel → emisionContax.desistida) las debe traer el repartidor. */
  var MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
  var txtN = function (t) { return String(t == null ? '' : t).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); };
  var mesBO = function (ms) { return ms && !isNaN(ms) ? new Date(ms - 4 * 3600e3).toISOString().slice(0, 7) : ''; };
  function periodoRec(r) {   // = recPeriodoKey del Panel
    if (r.periodoTipo === 'mes' && r.periodoMes && r.periodoAnio) return r.periodoAnio + '-' + String(r.periodoMes).padStart(2, '0');
    var t = txtN(r.mesRecepcion).replace('SETIEMBRE', 'SEPTIEMBRE'), mi = -1;
    MESES.forEach(function (m, i) { if (mi < 0 && t.indexOf(m) >= 0) mi = i; });
    if (mi < 0) return '';
    var y = (t.match(/20\d{2}/) || [])[0];
    if (!y) { var yy = t.match(/[./>\-\s](\d{2})\b/); if (yy) y = '20' + yy[1]; }
    if (!y) {
      var f = String(r.fechaISO || ''), fy = Number(f.slice(0, 4)), fm = Number(f.slice(5, 7)); if (!fy) return '';
      var ref = fy * 12 + (fm - 1); y = [fy + 1, fy, fy - 1].filter(function (c) { return c * 12 + mi <= ref + 1; })[0];
    }
    return y + '-' + String(mi + 1).padStart(2, '0');
  }
  function categoriaRec(r) {   // = recCatDe del Panel
    if (r.tipo) return r.tipo;
    var s = txtN((r.servicio || r.servicioNombre || '') + ' ' + (r.detalleServicio || ''));
    if (/ACTIVACION EN YANGO/.test(s)) return 'declaracion';
    if (/FACTURAC/.test(s)) return 'facturacion';
    if (/BALANCE|EEFF|ESTADO FINANC|SERVICIOS CONTABLES/.test(s)) return 'eeff';
    if (/TRAMITE|MATRICULA|ROE|SEPREC|ACTUALIZ/.test(s)) return 'tramite';
    if (/DECLARAC|MENSUAL|DDJJ|FORM 110|RC IVA/.test(s)) return 'declaracion';
    return 'otro';
  }
  var mesSig = function (p) { var a = p.split('-').map(Number); return a[1] === 12 ? (a[0] + 1) + '-01' : a[0] + '-' + String(a[1] + 1).padStart(2, '0'); };
  function mesCubre(r) {
    if (r.eliminado || r.tipoPago === 'DEUDOR' || r.estadoDeuda === 'con_deuda' || r.estado === 'rechazado' || (r.pasarela && r.pasarela.estado === 'rechazado')) return '';
    var cat = categoriaRec(r); if (cat !== 'facturacion' && cat !== 'declaracion') return '';
    var per = periodoRec(r);
    return [String(r.fechaPago || '').slice(0, 7), mesBO(Date.parse(r.fechaISO || '')), per ? (cat === 'facturacion' ? per : mesSig(per)) : '']
      .filter(function (m) { return /^\d{4}-\d{2}$/.test(m); }).sort().pop() || '';
  }
  function reducirRec(r) { var m = mesCubre(r); return m ? { m: m, n: digitos(r.nit), c: String(r.clienteId || '').trim(), _upd: r._upd || 0 } : { _upd: r._upd || 0 }; }
  function armarCobertura(docs) {
    var max = {};
    Object.keys(docs).forEach(function (id) {
      var x = docs[id]; if (!x.m) return;
      [x.n, x.c ? 'id:' + x.c : ''].forEach(function (k) { if (k && (!max[k] || max[k] < x.m)) max[k] = x.m; });
    });
    D.cobertura = { max: max, leido: new Date(), docs: docs };
  }
  /* v2.4.94 · EN VIVO: fichas (bdclientes) y pagos (recepciones) del Panel. Después de la lectura inicial se escuchan solo los
     documentos con «_upd» nuevo (el Panel y la pasarela lo ponen en cada cambio): un pago de la pasarela o un cliente que pasa a
     «Activo» se ve en CONTROL en segundos, sin recargar. Margen de 10 min por el reloj de cada computadora. */
  var VIVO = {}, pintarVivo = null;
  function repintarVivo() {
    clearTimeout(pintarVivo);
    pintarVivo = setTimeout(function () {
      if (/^(clientes|facturas|pagos|tablero)$/.test(S.pagina) && !document.querySelector('.velo')) X.refrescar();
    }, 1500);
  }
  function escucharEnVivo(nombre) {
    if (VIVO[nombre] || !X.dbPn || !S.panelUsuario) return;
    VIVO[nombre] = X.dbPn.collection(nombre).where('_upd', '>', Date.now() - 600000).onSnapshot(function (q) {
      var cambios = q.docChanges(); if (!cambios.length) return;
      var huboCambio = false;
      if (nombre === 'bdclientes') {
        var P = D.panelClientes; if (!P || !P.lista) return;
        var porId = {}; P.lista.forEach(function (x, i) { porId[x._id] = i; });
        var l = P.lista.slice();
        cambios.forEach(function (c) {
          var id = c.doc.id; if (id === '_meta') return;
          if (c.type === 'removed') return;   // un borrado se refleja en la próxima lectura completa
          var x = c.doc.data(); x._id = id;
          var antes = id in porId ? l[porId[id]] : null;
          if (antes && antes._upd === x._upd) return;   // ya estaba igual (primera lectura)
          if (id in porId) l[porId[id]] = x; else { porId[id] = l.length; l.push(x); }
          huboCambio = true;
        });
        if (huboCambio) D.panelClientes = { lista: l, leido: new Date() };
      } else {
        var C = D.cobertura; if (!C || !C.docs) return;
        var docs = Object.assign({}, C.docs);
        cambios.forEach(function (c) {
          if (c.type === 'removed') return;   // sale de la consulta solo si se borró: la próxima lectura completa lo quita
          var r = reducirRec(c.doc.data()), a = docs[c.doc.id];
          if (a && a._upd === r._upd && a.m === r.m) return;
          docs[c.doc.id] = r; huboCambio = true;
        });
        if (huboCambio) armarCobertura(docs);
      }
      if (huboCambio) repintarVivo();
    }, function (e) { console.warn('En vivo (' + nombre + '):', e); VIVO[nombre] = null; });
  }
  var cargandoCob = null;
  function cargarCobertura(forzar) {
    if (cargandoCob && !cargandoCob.listo) return cargandoCob;   // ya terminada: se vuelve a leer (solo lo cambiado, salvo forzar)
    var col = X.dbPn.collection('recepciones');
    // ~11 mil recepciones: se leen todas cada 3 días (como el Panel) y en la copia solo se guarda el mes cubierto; al abrir, solo las cambiadas (_upd)
    var rec = X.leerConCopia('recepciones', { completa: col, cambios: col, campo: '_upd', dias: 3, forzar: forzar, dueno: S.panelUsuario && S.panelUsuario.uid,
      reducir: reducirRec }).then(function (res) {
      armarCobertura(res.docs);
      escucharEnVivo('recepciones');
    }, function (e) { console.warn('Cobertura (recepciones del Panel):', e); D.cobertura = { sin: true }; });
    // Semanas en que CONTAX desistió (Panel → «Desistir»). Las reglas del Portal solo dejan leerlas al administrador.
    var des = X.dbP.collection('emisionContax').where('desistida', '==', true).get().then(function (q) {
      var m = {}; q.forEach(function (d) { var x = d.data(); m[String(x.id) + '|' + x.semana] = x; }); D.desistidas = m;
    }, function () { D.desistidas = null; });
    var p = cargandoCob = Promise.all([rec, des]).then(function () { p.listo = true; if (/^(facturas|pagos|tablero)$/.test(S.pagina) && !document.querySelector('.velo')) X.refrescar(); });
    return cargandoCob;
  }
  // Clientes dados de baja (todos los que no son «Activos») por NIT o celular, para seguir emitiendo lo que ya pagaron
  var INA = { clave: '', nit: {}, cel: {} };
  function inactivoDe(r) {
    var P = D.panelClientes; if (!P || !P.lista) return null;
    var clave = P.leido ? P.leido.getTime() : 0;
    if (INA.clave !== clave) {
      INA.clave = clave; INA.nit = {}; INA.cel = {};
      P.lista.forEach(function (x) {
        if (/^(ACTIVO|SUSCRIPCION (DE )?FACTURACION)$/.test(X.normal(pv(x, 'Estado Usuario')))) return;
        var c = { x: x, nombre: pv(x, 'NOMBRE') || pv(x, 'Nombre o Razón Social'), codigo: pv(x, 'Codigo de ID'), nit: pv(x, 'NIT'), celular: pv(x, 'Celular'), inactivo: true };
        var n = digitos(c.nit), t = digitos(c.celular, 8); if (n) INA.nit[n] = c; if (t.length === 8) INA.cel[t] = c;
      });
    }
    var y = ((D.bdyango && D.bdyango.lista) || []).filter(function (b) { return String(b.id) === String(r.id); })[0] || {};
    var n = digitos(y.nit || r.nit), cels = [digitos(r.celular, 8), digitos(y.telefono, 8)];
    return (n && INA.nit[n]) || INA.cel[cels[0]] || INA.cel[cels[1]] || null;
  }
  /* ¿CONTAX emite la factura de esta semana? r = repartidor, semana = texto de la semana, mes = AAAA-MM en que se cargó ('' = sin dato).
     → { cli, ok (la emite CONTAX), cubre (mes cubierto), sinPago (cliente que no pagó ese mes), desistida } */
  function cobertura(r, semana, mes) {
    var cli = X.clienteDe(r), activo = !!cli;
    if (!cli) cli = inactivoDe(r || {});
    if (!cli) return { cli: null, ok: false };
    var des = (D.desistidas && D.desistidas[String(r.id) + '|' + semana]) || null;
    var C = D.cobertura, cubre = '', paga = true;
    if (cli.x && C && !C.sin) {   // los de la lista propia de CONTROL (sin ficha del Panel) siempre se emiten
      var a = C.max[digitos(cli.nit)] || '', b = cli.codigo ? C.max['id:' + cli.codigo] || '' : '';
      cubre = a > b ? a : b;
      paga = !!cubre && cubre >= (mes || '0000-00') && (activo || cubre >= '2026-10');
    } else if (!activo) paga = !!(C && C.sin);   // sin saber lo pagado, a los dados de baja no se les emite
    return { cli: cli, activo: activo, ok: paga && !des, cubre: cubre, sinPago: !paga, desistida: des };
  }
  CTRL.clientesCONTAX = { cargar: cargarPanelClientes, porIdYango: porIdYango, porRepartidor: porRepartidor, otrosIds: otrosIds, cargarCobertura: cargarCobertura, cobertura: cobertura, mesBO: mesBO };
  function filtrarClientes(l) {
    var b = X.normal(CL.buscar);
    return l.filter(function (c) {
      if (!X.esFijo(c.idYango)) return false;
      if (CL.filtro === 'yango' && !c.idYango) return false;
      if (CL.filtro === 'otros' && c.idYango) return false;
      if (CL.ciudad && (c.idYango ? X.ciudadRep(c.idYango) || 'sin' : 'sin') !== CL.ciudad) return false;
      return !b || (X.normal(c.nombre) + ' ' + c.codigo + ' ' + c.nit + ' ' + c.ci + ' ' + c.celular + ' ' + c.idYango + ' ' + X.normal(c.brinda)).indexOf(b) >= 0;
    }).sort(function (a, c) { return X.normal(a.nombre).localeCompare(X.normal(c.nombre)); });
  }
  function secreto(v) {
    if (!v) return '<span class="muted">—</span>';
    return '<span class="secreto"><code>' + esc(v) + '</code><button class="icono-btn" data-copiar="' + esc(v) + '" aria-label="Copiar">' + ic('copiar') + '</button></span>';
  }
  X.pagina('clientes', {
    t: 'Clientes CONTAX', i: 'cliente', sec: 'CONTAX',
    render: function () {
      var P = D.panelClientes;
      var cab = X.titulo('Clientes CONTAX', 'Los clientes «Activos» de Panel NUMMEROS → Clientes' + (P && P.leido ? ' · leídos ' + X.hace(P.leido) : '') + '. Se agregan y corrigen en el Panel; aquí se ven y se marca quiénes son repartidores de Yango.',
        '<a class="btn sec" href="' + esc(C.panelUrl) + '" target="_blank" rel="noopener">' + ic('cliente') + 'Abrir el Panel</a><button class="btn sec" id="recCl">' + ic('recargar') + 'Leer de nuevo</button><button class="btn sec" id="expCl">' + ic('descargar') + 'Excel</button>');
      if (!P) return cab + '<div class="card">' + X.cargaBarra('Clientes', 'Leyendo los clientes del Panel…') + '</div>';
      if (P.error) return cab + '<div class="card">' + X.vacio('No se pudo leer', P.error) + '</div>';
      var todos = activosPanel(), l = filtrarClientes(todos); CL.lista = l;
      var n = { todos: todos.length, yango: todos.filter(function (c) { return c.idYango; }).length };
      n.otros = n.todos - n.yango;
      return cab +
        '<div class="aviso-caja mb">' + ic('candado') + '<div><b>Datos sensibles</b>Las contraseñas se ven completas para poder copiarlas. Solo las ve el equipo; los repartidores no tienen acceso.</div></div>' +
        '<div class="card"><div class="pestanas" role="tablist">' + [['todos', 'Activos'], ['yango', 'Son repartidores de Yango'], ['otros', 'No están en Yango']].map(function (p) {
          return '<button role="tab" aria-selected="' + (CL.filtro === p[0]) + '" data-fcl="' + p[0] + '">' + p[1] + ' <em class="num">' + entero(n[p[0]]) + '</em></button>';
        }).join('') + '</div>' +
        '<div class="herr"><div class="buscar">' + ic('buscar') + '<input type="search" id="bCl" placeholder="Buscar por nombre, código, NIT, CI, celular o ID de Yango" value="' + esc(CL.buscar) + '"></div>' + X.selCiudad('sClCiu', CL.ciudad) + '</div>' +
        (l.length ? X.tabla([
          { t: 'Cliente', html: function (c) { return '<b>' + esc(c.nombre || 'Sin nombre') + '</b><span class="sub num">' + (c.codigo ? 'Código ' + esc(c.codigo) : '') + (c.celular ? ' · ' + esc(c.celular) : '') + '</span>'; } },
          { t: 'Ciudad', html: function (c) { return c.idYango ? X.celdaCiudad(c.idYango) : '<span class="muted">—</span>'; } },
          { t: 'NIT', html: function (c) { return secreto(c.nit); } },
          { t: 'Accesos SIAT', html: function (c) { return (c.usuario ? secreto(c.usuario) + '<br>' : '') + secreto(c.claveSiat || c.clave); } },
          { t: 'Trabaja para', html: function (c) { return esc(c.brinda || '—'); } },
          { t: 'Yango', html: function (c) { return c.idYango ? X.chip('contax', 'ID ' + c.idYango) : '<span class="muted">—</span>'; } }
        ], l, { clic: true, pag: CL.pag }) : X.vacio('Nadie con este filtro')) + '</div>';
    },
    despues: function (el) {
      if (!D.panelClientes) cargarPanelClientes();
      var scl = el.querySelector('#sClCiu'); if (scl) scl.addEventListener('change', function () { CL.ciudad = scl.value; CL.pag = 0; X.refrescar(); });
      var bq = el.querySelector('#bCl'); if (bq) bq.addEventListener('input', X.debounce(function () { CL.buscar = bq.value; CL.pag = 0; X.refrescar(); X.setFoco('#bCl'); }, 300));
      el.querySelectorAll('[data-fcl]').forEach(function (b) { b.addEventListener('click', function () { CL.filtro = b.getAttribute('data-fcl'); CL.pag = 0; X.refrescar(); }); });
      el.querySelectorAll('[data-pag]').forEach(function (b) { b.addEventListener('click', function () { CL.pag = Number(b.getAttribute('data-pag')); X.refrescar(); }); });
      var rc = el.querySelector('#recCl'); if (rc) rc.addEventListener('click', function () { cargarPanelClientes(true); X.refrescar(); });
      el.querySelectorAll('tr[data-fila]').forEach(function (tr) { tr.addEventListener('click', function () { var c = (CL.lista || [])[Number(tr.getAttribute('data-fila'))]; if (c) fichaCliente(c); }); });
      var e = el.querySelector('#expCl');
      if (e) e.addEventListener('click', function () {
        X.excel([{ nombre: 'Clientes CONTAX', filas: [['Código', 'Nombre', 'NIT', 'CI', 'Celular', 'Usuario', 'Contraseña', 'Contraseña SIAT', 'Trabaja para', 'Costo mensual', 'ID Yango', 'Ciudad']].concat((CL.lista || []).map(function (c) {
          return [c.codigo, c.nombre, c.nit, c.ci, c.celular, c.usuario, c.clave, c.claveSiat, c.brinda, c.costo, c.idYango, c.idYango ? X.nombreCiudad(X.ciudadRep(c.idYango)) : ''];
        })) }], 'Clientes-CONTAX-' + X.hoyISO());
      });
    }
  });
  function fichaCliente(c) {
    var x = c.x, html = '<div class="datos">' + Object.keys(x).filter(function (k) { return k.charAt(0) !== '_' && String(x[k] == null ? '' : x[k]).trim(); })
      .sort(function (a, b) { return (parseInt(a, 10) || 99) - (parseInt(b, 10) || 99); })
      .map(function (k) { var t = k.replace(/^\s*\d+\s*[.\-)]\s*/, ''); return '<div class="dato"><small>' + esc(t) + '</small>' + (/contrase|usuario|nit/i.test(t) ? secreto(String(x[k])) : '<b>' + esc(x[k]) + '</b>') + '</div>'; }).join('') + '</div>' +
      (c.idYango ? '<button class="btn" id="clInf">' + ic('persona') + 'Ver informe del repartidor (ID ' + esc(c.idYango) + ')</button>' : '');
    X.cajon(esc(c.nombre || 'Cliente'), 'Cliente activo de CONTAX · datos del Panel NUMMEROS', html, function (cu, cerrar) {
      var b = cu.querySelector('#clInf'); if (b) b.addEventListener('click', function () { cerrar(); X.informe.abrir(c.idYango); });
    });
  }

  /* ══════════ EXCEPCIONES ══════════ */
  function nuevaExcepcion(base) {
    var e = Object.assign({ activa: true, semana: '*', tipo: 'habilitar' }, base || {});
    var conBuscador = !e._id && !e.idYango;
    X.formulario(e._id ? 'Editar excepción' : 'Nueva excepción de pago', 'La excepción hace que esas semanas cuenten como «listas para pagar» aunque falte la factura.', (conBuscador ? [
      { k: 'busRep', tipo: 'nota', t: '<label for="exRep">Buscar repartidor</label><input id="exRep" type="search" autocomplete="off" placeholder="Nombre, NIT o celular"><div class="lista-res" id="exRes"></div>' }
    ] : []).concat([
      { k: 'idYango', t: 'ID de Yango', max: 30, obligatorio: true },
      { k: 'nombre', t: 'Nombre (referencia)', max: 120 },
      { k: 'semana', t: 'Semana', max: 30, ayuda: 'Escribe la semana tal como aparece (por ejemplo SEM42G2026) o * para todas sus semanas.' },
      { k: 'tipo', t: 'Tipo', tipo: 'select', opciones: [['habilitar', 'Habilitar el pago sin factura'], ['contax', 'Factura pendiente de CONTAX (cliente)'], ['otro', 'Otro motivo']] },
      { k: 'motivo', t: 'Motivo', tipo: 'textarea', filas: 2, max: 300, obligatorio: true },
      { k: 'hasta', t: 'Vence el (opcional)', tipo: 'date' },
      { k: 'activa', t: 'Activa', tipo: 'switch' }
    ]), e, function (v) {
      var id = v._id || X.nuevoId();
      var d = { idYango: String(v.idYango).trim(), nombre: v.nombre || '', semana: v.semana || '*', tipo: v.tipo, motivo: v.motivo, hasta: v.hasta || '', activa: !!v.activa, quien: S.usuario.email, actualizado: X.servidor() };
      if (!d.nombre && D.repartidores) { var r = D.repartidores.get(X.idSeguro(d.idYango)); if (r) d.nombre = r.nombre; }
      if (!v._id) { d.creado = X.servidor(); d.creadoPor = S.usuario.email; }
      return X.dbC.collection('excepciones').doc(id).set(d, { merge: true }).then(function () {
        exEnMemoria(d, id); d._id = id; D.excepciones = (D.excepciones || []).filter(function (x) { return x._id !== id; }).concat([d]);
        X.bitacora(v._id ? 'Editó excepción' : 'Creó excepción', d.idYango + ' · ' + d.semana + ' · ' + d.motivo);
        X.ir('excepciones');
      });
    });
    if (conBuscador) buscadorRepartidor();
  }
  /* Al elegir a alguien se llenan solos el ID y el nombre */
  function buscadorRepartidor() {
    var inp = document.querySelector('#exRep'), res = document.querySelector('#exRes');
    var pintar = function () {
      var l = X.informe._puro.buscar(inp.value);
      res.innerHTML = inp.value.trim().length < 2 ? '' : l.length ? l.map(function (x) {
        var cel = X.celularDe(x.id);
        return '<button type="button" class="fila-res" data-rep="' + esc(x.id) + '"><b>' + esc(x.nombre || 'Sin nombre') + '</b><span class="num muted">ID ' + esc(x.id) + (cel ? ' · ' + esc(cel) : '') + '</span></button>';
      }).join('') : '<p class="muted">No encontramos a nadie con ese dato.</p>';
      res.querySelectorAll('[data-rep]').forEach(function (b) {
        b.addEventListener('click', function () {
          document.querySelector('#f_idYango').value = b.getAttribute('data-rep');
          document.querySelector('#f_nombre').value = b.querySelector('b').textContent;
          inp.value = ''; res.innerHTML = '';
          document.querySelector('#f_motivo').focus();
        });
      });
    };
    inp.addEventListener('input', X.debounce(pintar, 250));
    inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') ev.preventDefault(); });
  }
  CTRL.nuevaExcepcion = nuevaExcepcion;

  /* Botón «Habilitar»: excepción de un repartidor sin ir a la página de Excepciones.
     Cubre sus semanas pendientes de hoy; una semana nueva no entra sola. */
  function porHabilitar(id) {
    var r = D.repartidores && D.repartidores.get(X.idSeguro(id));
    if (!r) return null;
    var ev = X.evaluar(r), l = ev.semanas.filter(function (s) { return !s.ok; });
    return l.length ? { r: r, l: l } : null;
  }
  X.botonHabilitar = function (id) {
    return X.puedeEditar() && porHabilitar(id) ? '<button class="btn sec chico" data-habilitar="' + esc(id) + '">Habilitar</button>' : '';
  };
  function habilitar(id) {
    var h = porHabilitar(id); if (!h) { X.aviso('Ya no tiene pagos por habilitar.'); return; }
    var r = h.r, l = h.l.slice().sort(function (a, b) { return X.ordenSemana(a.p.semana) - X.ordenSemana(b.p.semana); });
    var total = X.redondear(l.reduce(function (s, x) { return s + (Number(x.p.importe) || 0); }, 0));
    var mala = l.filter(function (s) { return s.estado === 'observada'; }).length;
    var html = '<form class="fm" novalidate><p class="mb"><b>' + esc(r.nombre || 'Sin nombre') + '</b> · ID ' + esc(r.id) + '</p>' +
      '<p class="mb">' + l.map(function (s) { return esc(X.semanaCorta(s.p.semana)) + ' · ' + X.bs(s.p.importe); }).join('<br>') + '<br><b>Total: ' + X.bs(total) + '</b></p>' +
      (mala ? '<div class="aviso-caja error mb">' + ic('excepcion') + '<div><b>Tiene ' + entero(mala) + ' con factura observada</b>También se habilitan.</div></div>' : '') +
      '<div class="fila"><label for="hbMot">Motivo</label><textarea id="hbMot" rows="2" maxlength="300">Habilitado por CONTAX</textarea></div>' +
      '<p class="login-err" data-err role="alert"></p></form>';
    X.ventana('Habilitar pago', 'Queda en Excepciones y puedes borrarla ahí. Las semanas nuevas no entran solas.', html,
      '<button class="btn sec" data-cerrar>Cancelar</button><button class="btn" data-guardar>Habilitar</button>', function (el, cerrar) {
        var btn = el.querySelector('[data-guardar]'), err = el.querySelector('[data-err]');
        var enviar = function () {
          var motivo = el.querySelector('#hbMot').value.trim();
          if (!motivo) { err.textContent = 'Falta: Motivo'; return; }
          var ultima = l[l.length - 1].p.semana, nid = X.nuevoId();
          var d = { idYango: String(r.id), nombre: r.nombre || '', semana: ultima, yAnteriores: true, tipo: X.clienteDe(r) ? 'contax' : 'habilitar', motivo: motivo, hasta: '', activa: true, quien: S.usuario.email, actualizado: X.servidor() };
          btn.disabled = true;
          d.creado = X.servidor(); d.creadoPor = S.usuario.email;
          X.dbC.collection('excepciones').doc(nid).set(d).then(function () {
            exEnMemoria(d, nid); d._id = nid; D.excepciones = (D.excepciones || []).concat([d]);
            X.bitacora('Habilitó pago', d.idYango + ' · ' + X.semanaCorta(ultima) + ' y anteriores · ' + motivo);
            cerrar(); X.refrescar(); X.aviso('Pago habilitado');
            document.querySelectorAll('[data-habilitar="' + d.idYango + '"]').forEach(function (b) { b.outerHTML = X.chip('ok', 'Habilitado'); });
          }, function (x) { console.error(x); btn.disabled = false; err.textContent = 'No se pudo guardar. Revisa tu conexión o tus permisos.'; });
        };
        btn.addEventListener('click', enviar);
        el.querySelector('form').addEventListener('submit', function (ev) { ev.preventDefault(); enviar(); });
      });
  }
  // Va en filas que se pueden tocar: se atiende antes para que no se abra la ficha
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-habilitar]'); if (!b) return;
    e.stopPropagation(); e.preventDefault(); habilitar(b.getAttribute('data-habilitar'));
  }, true);

  /* Excepción por grupo: un solo registro para todos los clientes CONTAX o todo La Paz. No cubre facturas observadas. */
  var GRUPOS = { contaxAuto: 'Excepciones Contax, Gestionando Facturas', lpzPlazo: 'La Paz · plazo NIT 30 días', contax: 'Clientes CONTAX (que pagaron ese mes)', LPZ: 'La Paz' };
  /* v108 · Automáticas: cubren todas las semanas, pero cada una recién desde el jueves 18:00 siguiente a su carga */
  var AUTO_TXT = {
    contaxAuto: 'Automática: cada jueves a las 18:00, los clientes CONTAX que aún no tienen su factura emitida quedan habilitados. Antes del corte no se liberan.',
    lpzPlazo: 'Automática: cada jueves a las 18:00 habilita a los de La Paz sin factura que están dentro de los ' + X.PLAZO_LPZ + ' días desde su primer pago. Pasado el plazo, sus pagos quedan retenidos (ver «La Paz · plazo NIT»).'
  };
  var MOTIVO_AUTO = { contaxAuto: 'Excepciones Contax, Gestionando Facturas', lpzPlazo: 'La Paz: plazo de ' + X.PLAZO_LPZ + ' días para abrir su NIT' };
  function semanaGrupo(e) {
    if (AUTO_TXT[e.grupo]) return 'Automática · cada jueves 18:00';
    if (!e.semana || e.semana === '*') return 'Todas, también las próximas';
    return X.semanaCorta(e.semana) + (e.yAnteriores ? ' y anteriores' : '');
  }
  /* Qué cambiaría esta regla hoy. Si se edita una existente, se mide sin ella. */
  function impactoGrupo(e, actual) {
    var n = { repartidores: 0, pagos: 0, monto: 0, obs: 0, listos: 0, montoListos: 0 }, porSemana = C.reglaPago === 'semana', antes = actual && actual.activa;
    if (actual) actual.activa = false;
    X.lista().forEach(function (r) {
      var ev = X.evaluar(r), nuevos = 0, trabados = 0, suma = 0;
      ev.semanas.forEach(function (s) {
        if (s.ok) return;
        var cubre = X.cubreGrupo(e, r, s.p), mala = s.f && (s.f.estado === 'observada' || s.f.estado === 'rechazada');
        if (cubre && !mala) { nuevos++; suma += Number(s.p.importe) || 0; return; }
        trabados++; if (cubre) n.obs++;
      });
      if (!nuevos) return;
      n.repartidores++; n.pagos += nuevos; n.monto += suma;
      if (porSemana || !trabados) { n.listos++; n.montoListos += porSemana ? suma : ev.total; }
    });
    if (actual) actual.activa = antes;
    return n;
  }
  function excepcionGrupo(base) {
    if (!D.repartidores) { X.aviso('Espera a que terminen de cargar los datos.'); return; }
    var sem = {};
    X.lista().forEach(function (r) { (r.pendientes || []).forEach(function (p) { sem[p.semana] = 1; }); });
    var semanas = Object.keys(sem).sort(function (a, b) { return X.ordenSemana(b) - X.ordenSemana(a); });
    var e = Object.assign({ grupo: 'contaxAuto', semana: semanas[0] || '*', yAnteriores: true, motivo: '', hasta: '', activa: true }, base || {});
    if (e.semana !== '*' && semanas.indexOf(e.semana) < 0) semanas.unshift(e.semana);
    var html = '<form class="fm" novalidate>' +
      '<div class="fila"><label for="gGrupo">¿A quién?</label><select id="gGrupo">' + Object.keys(GRUPOS).map(function (k) { return '<option value="' + k + '"' + (k === e.grupo ? ' selected' : '') + '>' + GRUPOS[k] + '</option>'; }).join('') + '</select></div>' +
      '<p class="muted mb" id="gAuto"></p>' +
      '<div class="fila" id="gSemFila"><label for="gSem">¿Qué semana?</label><select id="gSem">' + semanas.map(function (s) { return '<option value="' + esc(s) + '"' + (s === e.semana ? ' selected' : '') + '>' + esc(X.semanaCorta(s)) + '</option>'; }).join('') + '<option value="*"' + (e.semana === '*' ? ' selected' : '') + '>Todas, también las próximas</option></select></div>' +
      '<div class="fila" id="gAntFila"><label class="interruptor"><input type="checkbox" id="gAnt"' + (e.yAnteriores ? ' checked' : '') + '>Incluir también sus semanas anteriores pendientes</label></div>' +
      '<div class="fila"><label for="gMot">Motivo</label><textarea id="gMot" rows="2" maxlength="300">' + esc(e.motivo) + '</textarea></div>' +
      '<div class="fila"><label for="gHasta">Vence el (opcional)</label><input id="gHasta" type="date" value="' + esc(e.hasta) + '"></div>' +
      '<div id="gImpacto"></div><p class="login-err" data-err role="alert"></p></form>';
    X.ventana(e._id ? 'Editar excepción por grupo' : 'Excepción por grupo', 'Se aplica solo a los del grupo que no están habilitados. Quien ya tiene su factura verificada no figura con excepción. Las facturas observadas no se liberan.', html,
      '<button class="btn sec" data-cerrar>Cancelar</button><button class="btn" data-guardar>' + (e._id ? 'Guardar' : 'Crear excepción') + '</button>', function (el, cerrar) {
        var q = function (s) { return el.querySelector(s); }, err = q('[data-err]'), btn = q('[data-guardar]');
        var leer = function () { var g = q('#gGrupo').value, s = AUTO_TXT[g] ? '*' : q('#gSem').value; return { grupo: g, semana: s, yAnteriores: s !== '*' && q('#gAnt').checked }; };
        var motAnt = '';
        var pintar = function () {
          var v = leer(), n = impactoGrupo(v, e._id ? e : null), auto = !!AUTO_TXT[v.grupo];
          q('#gAntFila').hidden = v.semana === '*'; q('#gSemFila').hidden = auto;
          q('#gAuto').hidden = !auto; q('#gAuto').textContent = AUTO_TXT[v.grupo] || '';
          var m = q('#gMot'); if (auto && (!m.value.trim() || m.value === motAnt)) { m.value = MOTIVO_AUTO[v.grupo]; motAnt = m.value; }
          q('#gImpacto').innerHTML = '<div class="aviso-caja">' + ic('excepcion') + '<div><b>Se habilitan ' + entero(n.pagos) + ' pagos de ' + entero(n.repartidores) + ' repartidores · ' + X.bs(n.monto) + '</b>' +
            'Quedan listos para pagar: ' + entero(n.listos) + ' repartidores · ' + X.bs(n.montoListos) + '.' +
            (n.repartidores > n.listos ? ' Los demás aún tienen otra semana pendiente.' : '') +
            (n.obs ? ' ' + entero(n.obs) + ' pagos con factura observada no se liberan.' : '') +
            (v.semana === '*' ? ' Seguirá habilitando las semanas nuevas hasta que la apagues o venza.' : '') + '</div></div>';
        };
        ['#gGrupo', '#gSem', '#gAnt'].forEach(function (s) { q(s).addEventListener('change', pintar); });
        pintar();
        var enviar = function () {
          var v = leer(), motivo = q('#gMot').value.trim();
          if (!motivo) { err.textContent = 'Falta: Motivo'; return; }
          var id = e._id || X.nuevoId();
          var d = { grupo: v.grupo, idYango: '', nombre: GRUPOS[v.grupo], semana: v.semana, yAnteriores: v.yAnteriores, tipo: v.grupo === 'contax' || v.grupo === 'contaxAuto' ? 'contax' : 'habilitar', motivo: motivo, hasta: q('#gHasta').value, activa: e.activa !== false, quien: S.usuario.email, actualizado: X.servidor() };
          if (!e._id) { d.creado = X.servidor(); d.creadoPor = S.usuario.email; }
          btn.disabled = true;
          X.dbC.collection('excepciones').doc(id).set(d, { merge: true }).then(function () {
            exEnMemoria(d, id); d._id = id; D.excepciones = (D.excepciones || []).filter(function (x) { return x._id !== id; }).concat([d]);
            X.bitacora(e._id ? 'Editó excepción por grupo' : 'Creó excepción por grupo', d.nombre + ' · ' + semanaGrupo(d) + ' · ' + motivo);
            cerrar(); X.ir('excepciones');
          }, function (x) { console.error(x); btn.disabled = false; err.textContent = 'No se pudo guardar. Revisa tu conexión o tus permisos.'; });
        };
        btn.addEventListener('click', enviar);
        q('form').addEventListener('submit', function (ev) { ev.preventDefault(); enviar(); });
      });
  }
  var EX = { buscar: '', efecto: '', ciudad: '' };
  /* 2.4.98 · Ciudad de una excepción: la del repartidor; por grupo «La Paz» = LPZ; «Clientes CONTAX» = todas las ciudades */
  function ciudadEx(e) { return e.grupo ? (e.grupo === 'contax' || e.grupo === 'contaxAuto' ? '*' : e.grupo === 'lpzPlazo' ? 'LPZ' : e.grupo) : (X.ciudadRep(e.idYango) || ''); }
  /* Qué hace hoy cada excepción: cuántos pagos pendientes libera de verdad.
     usa[id] = pagos que libera; ya[id] = pagos que cubre pero ya tenían su factura (no hacía falta). */
  function efectoExcepciones(l) {
    var usa = {}, bs = {}, ya = {};
    var mirar = function (r) { X.evaluar(r).semanas.forEach(function (s) {
      if (!s.ex) return; var k = s.ex._id;
      if (s.estado === 'excepcion') { usa[k] = (usa[k] || 0) + 1; bs[k] = (bs[k] || 0) + (Number(s.p.importe) || 0); } else ya[k] = (ya[k] || 0) + 1;
    }); };
    if (l.some(function (e) { return e.grupo; })) X.lista().forEach(mirar);
    else { var vistos = {}; l.forEach(function (e) { var r = D.repartidores && D.repartidores.get(X.idSeguro(String(e.idYango || '').trim())); if (r && !vistos[r.uid]) { vistos[r.uid] = 1; mirar(r); } }); }
    l.forEach(function (e) {
      var x = { n: usa[e._id] || 0, bs: X.redondear(bs[e._id] || 0), ya: ya[e._id] || 0 };
      if (!e.activa) x.tipo = 'inactiva';
      else if (x.n) x.tipo = 'libera';
      else if (e.grupo) x.tipo = 'sinPend';
      else {
        var r = D.repartidores && D.repartidores.get(X.idSeguro(String(e.idYango || '').trim()));
        var pend = r ? (r.pendientes || []).length : 0, env = r ? (r.enPlanilla || []).length : 0;
        var ult = (D.hist || []).filter(function (h) { return String(h.id) === String(e.idYango).trim(); }).map(function (h) { return String(h.fecha || ''); }).sort().pop() || '';
        var creada = X.aFecha(e.creado || e.actualizado), fu = X.aFecha(ult);
        x.ult = ult;
        if (!r) x.tipo = 'noExiste';
        else if (x.ya || pend) x.tipo = 'yaFactura';             // tiene pendientes, pero no necesitaban la excepción (o la semana no la cubre)
        else if (env) { x.tipo = 'enviado'; x.env = env; }
        else if (fu && creada && fu >= new Date(creada.getFullYear(), creada.getMonth(), creada.getDate())) x.tipo = 'usada';
        else x.tipo = 'sinPend';
      }
      e._ef = x;
    });
    return usa;
  }
  var EFECTO_TXT = {
    libera: ['ok', 'Libera pagos'], yaFactura: ['pend', 'Sin efecto: sus pagos no la necesitan'], enviado: ['ok', 'Ya se usó: enviado a pagar'],
    usada: ['ok', 'Ya se usó: pagado'], sinPend: ['mal', 'Sin pagos pendientes'], noExiste: ['mal', 'El ID no está en CONTROL'], inactiva: ['neutro', 'Inactiva']
  };
  function efectoHtml(e) {
    var x = e._ef || {}, t = EFECTO_TXT[x.tipo] || ['neutro', '—'], sub = '';
    if (x.tipo === 'libera') sub = entero(x.n) + ' pagos · ' + bs(x.bs);
    else if (x.tipo === 'yaFactura') sub = x.ya ? entero(x.ya) + ' pagos ya tienen su factura' : 'Sus semanas pendientes no entran en la semana de la excepción';
    else if (x.tipo === 'enviado') sub = entero(x.env) + ' pagos en planilla';
    else if (x.tipo === 'usada') sub = 'Último pago: ' + X.fecha(x.ult);
    else if (x.tipo === 'sinPend') sub = e.grupo ? 'Hoy no libera ningún pago' : 'No tiene ningún pago pendiente: no hacía falta' + (x.ult ? '. Su último pago fue el ' + X.fecha(x.ult) + ', antes de crear la excepción' : '');
    return X.chip(t[0], t[1]) + (sub ? '<span class="sub">' + sub + '</span>' : '');
  }
  function excepcionVisible(e, b) {
    if (!e.grupo && !X.esFijo(e.idYango)) return false;
    if (EX.ciudad) { var ce = ciudadEx(e); if (ce !== '*' && (ce || 'sin') !== EX.ciudad) return false; }
    if (!b) return true;
    return X.normal([e.nombre, e.idYango, e.motivo].join(' ')).indexOf(b) >= 0 || (!e.grupo && X.buscaRepartidor(e.idYango, b));
  }
  /* Después de guardar: fechas reales en memoria (el servidor las pone al guardar) y se conserva quién la creó al editarla */
  function exEnMemoria(d, id) {
    var ant = (D.excepciones || []).filter(function (x) { return x._id === id; })[0], ahora = new Date();
    d.actualizado = ahora;
    if (d.creadoPor) d.creado = ahora;
    else if (ant) { d.creado = ant.creado || null; d.creadoPor = ant.creadoPor || ''; }
  }
  /* Quién hizo la excepción y cuándo (fecha y hora). Las anteriores a la 2.4.67 solo guardaban la última modificación */
  function exQuien(e) {
    var u = function (m) { return esc(String(m || '').split('@')[0] || '—'); };
    var cre = e.creadoPor ? '<b>' + u(e.creadoPor) + '</b><span class="sub">' + X.fechaHora(e.creado) + '</span>' : '<b>' + u(e.quien) + '</b><span class="sub">' + X.fechaHora(e.actualizado) + '</span>';
    var ed = e.creadoPor && e.actualizado && X.aFecha(e.creado) && Math.abs(X.aFecha(e.actualizado) - X.aFecha(e.creado)) > 60e3 ? '<span class="sub">Editada: ' + u(e.quien) + ' · ' + X.fechaHora(e.actualizado) + '</span>' : '';
    return cre + ed;
  }
  /* Totales arriba de la lista: cuántas hay, quién las hizo, por grupo y por tipo (de lo que se ve con la búsqueda) */
  function totalesExcepciones(l, usa) {
    if (!l.length) return '';
    var cuenta = function (f) { var o = {}; l.forEach(function (e) { var k = f(e); if (!o[k]) o[k] = { a: 0, i: 0 }; o[k][e.activa ? 'a' : 'i']++; }); return o; };
    var li = function (txt, v, extra, cl) { return '<li' + (cl ? ' class="' + cl + '"' : '') + '><span>' + esc(txt) + '</span><b class="num">' + entero(v.a + v.i) + '</b><em>' + entero(v.a) + ' activas' + (v.i ? ' · ' + entero(v.i) + ' inactivas' : '') + (extra ? ' · ' + extra : '') + '</em></li>'; };
    var lista = function (o, nombre, extra) { return Object.keys(o).sort(function (a, b) { return (o[b].a + o[b].i) - (o[a].a + o[a].i) || a.localeCompare(b); }).map(function (k) { return li(nombre ? nombre(k) : k, o[k], extra ? extra(k) : ''); }).join(''); };
    var blo = function (t, cuerpo) { return '<div class="tb-blo"><h3>' + t + '</h3><ul>' + cuerpo + '</ul></div>'; };
    var todo = { a: 0, i: 0 }; l.forEach(function (e) { todo[e.activa ? 'a' : 'i']++; });
    var porUsuario = cuenta(function (e) { return String(e.creadoPor || e.quien || '').split('@')[0] || 'Sin dato'; });
    var porGrupo = cuenta(function (e) { return e.grupo ? 'g:' + e.grupo : 'ind'; });
    var pagosGrupo = {}; l.forEach(function (e) { if (e.grupo) pagosGrupo['g:' + e.grupo] = (pagosGrupo['g:' + e.grupo] || 0) + (usa[e._id] || 0); });
    var porTipo = cuenta(function (e) { return { habilitar: 'Pago sin factura', contax: 'Pendiente de CONTAX', otro: 'Otro' }[e.tipo] || e.tipo || 'Sin tipo'; });
    return '<div class="card mb tb-semanal ex-tot"><div class="h2">Totales de excepciones <small>' + (EX.buscar ? 'según la búsqueda' : 'todas las registradas') + '</small></div><div class="tb-bloques">' +
      blo('Total', li('Excepciones', todo, '', 'total')) +
      blo('Por usuario', lista(porUsuario)) +
      blo('Por grupo', lista(porGrupo, function (k) { return k === 'ind' ? 'Individuales (un repartidor)' : 'Grupo: ' + (GRUPOS[k.slice(2)] || k.slice(2)); }, function (k) { return k === 'ind' ? '' : 'habilita ' + entero(pagosGrupo[k] || 0) + ' pagos'; })) +
      blo('Por tipo', lista(porTipo)) +
      blo('Efecto hoy', lista(cuenta(function (e) { return (EFECTO_TXT[(e._ef || {}).tipo] || ['', 'Sin dato'])[1]; }))) +
      '</div></div>';
  }
  X.pagina('excepciones', {
    t: 'Excepciones', i: 'excepcion', sec: 'CONTAX',
    render: function () {
      var cab = X.titulo('Excepciones de pago', 'Casos que se pagan aunque falte la factura (por ejemplo, la factura de un cliente CONTAX que no alcanzó a emitirse antes del corte).',
        X.puedeEditar() ? ((D.excepciones || []).length ? '<button class="btn sec peligro" id="borrarTodasEx">' + ic('borrar') + 'Eliminar todas</button>' : '') + '<button class="btn sec" id="nuevaGr">' + ic('excepcion') + 'Excepción por grupo</button><button class="btn" id="nuevaEx">' + ic('mas') + 'Nueva excepción</button>' : '');
      if (!D.excepciones) return cab + X.esqueleto(3);
      var hoy = X.hoyISO();
      // Las vencidas se apagan solas en pantalla
      D.excepciones.forEach(function (e) { if (e.activa && e.hasta && e.hasta < hoy) e.activa = false; });
      var bq = X.normal(EX.buscar);
      var l = D.excepciones.filter(function (e) { return excepcionVisible(e, bq); }).sort(function (a, b) { return (b.activa - a.activa) || String(a.nombre).localeCompare(String(b.nombre)); });
      // Cuántos pagos libera hoy cada grupo: solo los que no estaban habilitados
      var usa = efectoExcepciones(l), lTot = l;
      var SIN = { yaFactura: 1, sinPend: 1, noExiste: 1 };
      if (EX.efecto === 'sin') l = l.filter(function (e) { return SIN[e._ef.tipo]; });
      else if (EX.efecto === 'con') l = l.filter(function (e) { return !SIN[e._ef.tipo] && e._ef.tipo !== 'inactiva'; });
      l.forEach(function (e, i) { e._n = i + 1; });
      return cab + totalesExcepciones(lTot, usa) + '<div class="card"><div class="herr"><div class="buscar">' + ic('buscar') + '<input type="search" id="bEx" placeholder="Buscar por nombre, ID, NIT o celular" value="' + esc(EX.buscar) + '"></div>' + X.selCiudad('sExCiu', EX.ciudad) +
        '<select id="efEx" aria-label="Efecto"><option value="">Todas</option><option value="con"' + (EX.efecto === 'con' ? ' selected' : '') + '>Con efecto (liberan o ya se usaron)</option><option value="sin"' + (EX.efecto === 'sin' ? ' selected' : '') + '>Sin efecto (no hacían falta)</option></select></div>' + (l.length ? X.tabla([
        { t: 'N.º', clase: 'monto', html: function (e) { return '<span class="num muted">' + e._n + '</span>'; } },
        { t: 'Repartidor', html: function (e) { return '<b>' + esc(e.nombre || '—') + '</b><span class="sub' + (e.grupo ? '">Por grupo · habilita ' + entero(usa[e._id] || 0) + ' pagos' : ' num">ID ' + esc(e.idYango)) + '</span>'; } },
        { t: 'Ciudad', html: function (e) { var c = ciudadEx(e); return c === '*' ? '<span class="muted">Todas</span>' : c ? esc(X.nombreCiudad(c)) : '<span class="muted">—</span>'; } },
        { t: 'Semana', html: function (e) { return e.grupo || e.yAnteriores ? esc(semanaGrupo(e)) : e.semana === '*' ? 'Todas' : esc(e.semana); } },
        { t: 'Tipo', html: function (e) { return X.chip(e.tipo === 'contax' ? 'contax' : 'neutro', { habilitar: 'Pago sin factura', contax: 'Pendiente de CONTAX', otro: 'Otro' }[e.tipo] || e.tipo); } },
        { t: 'Motivo', html: function (e) { return esc(e.motivo) + (e.hasta ? '<span class="sub">Vence ' + X.fecha(e.hasta) + '</span>' : ''); } },
        { t: 'Hecha por', html: exQuien },
        { t: 'Efecto hoy', html: efectoHtml },
        { t: 'Estado', html: function (e) { return e.activa ? X.chip('ok', 'Activa') : X.chip('neutro', 'Inactiva'); } },
        { t: '', html: function (e) { return X.puedeEditar() ? '<span class="fila-acc"><button class="icono-btn" data-ed="' + esc(e._id) + '" aria-label="Editar">' + ic('editar') + '</button><button class="icono-btn" data-bo="' + esc(e._id) + '" aria-label="Borrar">' + ic('borrar') + '</button></span>' : ''; } }
      ], l, { tam: 200 }) : X.vacio(EX.buscar ? 'Nada con esa búsqueda' : 'No hay excepciones', EX.buscar ? 'Prueba con otro dato.' : 'Cuando un pago se deba liberar sin factura, regístralo aquí.', 'marca/graficos/rel-vencimientos-' + (S.oscuro ? 'oscuro' : 'claro') + '.png')) + '</div>';
    },
    despues: function (el) {
      var n = el.querySelector('#nuevaEx'); if (n) n.addEventListener('click', function () { nuevaExcepcion(); });
      var sxc = el.querySelector('#sExCiu'); if (sxc) sxc.addEventListener('change', function () { EX.ciudad = sxc.value; X.refrescar(); });
      var fe = el.querySelector('#efEx'); if (fe) fe.addEventListener('change', function () { EX.efecto = fe.value; X.refrescar(); });
      var be = el.querySelector('#bEx'); if (be) be.addEventListener('input', X.debounce(function () { EX.buscar = be.value; X.refrescar(); X.setFoco('#bEx'); }, 300));
      var ng = el.querySelector('#nuevaGr'); if (ng) ng.addEventListener('click', function () { excepcionGrupo(); });
      // Eliminar todas de una vez (lotes de 400 para Firestore)
      var bt = el.querySelector('#borrarTodasEx');
      if (bt) bt.addEventListener('click', function () {
        var l = (D.excepciones || []).slice(); if (!l.length) return;
        X.confirmar('Eliminar todas las excepciones', 'Se borrarán las <b>' + entero(l.length) + '</b> excepciones (individuales y por grupo). Los pagos que liberaban vuelven a necesitar su factura. <b>No se puede deshacer.</b>', function () {
          var lotes = [];
          for (var i = 0; i < l.length; i += 400) { var b = X.dbC.batch(); l.slice(i, i + 400).forEach(function (e) { b.delete(X.dbC.collection('excepciones').doc(e._id)); }); lotes.push(b.commit()); }
          Promise.all(lotes).then(function () {
            D.excepciones = []; X.bitacora('Borró todas las excepciones', entero(l.length) + ' excepciones'); X.aviso('Se eliminaron ' + entero(l.length) + ' excepciones.'); X.refrescar();
          }, function () { X.aviso('No se pudieron borrar todas. Actualiza la página y revisa.'); });
        }, 'Eliminar todas', true);
      });
      el.querySelectorAll('[data-ed]').forEach(function (b) { b.addEventListener('click', function () { var e = D.excepciones.filter(function (x) { return x._id === b.getAttribute('data-ed'); })[0]; if (e.grupo) excepcionGrupo(e); else nuevaExcepcion(e); }); });
      el.querySelectorAll('[data-bo]').forEach(function (b) {
        b.addEventListener('click', function () {
          var e = D.excepciones.filter(function (x) { return x._id === b.getAttribute('data-bo'); })[0];
          X.confirmar('Borrar excepción', '¿Borrar la excepción de <b>' + esc(e.nombre || e.idYango) + '</b>?', function () {
            X.dbC.collection('excepciones').doc(e._id).delete().then(function () { D.excepciones = D.excepciones.filter(function (x) { return x._id !== e._id; }); X.bitacora('Borró excepción', (e.idYango || e.nombre) + ' · ' + e.motivo); X.refrescar(); }, function () { X.aviso('No se pudo borrar.'); });
          }, 'Borrar', true);
        });
      });
    }
  });

  /* ══════════ EQUIPO (los usuarios vienen del Panel NUMMEROS) ══════════ */
  var EQ = { lista: null, error: '' };
  var CTRL_DEF = { admin: 'admin', supervisor: 'admin', editor: 'operador', cajero: 'lectura', lector: 'lectura' };
  var CTRL_TXT = { admin: 'Administrador', operador: 'Operador', lectura: 'Solo lectura' };
  var ROL_PANEL = { admin: 'Admin', supervisor: 'Supervisor', editor: 'Editor', cajero: 'Cajero', lector: 'Lector', agent: 'Agente (extensión)' };
  function rolControl(u) {
    if (!u || u.active !== true) return '';
    var s = u.sistemas && u.sistemas.control;
    if (s === 'ninguno') return '';
    if (s === 'admin' || s === 'operador' || s === 'lectura') return s;
    return CTRL_DEF[u.role] || '';
  }
  X.pagina('equipo', {
    t: 'Equipo', i: 'equipo', sec: 'Sistema', soloAdmin: true,
    render: function () {
      var cab = X.titulo('Equipo', 'Los usuarios son los mismos del Panel NUMMEROS (y del CRM). Se crean, se desactivan y se les da permiso en CONTROL desde el Panel.',
        '<a class="btn" href="' + esc(C.panelUrl) + '" target="_blank" rel="noopener">' + ic('equipo') + 'Abrir Panel → Usuarios</a>');
      var intro = '<div class="rejilla r2 mb"><div class="card"><div class="corte"><img class="relieve" src="marca/graficos/rel-seguridad-' + (S.oscuro ? 'oscuro' : 'claro') + '.png" alt="">' +
          '<div><b style="font:600 18px var(--display)">Un solo usuario para todo</b><p class="muted" style="margin:4px 0 0">Cada persona entra al Panel, al CRM y a CONTROL con el mismo correo y contraseña. En Panel → Usuarios, la columna <b>CONTROL</b> define si entra como Administrador, Operador, Solo lectura o sin acceso. Si se desactiva en el Panel, también deja de entrar aquí.</p></div></div></div>' +
        '<figure class="card" style="margin:0;padding:0;overflow:hidden;position:relative"><img src="marca/colaboracion/los-cuatro-oscuro.jpg" alt="Los tres clásicos y el Contador Virtual" style="display:block;width:100%;height:190px;object-fit:cover"><figcaption class="insignia" style="position:absolute;left:12px;bottom:12px"><i><img src="marca/logos/nummeros-isotipo-blanco.svg" alt=""></i>Pitágoras, Euclides y Arquímedes<span>con el Contador Virtual</span></figcaption></figure></div>';
      if (EQ.error) return cab + intro + '<div class="card">' + X.vacio('No se pudo leer la lista del Panel', esc(EQ.error)) + '</div>';
      if (!EQ.lista) return cab + intro + X.cargaBarra('Usuarios del Panel', 'Trayendo…');
      var l = EQ.lista.slice().sort(function (a, b) { return (rolControl(b) ? 1 : 0) - (rolControl(a) ? 1 : 0) || String(a.name || '').localeCompare(String(b.name || '')); });
      return cab + intro + '<div class="card">' + X.tabla([
        { t: 'Persona', html: function (u) { return '<b>' + esc(u.name || u.email) + '</b><span class="sub">' + esc(u.email || '') + '</span>'; } },
        { t: 'Rol en el Panel', html: function (u) { return esc(ROL_PANEL[u.role] || u.role || '—'); } },
        { t: 'En CONTROL', html: function (u) { var r = rolControl(u); return r ? X.chip(r === 'lectura' ? 'neutro' : 'ok', CTRL_TXT[r]) + ((u.sistemas && u.sistemas.control) ? '' : '<span class="sub">Automático por su rol</span>') : X.chip('neutro', 'Sin acceso'); } },
        { t: 'Estado', html: function (u) { return u.active ? X.chip('ok', 'Activo') : X.chip('neutro', 'Inactivo'); } }
      ], l, { tam: 200 }) + '</div>';
    },
    despues: function () {
      if (EQ.lista || EQ.error) return;
      if (!X.authPn.currentUser) { EQ.error = 'Sal y vuelve a entrar con tu usuario del Panel para ver la lista.'; X.refrescar(); return; }
      X.dbPn.collection('users').get().then(function (q) {
        EQ.lista = []; q.forEach(function (d) { var x = d.data(); x.uid = d.id; EQ.lista.push(x); });
        if (S.pagina === 'equipo') X.refrescar();
      }, function (e) { console.error(e); EQ.error = 'Tu rol del Panel no permite ver la lista de usuarios.'; if (S.pagina === 'equipo') X.refrescar(); });
    }
  });

  /* ══════════ BITÁCORA ══════════ */
  var BI = { lista: null };
  X.pagina('bitacora', {
    t: 'Bitácora', i: 'bitacora', sec: 'Sistema',
    render: function () {
      var cab = X.titulo('Bitácora', 'Quién hizo qué y cuándo (últimos 300 movimientos). No se puede editar ni borrar.', '<button class="btn sec" id="expBi">' + ic('descargar') + 'Excel</button>');
      if (!BI.lista) return cab + X.cargaBarra('Bitácora', 'Trayendo…');
      return cab + '<div class="card">' + (BI.lista.length ? X.tabla([
        { t: 'Cuándo', html: function (b) { return X.fechaHora(b.cuando); } },
        { t: 'Quién', html: function (b) { return esc(b.nombre || b.quien) + '<span class="sub">' + esc(b.quien) + '</span>'; } },
        { t: 'Qué', html: function (b) { return '<b>' + esc(b.que) + '</b><span class="sub">' + esc(b.detalle || '') + '</span>'; } }
      ], BI.lista, { tam: 100 }) : X.vacio('Todavía no hay movimientos', '', 'marca/graficos/rel-reportes-' + (S.oscuro ? 'oscuro' : 'claro') + '.png')) + '</div>';
    },
    despues: function (el) {
      if (!BI.lista) X.dbC.collection('bitacora').orderBy('cuando', 'desc').limit(300).get().then(function (q) {
        BI.lista = []; q.forEach(function (d) { BI.lista.push(d.data()); }); if (S.pagina === 'bitacora') X.refrescar();
      }, function (e) { console.error(e); BI.lista = []; if (S.pagina === 'bitacora') X.refrescar(); });
      else setTimeout(function () { BI.lista = null; }, 60000);
      var b = el.querySelector('#expBi');
      if (b) b.addEventListener('click', function () { X.excel([{ nombre: 'Bitácora', filas: [['Cuándo', 'Correo', 'Nombre', 'Qué', 'Detalle']].concat((BI.lista || []).map(function (x) { return [X.fechaHora(x.cuando), x.quien, x.nombre, x.que, x.detalle]; })) }], 'Bitacora-' + X.hoyISO()); });
    }
  });

  /* ══════════ AYUDA ══════════ */
  X.pagina('ayuda', {
    t: 'Cómo funciona', i: 'ayuda', sec: 'Sistema',
    render: function () {
      var o = S.oscuro ? 'oscuro' : 'claro';
      var paso = function (img, t, d) { return '<div class="card"><div class="corte"><img class="relieve" src="marca/graficos/' + img + '-' + o + '.png" alt=""><div><b style="font:600 18px var(--display)">' + t + '</b><p class="muted" style="margin:4px 0 0">' + d + '</p></div></div></div>'; };
      return X.titulo('Cómo funciona CONTROL', 'El panel del equipo. El Portal es para los repartidores; CONTROL es para manejarlo todo.') +
        '<section class="portada" style="min-height:220px"><img class="foto" src="marca/colaboracion/pitagoras-muestra-sistema.jpg" alt="Pitágoras muestra el sistema al Contador Virtual de CONTAX">' +
          '<div class="txt"><h2>Una semana de pago</h2><p>De la planilla de Yango a la planilla del banco, sin cruzar hojas a mano.</p></div>' +
          '<div class="insignia"><i><img src="marca/logos/nummeros-isotipo-blanco.svg" alt=""></i>Pitágoras<span>muestra el sistema</span></div></section>' +
        '<img class="pasos-img mb" src="marca/graficos/pas-pasos-' + o + '.jpg" alt="Conocemos, diseñamos, probamos y acompañamos">' +
        '<div class="rejilla r2 mb">' +
          paso('rel-reportes', '1 · Llega la semana', 'Milthagor/Yango envía sus planillas. En Google Sheets se cargan a PPendientes como siempre; cada 15 minutos pasan solas al portal.') +
          paso('rel-app', '2 · El repartidor sube su factura', 'En el portal, en «Mis facturas», sube el PDF y marca las semanas. Corte: jueves 18:00.') +
          paso('rel-factura', '3 · CONTROL la revisa', 'En «Facturas» ves el PDF y si el importe cuadra. Apruebas u observas; el repartidor lo ve al instante. Puedes cruzar con el Excel de Impuestos.') +
          paso('rel-aprobado', '4 · Planilla de pago', 'En «Pagos» quedan separados los listos y los retenidos (regla todo o nada, con excepciones y clientes CONTAX). Descargas el Excel para el banco.') +
        '</div>' +
        '<div class="card mb"><div class="h2">Quién ve qué</div><div class="tabla"><table><thead><tr><th>Dato</th><th>Dónde vive</th><th>Lo ve el repartidor</th></tr></thead><tbody>' +
          '<tr><td>Pagos pendientes, historial, trámites</td><td>Google Sheets → Portal (cada 15 min)</td><td>Solo los suyos</td></tr>' +
          '<tr><td>Facturas subidas y su estado</td><td>Portal (al instante)</td><td>Solo las suyas</td></tr>' +
          '<tr><td>Anuncios, avisos, preguntas</td><td>Portal</td><td>Sí</td></tr>' +
          '<tr><td>Clientes CONTAX y contraseñas, excepciones, notas, bitácora</td><td>CONTROL (proyecto aparte)</td><td>Nunca</td></tr>' +
        '</tbody></table></div></div>' +
        '<div class="card mb"><div class="h2">NUMMEROS × CONTAX</div><div class="galeria">' +
          [['contrato-euclides-oscuro', 'Euclides'], ['apreton-arquimedes', 'Arquímedes'], ['pitagoras-saludo-oscuro', 'Pitágoras'], ['arquimedes-saludo-claro', 'Arquímedes'], ['apreton-brazos', 'NUMMEROS × CONTAX'], ['arquimedes-saludo-vertical', 'Arquímedes']].map(function (f) {
            return '<figure><img src="marca/colaboracion/' + f[0] + '.jpg" alt="' + esc(f[1]) + ' y el Contador Virtual de CONTAX" loading="lazy"><figcaption>' + esc(f[1]) + '</figcaption></figure>';
          }).join('') + '</div></div>' +
        '<div class="card"><div class="h2">Elementos de la marca</div><div class="elementos">' +
          ['ele-cifra-en-relieve', 'ele-etiquetas-por-rubro', 'ele-la-n-en-relieve-' + o, 'ele-boton-de-accion', 'ilu-factura-recibo', 'ilu-inventario'].map(function (f) { return '<img src="marca/graficos/' + f + '.png" alt="" loading="lazy">'; }).join('') +
        '</div><p class="muted" style="margin:14px 0 0">Portal de repartidores: <a href="' + esc(C.portalUrl) + '" target="_blank" rel="noopener">' + esc(C.portalUrl.replace('https://', '')) + '</a> · CONTROL v' + esc(C.version) + '</p></div>';
    }
  });
})();
