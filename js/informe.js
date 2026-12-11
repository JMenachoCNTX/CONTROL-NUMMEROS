/* ══════════════════════════════════════════════════════════
   CONTROL · NUMMEROS — Buscar repartidor / Informe general
   Busca por nombre o ID y arma el «Informe general» del repartidor (como el que
   salía de Google Sheets): datos generales, gráficos de ingresos y de impuestos,
   y el historial de pagos y facturación. En pantalla se ve como el resto del sistema;
   «Descargar PDF» arma el documento con formato NUMMEROS y el logo de CONTAX.
   ══════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var X = window.CTRL, S = X.S, D = X.D;
  var esc = X.esc, bs = X.bs, ic = X.ic, entero = X.entero;
  var MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
  var IN = { buscar: '', id: '', perfil: null, perfilDe: '', vista: 'contax' };
  /* 1.234,56 (formato de Bolivia) */
  function fmt(v, dec) { return (Number(v) || 0).toLocaleString('es-BO', { minimumFractionDigits: dec, maximumFractionDigits: dec }); }

  /* ══════════ BÚSQUEDA ══════════ */
  function candidatos() {
    var m = {};
    var pon = function (id, nombre, fuente) {
      id = String(id || '').trim(); if (!id) return;
      var x = m[id] || (m[id] = { id: id, nombre: '', fuentes: {} });
      if (!x.nombre && nombre) x.nombre = nombre;
      x.fuentes[fuente] = 1;
    };
    X.lista().forEach(function (r) { pon(r.id, r.nombre, 'portal'); });
    (D.hist || []).forEach(function (h) { pon(h.id, h.nombre, 'historial'); });
    ((D.bdyango && D.bdyango.lista) || []).forEach(function (b) { pon(b.id, b.nombre, 'bdyango'); });
    return m;
  }
  function buscar(texto) {
    var b = X.normal(texto); if (!b || b.length < 2) return [];
    var c = candidatos(), l = [];
    Object.keys(c).forEach(function (id) { var x = c[id]; if ((X.normal(x.nombre) + ' ' + id).indexOf(b) >= 0 || X.buscaRepartidor(id, b)) l.push(x); });
    return l.sort(function (a, z) { return (a.id === texto.trim() ? -1 : 0) - (z.id === texto.trim() ? -1 : 0) || X.normal(a.nombre).localeCompare(X.normal(z.nombre)); }).slice(0, 30);
  }

  /* ══════════ DATOS DEL INFORME ══════════ */
  function datos(id) {
    var uid = X.idSeguro(id), r = D.repartidores ? D.repartidores.get(uid) : null;
    var by = ((D.bdyango && D.bdyango.lista) || []).filter(function (b) { return b.id === id; })[0] || (X.padron && X.padron.dato(id)) || {}; // si Yango lo desactivó, sus datos salen de la base propia
    var hist = (D.hist || []).filter(function (h) { return h.id === id; }).sort(function (a, z) { return String(a.fecha).localeCompare(String(z.fecha)); });
    var cta = X.banco ? X.banco.cuentaDe(id) : null, ev = r && (r.pendientes || []).length ? X.evaluar(r) : null;
    var perfil = IN.perfilDe === uid ? IN.perfil : null, cli = r ? X.clienteDe(r) : null;
    var nombre = (r && r.nombre) || by.nombre || (hist[hist.length - 1] || {}).nombre || '';
    var falta = ev ? ev.semanas.filter(function (s) { return s.estado === 'falta' || s.estado === 'observada'; }).length : 0;
    return {
      id: id, uid: uid, r: r, by: by, hist: hist, ev: ev, nombre: nombre,
      razon: (perfil && perfil.razonSocial) || nombre, nit: (perfil && perfil.nit) || by.nit || (hist.filter(function (h) { return h.nit; }).pop() || {}).nit || '',
      telefono: by.telefono || (r && r.celular) || '', correo: by.correo || '', ciudad: X.ciudadRep ? X.nombreCiudad(X.ciudadRep(id)) : '',
      banco: cta ? (cta.bancoTexto || cta.banco || (X.banco ? X.banco.nombreBanco(cta) : '')) : '', cuenta: cta ? cta.cuenta : '',
      poliza: r ? !!r.poliza : false, estadoYango: by.estadoYango || '',
      habilitado: r ? r.habilitado !== false : true,
      retenido: ev ? !ev.listo : false, faltaFactura: falta,
      // v113: CONTAX solo si CONTAX emite (cliente con el mes pagado, igual que la Lista de facturación); cliente sin pago de ese mes = SINPAGO
      contador: (function () {
        if (!cli) return 'OTRO';
        var p = r && ((r.pendientes || [])[(r.pendientes || []).length - 1]);
        if (!p || !X.coberturaDe) return 'CONTAX';
        var c = X.coberturaDe(r, p.semana, X.mesCarga ? X.mesCarga(p.creado) : '');
        return c.ok ? 'CONTAX' : 'SINPAGO';
      })()
    };
  }
  /* ══════════ ESTADO INTERNO (informe CONTAX): la semana de pago en palabras claras ══════════ */
  function nSem(s) { var w = (String(s || '').replace(/20\d\d/, '').match(/(\d{1,2})/) || [])[1]; return w ? Number(w) : 0; }
  function semIso(f) { var d = new Date(Date.UTC(f.getFullYear(), f.getMonth(), f.getDate())), dia = d.getUTCDay() || 7; d.setUTCDate(d.getUTCDate() + 4 - dia); var a = new Date(Date.UTC(d.getUTCFullYear(), 0, 1)); return { anio: d.getUTCFullYear(), n: Math.ceil(((d - a) / 864e5 + 1) / 7) }; }
  // Orden (año*100 + semana) de un pago del historial, a partir de su fecha de pago
  function ordenHist(h) {
    var n = nSem(h.semana), f = X.aFecha(h.fecha); if (!n) return 0;
    var g = String(h.semana || '').match(/(20\d\d)/); if (g) return Number(g[1]) * 100 + n;   // v113: «SEM50G2025» pagada en nov-2026 es de 2025
    if (!f) return n; var w = semIso(f); return (n > w.n + 5 ? w.anio - 1 : w.anio) * 100 + n;
  }
  var FACT_TXT = {
    lista: ['ok', 'Factura verificada en Impuestos'], contax: ['ok', 'Factura emitida por CONTAX y verificada'],
    excepcion: ['ok', 'Sin factura: habilitado por excepción'], preaprobada: ['pend', 'Factura recibida: falta verificar en Impuestos'],
    revision: ['pend', 'Factura recibida: en revisión'], observada: ['mal', 'Factura observada: debe corregirla'],
    porEmitir: ['pend', 'CONTAX debe emitir la factura'], tarde: ['pend', 'Factura enviada después del corte (entra a la próxima planilla)'],
    falta: ['mal', 'No envió la factura']
  };
  function estadoInterno(d) {
    var r = d.r, hoy = semIso(new Date()), ordPago = 0;
    (D.semanas || []).forEach(function (s) { if ((s.orden || 0) > ordPago) ordPago = s.orden; });
    (D.hist || []).forEach(function (h) { var o = ordenHist(h); if (o > ordPago && o <= hoy.anio * 100 + hoy.n) ordPago = o; });
    var nPago = ordPago % 100, res = { semActual: hoy.n, semPago: nPago, ultHab: 0, importe: null };
    // Última semana habilitada para el pago: pagadas, enviadas a pagar y pendientes ya habilitadas (factura verificada, emitida por CONTAX o excepción).
    // v113: una pendiente retenida (sin factura) no cuenta.
    var ult = 0, mira = function (o) { if (o > ult) ult = o; }, OKS = { lista: 1, contax: 1, excepcion: 1 };
    if (r) (r.enPlanilla || []).forEach(function (p) { if ((Number(p.importe) || 0) > 0) mira(p._orden || 0); });
    if (r && d.ev) d.ev.semanas.forEach(function (x) { if (OKS[x.estado] && (Number(x.p.importe) || 0) > 0) mira(x.p._orden || 0); });
    d.hist.forEach(function (h) { if (h.importe > 0) mira(ordenHist(h)); });
    res.ultHab = ult % 100;
    var de = function (l) { return (l || []).filter(function (p) { return (p._orden || 0) === ordPago; })[0]; };
    var pend = r && de(r.pendientes), env = r && de(r.enPlanilla), nh = r && de(r.noHab);
    var pag = d.hist.filter(function (h) { return ordenHist(h) === ordPago; }).pop();
    // No figura en la última planilla pero debe semanas anteriores: se muestra la más reciente de esas
    if (!pend && !env && !nh && !pag && r) { pend = (r.pendientes || [])[0]; if (!pend) env = (r.enPlanilla || [])[0]; }
    res.semCaso = nSem((pend || env || {}).semana) || nPago;
    var t = function (tono, txt) { return { tono: tono, txt: txt }; };
    // Infografía de 4 pasos (Yango → Factura → Impuestos → Pago): tono ok / mal / pend / ex / gr
    var Y = ['ok', 'Habilitado por la App'], RET = ['gr', 'Pago retenido'];
    var pasos = function (caso, b, c, e) { res.caso = caso; res.pasos = [res._y || Y, b, c, e]; };
    if (nh) {
      res._y = ['mal', 'No habilitado por la App']; pasos('No habilitado por la App', ['gr', 'No corresponde factura'], ['gr', '—'], ['gr', 'Sin pago (Bs 0)']);
      res.yango = t('mal', 'No habilitado por la App'); res.fact = t('neutro', 'No corresponde que emita factura esta semana'); res.pago = t('mal', 'No habilitado por la App (Bs 0)'); res.importe = 0;
    } else if (pend) {
      var s = d.ev ? d.ev.semanas.filter(function (x) { return x.p === pend; })[0] : null, f = FACT_TXT[s ? s.estado : 'falta'];
      res.yango = t('ok', 'Habilitado por la App'); res.fact = t(f[0], f[1]); res.importe = Number(pend.importe) || 0;
      res.pago = d.ev && d.ev.listo ? t('ok', 'Habilitado para pago') : t('mal', 'Pago retenido' + (d.ev && d.ev.motivo ? ': ' + d.ev.motivo : ''));
      var listo = d.ev && d.ev.listo, PG = listo ? ['ok', 'Habilitado para pago'] : ['mal', 'Retenido por otra semana'];
      ({
        falta: function () { pasos('Falta la factura', ['mal', 'No envió la factura'], ['gr', 'Esperando factura'], RET); },
        porEmitir: function () { pasos('Cliente CONTAX', ['pend', 'CONTAX debe emitir'], ['gr', 'Esperando factura'], RET); },
        revision: function () { pasos('Factura en revisión', ['pend', 'Factura recibida: en revisión'], ['gr', 'Esperando revisión'], RET); },
        preaprobada: function () { pasos('Factura en revisión', ['ok', 'Factura recibida'], ['pend', 'Falta verificar en el RCV'], RET); },
        observada: function () { pasos('Factura observada', ['mal', 'Observada: debe corregirla'], ['gr', '—'], RET); },
        tarde: function () { pasos('Después del corte', ['pend', 'Enviada después del jueves 18:00'], ['gr', 'Se revisa la próxima semana'], ['gr', 'Pasa a la próxima planilla']); },
        excepcion: function () { pasos('Habilitado por excepción', ['ex', 'Sin factura: excepción'], ['ex', 'No se verifica'], PG); },
        lista: function () { pasos(listo ? 'Listo para pagar' : 'Retenido por otra semana', ['ok', 'Factura recibida'], ['ok', 'Verificada en el RCV'], PG); },
        contax: function () { pasos(listo ? 'Listo para pagar' : 'Retenido por otra semana', ['ok', 'Emitida por CONTAX'], ['ok', 'Verificada en el RCV'], PG); }
      }[s ? s.estado : 'falta'] || function () { pasos('Falta la factura', ['mal', 'No envió la factura'], ['gr', 'Esperando factura'], RET); })();
    } else if (env) {
      res.yango = t('ok', 'Habilitado por la App'); res.fact = t('ok', 'Factura verificada en Impuestos'); res.pago = t('ok', 'Enviado a pagar (en planilla del banco)'); res.importe = Number(env.importe) || 0;
      pasos('Enviado a pagar', ['ok', 'Factura recibida'], ['ok', 'Verificada en el RCV'], ['pend', 'En la planilla del banco']);
    } else if (pag) {
      var ret = !!pag.sinFactura || /retenid/i.test(pag.factura || '');
      res.yango = t('ok', 'Habilitado por la App'); res.importe = pag.importe;
      res.fact = ret ? t('mal', 'Falta factura: ya se pagó, todavía debe la factura') : t('ok', pag.factura ? 'Factura N.º ' + pag.factura + (pag.fechaFactura ? ' del ' + pag.fechaFactura : '') : 'Pagado sin dato de factura');
      res.pago = t('ok', 'Pagado el ' + X.fecha(pag.fecha));
      if (ret) pasos('Pagado sin factura', ['mal', 'Todavía debe la factura'], ['gr', 'Esperando factura'], ['ok', 'Pagado el ' + X.fecha(pag.fecha)]);
      else pasos('Pagado', ['ok', pag.factura ? 'Factura N.º ' + pag.factura : 'Factura recibida'], ['ok', 'Verificada en el RCV'], ['ok', 'Pagado el ' + X.fecha(pag.fecha)]);
    } else {
      res.yango = t('neutro', 'No figura en la planilla de Yango de esta semana'); res.fact = t('neutro', 'No corresponde que emita factura esta semana'); res.pago = t('neutro', 'Sin pago esta semana');
      res._y = ['gr', 'No figura en la planilla']; pasos('Sin planilla esta semana', ['gr', 'No corresponde factura'], ['gr', '—'], ['gr', 'Sin pago esta semana']);
    }
    // Semanas anteriores que siguen pendientes (además de la semana de pago)
    var otras = r ? (r.pendientes || []).filter(function (p) { return p !== pend; }) : [];
    res.otras = otras.length ? t('mal', entero(otras.length) + ' semana' + (otras.length > 1 ? 's' : '') + ' pendiente' + (otras.length > 1 ? 's' : '') + ' (' + otras.map(function (p) { return 'Sem ' + nSem(p.semana); }).join(', ') + ') · ' + bs(otras.reduce(function (a, p) { return a + (Number(p.importe) || 0); }, 0))) : t('ok', 'Ninguna');
    res.poliza = d.poliza ? t('ok', 'Enviada') : t('mal', 'No enviada');
    res.contax = d.contador === 'CONTAX' ? t('contax', 'Cliente CONTAX: CONTAX emite su factura') : d.contador === 'SINPAGO' ? t('pend', 'Cliente CONTAX sin pago de ese mes: la factura la trae el repartidor') : t('neutro', 'Otro contador');
    return res;
  }
  /* Infografía de pasos con el estilo de la marca NUMMEROS (pantalla y PDF interno) */
  var PASOS_CSS = '.ipa{border-radius:16px;padding:18px 14px 16px;background:#0B2B26;--t:#DAF1DE;--s:#8EB69B;--bar:#163832}.ipa.cl{background:#EEF7EF;border:1px solid #DAF1DE;--t:#0B2B26;--s:#557363;--bar:#C9DDCD}' +
    '.ipa h3{font:700 15px Akshar,sans-serif;letter-spacing:.04em;color:var(--s);margin:0 0 14px 6px}.ipa h3 b{color:var(--t)}.ipa .ps{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));position:relative}.ipa .p{text-align:center;position:relative;z-index:1}' +
    '.ipa .c{width:64px;height:64px;border-radius:50%;margin:0 auto 8px;display:flex;align-items:center;justify-content:center;font:700 26px Akshar,sans-serif;box-shadow:0 8px 14px rgba(0,0,0,.28),inset 0 2px 0 rgba(255,255,255,.18)}' +
    '.ipa .ok .c{background:radial-gradient(circle at 35% 30%,#2F6F5A,#163832);color:#DAF1DE;border:2px solid #8EB69B}.ipa .mal .c{background:radial-gradient(circle at 35% 30%,#C2463E,#7A1F1A);color:#FDE8E6;border:2px solid #F09595}' +
    '.ipa .pend .c{background:radial-gradient(circle at 35% 30%,#D99A2B,#8A5A0B);color:#FFF4DC;border:2px solid #FAC775}.ipa .ex .c{background:radial-gradient(circle at 35% 30%,#3E6FA8,#1D3F66);color:#E6F1FB;border:2px solid #85B7EB}' +
    '.ipa .gr .c{background:radial-gradient(circle at 35% 30%,#1E433B,#123029);color:#4F7466;border:2px solid #2A4D44;box-shadow:none}.ipa.cl .gr .c{background:#F6FBF6;color:#AFC5B6;border-color:#DAF1DE}' +
    '.ipa .p b{display:block;font:700 15px Akshar,sans-serif;color:var(--t);letter-spacing:.02em}.ipa .p span{display:block;font:12px/1.35 Questrial,sans-serif;color:var(--s);padding:2px 4px 0}' +
    '.ipa .mal span{color:#F09595}.ipa .pend span{color:#FAC775}.ipa .ex span{color:#85B7EB}.ipa.cl .mal span{color:#A32D2D}.ipa.cl .pend span{color:#854F0B}.ipa.cl .ex span{color:#185FA5}.ipa .gr b,.ipa .gr span{opacity:.55}' +
    '.ipa .b{position:absolute;top:28px;height:8px;border-radius:4px;z-index:0;background:var(--bar)}.ipa .b.on{background:linear-gradient(90deg,#8EB69B,#235347)}';
  function pasosHtml(d, claro) {
    var e = estadoInterno(d), p = e.pasos, T = ['Yango', 'Factura', 'Impuestos', 'Pago'], ln = '';
    for (var i = 0; i < 3; i++) { var on = p[i][0] !== 'gr' && p[i][0] !== 'mal' && p[i + 1][0] !== 'gr'; ln += '<div class="b' + (on ? ' on' : '') + '" style="left:' + (12.5 + 25 * i) + '%;width:25%"></div>'; }
    return '<div class="ipa' + (claro ? ' cl' : '') + '"><h3>' + (e.semCaso ? 'Sem ' + e.semCaso + ' · ' : '') + '<b>' + esc(e.caso) + '</b></h3><div class="ps">' + ln + p.map(function (x, i) {
      return '<div class="p ' + x[0] + '"><div class="c">0' + (i + 1) + '</div><b>' + T[i] + '</b><span>' + esc(x[1]) + '</span></div>'; }).join('') + '</div></div>';
  }
  /* Cuadro interno en 3 columnas: datos personales · pagos · factura y póliza (pantalla y PDF interno) */
  function gruposInternos(d, v) {
    var e = estadoInterno(d), t = function (x) { return esc(x || '—'); };
    return [
      { titulo: 'Datos personales', filas: [['Nombre', t(d.nombre)], ['ID Yango', t(d.id)], ['Ciudad', t(d.ciudad)], ['Celular', t(d.telefono)], ['NIT', t(d.nit)], ['Razón social', t(d.razon)], ['Correo', t(d.correo)], ['Banco', t(d.banco)], ['N.º de cuenta', t(d.cuenta)]] },
      { titulo: 'Pagos', filas: [['Semana actual', 'Sem ' + e.semActual], ['Semana de pago', e.semPago ? 'Sem ' + e.semPago + (e.semCaso !== e.semPago ? ' · no figura en esta planilla' : e.importe != null ? ' · ' + bs(e.importe) : '') : '—'],
        ['Última semana habilitada', e.ultHab ? 'Sem ' + e.ultHab : 'Ninguna'], ['Yango', v(e.yango)], ['Estado de pago', v(e.pago)], ['Otras semanas pendientes', v(e.otras)]] },
      { titulo: 'Factura y póliza', filas: [['Facturación', v(e.fact)], ['Contador', v(e.contax)], ['Póliza de seguro', v(e.poliza)]] }
    ];
  }
  function mesFactura(h) {
    var d = X.aFecha(h.fechaFactura);
    return d ? MESES[d.getMonth()] : (h.mes || '');
  }

  /* Datos de la factura de una semana todavía sin pagar (la de la evaluación o, si no, la que la cubre) */
  function facturaDeSemana(d, p, f) {
    if (!f) f = (D.facturas || []).filter(function (x) { return x.uid === d.uid && (x.semanas || []).indexOf(p.semana) >= 0 && !/anulada|porAnular|rechazada/.test(x.estado || ''); })
      .sort(function (a, b) { return (b.subidoF || 0) - (a.subidoF || 0); })[0] || null;
    if (!f) return { factura: '', fechaFactura: '', nit: '', autorizacion: '', mes: '' };
    var iso = String(f.fechaEmision || '').slice(0, 10), m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return { factura: String(f.numero || ''), fechaFactura: m ? m[3] + '/' + m[2] + '/' + m[1] : String(f.fechaEmision || ''), nit: String(f.nitEmisor || ''),
      autorizacion: String(f.autorizacion || ''), mes: m ? MESES[Number(m[2]) - 1] : '' };
  }
  // Orden (año*100 + semana) de una semana sin pagar: la del documento o la del texto «SEM44G2026»
  function ordenPend(p) {
    if (p.orden) return Number(p.orden);
    var n = nSem(p.semana), a = (String(p.semana || '').match(/G?(20\d\d)/) || [])[1];
    return n ? (a ? Number(a) : new Date().getFullYear()) * 100 + n : 0;
  }
  /* ══════════ CIFRAS DEL INFORME (las usan la pantalla y el PDF) ══════════ */
  function cifras(d) {
    var porFecha = {}, porMes = {}, imp = {};
    d.hist.forEach(function (h) {
      porFecha[h.fecha] = (porFecha[h.fecha] || 0) + h.importe;
      var m = String(h.fecha).slice(0, 7); porMes[m] = (porMes[m] || 0) + h.importe;
      var mf = X.aFecha(h.fechaFactura), km = mf ? mf.getFullYear() + '-' + ('0' + (mf.getMonth() + 1)).slice(-2) : m;
      imp[km] = (imp[km] || 0) + h.importe;
    });
    var fechas = Object.keys(porFecha).sort().slice(-12), meses = Object.keys(porMes).sort().slice(-12), mImp = Object.keys(imp).sort().slice(-12);
    var pend = d.r ? (d.ev ? d.ev.semanas : (d.r.pendientes || []).map(function (p) { return { p: p, estado: 'falta' }; })) : [];
    var tot = X.redondear(d.hist.reduce(function (s, h) { return s + h.importe; }, 0));
    var totPend = X.redondear(pend.reduce(function (s, x) { return s + (Number(x.p.importe) || 0); }, 0));
    // Filas de la tabla: de la semana más nueva a la más antigua (pendientes, enviadas, Bs 0 y pagadas juntas)
    var conF = function (o, p, f) { var k = facturaDeSemana(d, p, f); for (var c in k) o[c] = k[c]; o.orden = ordenPend(p); return o; };
    var filas = pend.map(function (x) {
      var p = x.p, t = { lista: 'Listo para pagar', contax: 'Factura CONTAX', excepcion: 'Excepción', revision: 'Factura en revisión', observada: 'Factura observada', tarde: 'Después del corte', porEmitir: 'Por emitir (CONTAX)' }[x.estado] || 'Pago retenido';
      return conF({ pend: true, ok: !!x.ok, sem: x, estado: t, semana: p.semana, rango: p.rango || '', nombre: d.nombre, importe: Number(p.importe) || 0, fecha: '' }, p, x.f);
    }).concat(d.r ? (d.r.enPlanilla || []).map(function (p) {
      return conF({ pend: true, ok: true, estado: 'Enviado a pagar', semana: p.semana, rango: p.rango || '', nombre: d.nombre, importe: Number(p.importe) || 0, fecha: '' }, p);
    }) : []).concat(d.r ? (d.r.noHab || []).map(function (p) {
      // Semanas en Bs 0: no cumplió las horas (no se pagan, pero quedan a la vista por si reclama)
      return { pend: true, ok: true, nohab: true, estado: 'No habilitado (Bs 0)', semana: p.semana, rango: p.rango || '', nombre: d.nombre, importe: 0, fecha: '', factura: '', fechaFactura: '', nit: '', autorizacion: '', mes: '', orden: ordenPend(p) };
    }) : []).concat(d.hist.slice().reverse().map(function (h) {
      return { pend: false, ok: true, id: h.id, estado: 'Pagado', semana: h.semana, rango: h.rango, nombre: h.nombre, importe: h.importe, fecha: h.fecha, factura: h.factura, fechaFactura: h.fechaFactura, nit: h.nit, autorizacion: h.autorizacion, mes: mesFactura(h), orden: ordenHist(h) };
    })).map(function (f, i) { f._i = i; return f; }).sort(function (a, z) { return (z.orden || 0) - (a.orden || 0) || a._i - z._i; });
    return {
      tot: tot, totPend: totPend, pend: pend, filas: filas, ultimo: d.hist[d.hist.length - 1] || null,
      fechas: { etq: fechas.map(function (f) { return X.fecha(f).slice(0, 5); }), v: fechas.map(function (f) { return X.redondear(porFecha[f]); }) },
      meses: { etq: meses.map(mesCorto), v: meses.map(function (m) { return X.redondear(porMes[m]); }) },
      imp: { etq: mImp.map(mesCorto), df: mImp.map(function (m) { return X.redondear(imp[m] * 0.13); }), it: mImp.map(function (m) { return X.redondear(imp[m] * 0.03); }) }
    };
  }
  function mesCorto(k) { var m = String(k).match(/^(\d{4})-(\d{2})/); return m ? MESES[Number(m[2]) - 1].slice(0, 3).charAt(0) + MESES[Number(m[2]) - 1].slice(1, 3).toLowerCase() + ' ' + m[1].slice(2) : k; }

  /* ══════════ PDF (formato NUMMEROS, con el logo de CONTAX) ══════════ */
  /* Barras 3D en SVG: una o dos series (agrupadas) */
  function barrasSvg(etq, series, ancho) {
    if (!etq.length) return '<p class="inf-vacio">Todavía no hay pagos para graficar.</p>';
    var W = ancho || 760, H = ancho ? 250 : 230, iz = 50, de = 22, ar = 26, ab = 30, max = 0;
    series.forEach(function (s) { s.v.forEach(function (v) { if (v > max) max = v; }); });
    var paso = Math.pow(10, Math.floor(Math.log10(Math.max(max, 1)))), tope = Math.ceil((max * 1.15 || 1) / paso) * paso;
    var y = function (v) { return ar + (H - ar - ab) * (1 - v / tope); }, hueco = (W - iz - de) / etq.length;
    var bw = Math.min(46, hueco * .62 / series.length), g = '';
    for (var k = 0; k <= 4; k++) { var v = tope * k / 4, yy = y(v); g += '<line x1="' + iz + '" x2="' + (W - de) + '" y1="' + yy + '" y2="' + yy + '" stroke="#DAF1DE"/><text x="' + (iz - 6) + '" y="' + (yy + 3) + '" text-anchor="end" font-size="9" fill="#557363">' + fmt(v, 0) + '</text>'; }
    etq.forEach(function (t, i) {
      var cx = iz + hueco * i + hueco / 2, x0 = cx - bw * series.length / 2;
      series.forEach(function (s, j) {
        var v = s.v[i] || 0, yy = y(v), x = x0 + j * bw;
        g += X.barraSvg(x, yy, bw - (series.length > 1 ? 3 : 0), y(0) - yy, s.color);
        if (etq.length <= 12) g += '<text x="' + (x + bw / 2) + '" y="' + (yy - 12) + '" text-anchor="middle" font-size="8.5" font-weight="700" fill="#163832">' + fmt(v, v >= 1000 ? 0 : 2) + '</text>';
      });
      g += '<text x="' + cx + '" y="' + (H - 12) + '" text-anchor="middle" font-size="9" fill="#335F4F">' + esc(t) + '</text>';
    });
    var ley = series.length > 1 ? '<div class="inf-ley">' + series.map(function (s) { return '<span><i style="background:' + s.color + '"></i>' + esc(s.nombre) + '</span>'; }).join('') + '</div>' : '';
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="' + esc(series.map(function (s) { return s.nombre; }).join(', ')) + '">' + g + '</svg>' + ley;
  }

  var INF_CSS = '@font-face{font-family:Akshar;font-weight:700;src:url(BASEmarca/fuentes/Akshar-700.woff2) format("woff2")}@font-face{font-family:Akshar;font-weight:600;src:url(BASEmarca/fuentes/Akshar-600.woff2) format("woff2")}@font-face{font-family:Questrial;src:url(BASEmarca/fuentes/Questrial-400.woff2) format("woff2")}' +
    '*{-webkit-print-color-adjust:exact;print-color-adjust:exact;box-sizing:border-box}' +
    '.inf{font-family:Questrial,"Century Gothic",Arial,sans-serif;color:#051F20;background:#fff;max-width:900px;margin:0 auto;padding:22px 26px;font-size:11.5px}' +
    '.inf-cab{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-bottom:12px;border-bottom:3px solid #235347}.inf-cab img{height:34px}.inf-cab .ctx{height:40px}.inf-cab b{font:700 13px Akshar,sans-serif;color:#557363;letter-spacing:.2em}' +
    '.inf-banda{position:relative;overflow:hidden;background:#163832;color:#fff;border-radius:12px;padding:14px 18px;margin:14px 0 12px;display:flex;justify-content:space-between;align-items:flex-end;gap:12px}' +
    '.inf-banda h1{margin:0;font:700 26px Akshar,sans-serif;letter-spacing:.05em;color:#fff}.inf-banda p{margin:2px 0 0;color:#DAF1DE;font-size:12px}.inf-banda .id{font:700 22px Akshar,sans-serif;color:#8EB69B;text-align:right}.inf-banda .id small{display:block;font-size:10px;letter-spacing:.15em;color:#DAF1DE}' +
    '.inf-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:12px}.inf-kpis div{border:1px solid #DAF1DE;background:#F4FAF5;border-radius:10px;padding:8px 10px}.inf-kpis small{display:block;font:600 9px Akshar,sans-serif;letter-spacing:.12em;color:#557363;text-transform:uppercase}.inf-kpis b{display:block;font:700 17px Akshar,sans-serif;color:#163832}' +
    '.inf-gen{display:grid;grid-template-columns:repeat(3,1fr);gap:6px 18px;border:1px solid #DAF1DE;border-radius:10px;padding:10px 12px;margin-bottom:12px}' +
    '.inf-gen div{min-width:0}.inf-gen b{display:block;font:600 9px Akshar,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#557363}.inf-gen span{overflow-wrap:anywhere;font-size:12px}' +
    '.inf-ok{color:#1F7A4D;font-weight:700}.inf-mal{color:#B42318;font-weight:700}' +
    '.inf-h{font:700 15px Akshar,sans-serif;color:#163832;letter-spacing:.04em;border-left:4px solid #235347;padding:2px 0 2px 8px;margin:16px 0 8px}' +
    '.inf-graf{display:grid;grid-template-columns:1fr 1fr;gap:10px}.inf-graf>div{border:1px solid #DAF1DE;border-radius:10px;padding:8px}.inf-graf>div.ancho{grid-column:1/-1}' +
    '.inf-ht{font:600 12px Akshar,sans-serif;color:#235347;letter-spacing:.04em;margin:0 0 2px}' +
    '.inf-ley{display:flex;gap:14px;justify-content:center;font-size:10px;color:#335F4F}.inf-ley i{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:4px;vertical-align:-1px}' +
    '.inf-tabla{width:100%;border-collapse:collapse;font-size:9px}.inf-tabla th{background:#163832;color:#fff;font:600 9.5px Akshar,sans-serif;letter-spacing:.03em;padding:5px 4px;text-align:left}' +
    '.inf-tabla .grupo th{background:#235347;font-size:11px;text-align:center}.inf-tabla td{padding:3px 4px;border-bottom:1px solid #DAF1DE;vertical-align:top}.inf-tabla tbody tr:nth-child(even) td{background:#F4FAF5}' +
    '.inf-tabla .n{text-align:right;white-space:nowrap}.inf-tabla .aut{max-width:150px;overflow-wrap:anywhere;font-size:8px}.inf-tabla tr.ret td{color:#B42318}' +
    '.inf-tabla tfoot td{font-weight:700;border-top:2px solid #235347;background:#DAF1DE}.inf-vacio{text-align:center;color:#557363;padding:18px}' +
    '.inf-pie{display:flex;justify-content:space-between;align-items:center;gap:10px;color:#557363;font-size:9px;margin-top:14px;border-top:1px solid #DAF1DE;padding-top:8px}.inf-pie img{height:16px}' +
    '.inf-cols{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:12px}.inf-cols>div{border:1px solid #DAF1DE;border-radius:10px;padding:8px}.inf-int{width:100%;border-collapse:collapse;font-size:10.5px}.inf-int th{width:42%;text-align:left;vertical-align:top;font:600 9px Akshar,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#557363;padding:4px 6px;border-bottom:1px solid #DAF1DE;background:#F4FAF5}.inf-int td{padding:4px 6px;border-bottom:1px solid #DAF1DE;overflow-wrap:anywhere}.inf-pend{color:#9A6700;font-weight:700}.inf-neutro{color:#557363}.inf-contax{color:#1D4E89;font-weight:700}' +
    '@media print{@page{size:A4;margin:10mm}.inf{padding:0;max-width:none}.inf-tabla tr,.inf-graf>div{break-inside:avoid}}';

  function htmlPdf(d, base, interno) {
    var c = cifras(d), hoy = X.fecha(new Date());
    var est = function (ok, si, no) { return '<span class="' + (ok ? 'inf-ok' : 'inf-mal') + '">' + (ok ? si + ' ✓' : no + ' ✗') + '</span>'; };
    var filas = c.filas.map(function (f) {
      return '<tr class="' + (f.pend && !f.ok ? 'ret' : '') + '"><td>' + esc(f.semana) + '</td><td>' + esc(f.rango) + '</td><td class="n">' + fmt(f.importe, 2) + '</td><td class="n"><b>' + (f.pend ? esc(f.estado) : X.fecha(f.fecha)) + '</b></td>' +
        '<td class="n">' + esc(f.factura) + '</td><td class="n">' + esc(f.fechaFactura) + '</td><td>' + esc(f.nit) + '</td><td class="aut">' + esc(f.autorizacion) + '</td><td>' + esc(f.mes) + '</td>' +
        '<td class="n">' + fmt(f.importe * 0.13, 2) + '</td><td class="n">' + fmt(f.importe * 0.03, 2) + '</td></tr>';
    }).join('');
    return '<div class="inf">' +
      '<div class="inf-cab"><img src="' + base + 'marca/logos/nummeros-logotipo-horizontal-principal.svg" alt="NUMMEROS"><b>' + (interno ? 'INFORME INTERNO CONTAX' : 'INFORME GENERAL') + '</b><img class="ctx" src="' + base + 'marca/logos/contax-logo.png" alt="CONTAX"></div>' +
      '<div class="inf-banda"><div><h1>' + esc(d.nombre || 'Repartidor') + '</h1><p>Informe de pagos y facturación al ' + hoy + ' · MTG Delivery (MILTHAGOR S.R.L.)</p></div><div class="id"><small>ID YANGO</small>' + esc(d.id) + '</div></div>' +
      (interno ? '<div style="margin-bottom:12px">' + pasosHtml(d, true) + '</div>' : '') +
      (interno ? '<div class="inf-cols">' + gruposInternos(d, function (x) { return '<span class="inf-' + x.tono + '">' + esc(x.txt) + '</span>'; }).map(function (g) {
        return '<div><p class="inf-ht">' + g.titulo + '</p><table class="inf-int">' + g.filas.map(function (x) { return '<tr><th>' + x[0] + '</th><td>' + x[1] + '</td></tr>'; }).join('') + '</table></div>'; }).join('') + '</div>' : '') +
      (interno ? '' : '<div class="inf-kpis"><div><small>Total cobrado</small><b>' + bs(c.tot) + '</b></div><div><small>Pagos recibidos</small><b>' + entero(d.hist.length) + '</b></div><div><small>Pendiente</small><b>' + bs(c.totPend) + '</b></div><div><small>Último pago</small><b>' + (c.ultimo ? X.fecha(c.ultimo.fecha) : '—') + '</b></div></div>' +
      '<div class="inf-gen">' +
        '<div><b>Razón social</b><span>' + esc(d.razon || '—') + '</span></div><div><b>NIT</b><span>' + esc(d.nit || '—') + '</span></div><div><b>Teléfono</b><span>' + esc(d.telefono || '—') + '</span></div>' +
        '<div><b>Ciudad</b><span>' + esc(d.ciudad || '—') + '</span></div><div><b>Correo</b><span>' + esc(d.correo || '—') + '</span></div><div><b>Banco</b><span>' + esc(d.banco || '—') + '</span></div><div><b>N.º de cuenta</b><span>' + esc(d.cuenta || '—') + '</span></div>' +
        '<div><b>Retención Yango</b>' + est(d.habilitado, 'Habilitado', 'No habilitado') + '</div><div><b>Retención MTG</b>' + est(!d.retenido, 'Sin retención', 'Retención') + '</div><div><b>Facturación MTG</b>' + est(!d.faltaFactura, 'En orden', 'Falta factura') + '</div>' +
        '<div><b>Póliza de seguro</b>' + est(d.poliza, 'Registrada', 'No registrada') + '</div><div><b>Estado en Yango</b><span>' + esc(d.estadoYango || '—') + '</span></div><div><b>Contador</b><span>' + esc(d.contador === 'SINPAGO' ? 'CONTAX (sin pago de ese mes)' : d.contador) + '</span></div>' +
      '</div>' +
      '<div class="inf-h">Evolución</div><div class="inf-graf">' +
        '<div><p class="inf-ht">Ingresos por fecha de pago</p>' + barrasSvg(c.fechas.etq, [{ nombre: 'Pagado', color: '#235347', v: c.fechas.v }], 400) + '</div>' +
        '<div><p class="inf-ht">Ingresos por mes</p>' + barrasSvg(c.meses.etq, [{ nombre: 'Total del mes', color: '#2F6F5A', v: c.meses.v }], 400) + '</div>' +
        '<div class="ancho"><p class="inf-ht">Proyección impositiva (por mes de la factura)</p>' + barrasSvg(c.imp.etq, [{ nombre: 'Débito Fiscal (13%)', color: '#235347', v: c.imp.df }, { nombre: 'IT (3%)', color: '#8EB69B', v: c.imp.it }]) + '</div>' +
      '</div>') +
      '<div class="inf-h">Historial de pagos y facturación</div>' +
      '<table class="inf-tabla"><thead><tr class="grupo"><th colspan="4">Detalle de pagos</th><th colspan="7">Detalle de facturación</th></tr>' +
        '<tr><th>Semana</th><th>Rango (días)</th><th class="n">Importe</th><th class="n">Fecha de pago</th><th class="n">N.º factura</th><th class="n">Fecha factura</th><th>NIT factura</th><th>N.º autorización</th><th>Mes declaración</th><th class="n">Débito fiscal 13%</th><th class="n">IT 3%</th></tr></thead>' +
        '<tbody>' + filas + '</tbody>' +
        (d.hist.length ? '<tfoot><tr><td colspan="2">Total pagado</td><td class="n">' + fmt(c.tot, 2) + '</td><td colspan="6"></td><td class="n">' + fmt(c.tot * 0.13, 2) + '</td><td class="n">' + fmt(c.tot * 0.03, 2) + '</td></tr></tfoot>' : '') +
      '</table>' + (filas ? '' : '<p class="inf-vacio">Sin pagos registrados.</p>') +
      '<div class="inf-pie"><img src="' + base + 'marca/logos/nummeros-logotipo-firma-principal.svg" alt="NUMMEROS by CONTAX"><span>CONTAX · Contabilidad e Impuestos · generado el ' + X.fechaHora(new Date()) + '</span></div></div>';
  }

  /* PDF: se abre el informe solo en una ventana y se imprime («Guardar como PDF») */
  function pdf(d, interno) {
    var base = location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '');
    var w = window.open('', '_blank');
    if (!w) { X.aviso('El navegador bloqueó la ventana. Permite las ventanas emergentes para este sitio.'); return; }
    w.document.write('<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Informe ' + (interno ? 'interno ' : '') + esc(d.id) + ' ' + esc(d.nombre) + '</title><style>body{margin:0;background:#fff}' + INF_CSS.replace(/BASE/g, base) + (interno ? PASOS_CSS : '') + '</style></head><body>' +
      htmlPdf(d, base, interno) + '<script>window.onload=function(){(document.fonts?document.fonts.ready:Promise.resolve()).then(function(){setTimeout(function(){window.print()},300)})}<\/script></body></html>');
    w.document.close();
  }

  /* ══════════ VISTA EN PANTALLA (como el resto del sistema) ══════════ */
  /* Lo observado en sus facturas, para responderle sin buscar en otro lado */
  function observaciones(d) {
    var l = X.conciliacion ? X.conciliacion.observacionesDe(d.id) : [];
    if (!l.length) return '';
    return '<div class="card mb"><div class="h2">Observaciones de facturas <small>' + entero(l.length) + '</small></div>' + X.tabla([
      { t: 'Observada', html: function (f) { return X.fechaHora(f.revisado); } },
      { t: 'Factura', html: function (f) { return '<b class="num">N.º ' + esc(f.numero || 's/n') + '</b><span class="sub">' + X.fecha(f.fechaEmision) + '</span>'; } },
      { t: 'Importe', clase: 'monto', html: function (f) { return bs(f.importe); } },
      { t: 'Caso', html: function (f) { return X.chip(f.estado === 'rechazada' ? 'mal' : 'pend', X.conciliacion.casoDe(f)); } },
      { t: 'Motivo que ve el repartidor', html: function (f) { return esc(f.motivo || '—'); } }
    ], l, { tam: 50 }) + '</div>';
  }
  function vista(d) {
    var c = cifras(d), dato = function (t, v) { return '<div class="dato"><small>' + t + '</small><b>' + v + '</b></div>'; };
    var ini = String(d.nombre || '?').split(' ').filter(Boolean).slice(0, 2).map(function (p) { return p.charAt(0); }).join('').toUpperCase();
    IN.filas = c.filas;
    // Corregir cada pago aquí mismo: los pagados vuelven a pendiente o cambian de fecha; los pendientes se marcan pagados
    var corregir = X.semanas && X.semanas.puedePagar() ? [{ t: 'Corregir', html: function (f) {
      return f.sem ? X.semanas.botonPagado(f.sem) : f.pend ? '' : X.semanas.accionesPago({ fecha: f.fecha, semana: f.semana, id: f.id, importe: f.importe });
    } }] : [];
    var cx = IN.vista === 'contax';
    var pest = '<div class="pestanas mb" role="tablist">' + [['contax', 'Informe CONTAX (interno)'], ['completo', 'Informe completo (repartidor)']].map(function (p) {
      return '<button role="tab" aria-selected="' + (IN.vista === p[0]) + '" data-infv="' + p[0] + '">' + p[1] + '</button>'; }).join('') + '</div>';
    return pest + '<div class="card mb inf-ficha"><div class="inf-ini">' + esc(ini || '?') + '</div><div class="inf-nom"><h2>' + esc(d.nombre || 'Sin nombre') + '</h2><span class="num muted">ID Yango ' + esc(d.id) + '</span>' +
        (cx ? '' : '<div class="fila-acc" style="margin-top:8px">' + (d.habilitado ? X.chip('ok', 'Habilitado en Yango') : X.chip('mal', 'No habilitado')) + ' ' + (d.retenido ? X.chip('mal', 'Pago retenido') : X.chip('ok', 'Sin retención')) + ' ' +
          (d.faltaFactura ? X.chip('pend', 'Falta factura') : X.chip('ok', 'Facturación en orden')) + ' ' + (d.poliza ? X.chip('ok', 'Con póliza') : X.chip('pend', 'Sin póliza')) + ' ' + (d.contador === 'CONTAX' ? X.chip('contax', 'Cliente CONTAX') : '') + '</div>') + '</div>' +
        '<div class="fila-acc inf-acc">' + (cx ? '<button class="btn" id="infPdfI">' + ic('descargar') + 'PDF interno</button><button class="btn sec" id="infPdf">' + ic('descargar') + 'PDF para el repartidor</button>' : '<button class="btn" id="infPdf">' + ic('descargar') + 'Descargar PDF</button>') +
          (d.telefono ? '<a class="btn sec" href="' + X.wa(d.telefono, 'Hola ' + String(d.nombre || '').split(' ')[0] + ', te escribimos de CONTAX.') + '" target="_blank" rel="noopener">' + ic('whatsapp') + 'WhatsApp</a>' : '') +
          (d.r ? '<button class="btn sec" id="infFicha">' + ic('ojo') + 'Ficha completa</button>' + X.botonHabilitar(d.r.id) : '') + '</div></div>' +
      (cx ? '<style>' + PASOS_CSS + '</style><div class="mb">' + pasosHtml(d, !S.oscuro) + '</div>' : '') +
      (cx ? '<div class="mb" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px">' +
          gruposInternos(d, function (x) { return x.txt === '—' ? '<span class="muted">—</span>' : X.chip(x.tono, x.txt); }).map(function (g) {
            return '<div class="card" style="margin:0"><div class="h2">' + g.titulo + '</div><table class="tabla inf-estado"><tbody>' + g.filas.map(function (x) {
              return '<tr><th style="width:42%;text-align:left;vertical-align:top">' + x[0] + '</th><td style="overflow-wrap:anywhere">' + x[1] + '</td></tr>'; }).join('') + '</tbody></table></div>'; }).join('') +
        '</div>' : '<div class="rejilla r4 mb">' +
        '<div class="kpi"><small>Total cobrado</small><b class="num">' + bs(c.tot) + '</b><em>' + entero(d.hist.length) + ' pagos recibidos</em></div>' +
        '<div class="kpi' + (c.totPend ? ' alerta' : '') + '"><small>Pendiente</small><b class="num">' + bs(c.totPend) + '</b><em>' + entero(c.pend.length) + ' semanas' + (d.retenido ? ' · retenido' : '') + '</em></div>' +
        '<div class="kpi"><small>Último pago</small><b class="num">' + (c.ultimo ? bs(c.ultimo.importe) : '—') + '</b><em>' + (c.ultimo ? X.fecha(c.ultimo.fecha) + ' · ' + esc(c.ultimo.semana) : 'sin pagos') + '</em></div>' +
        '<div class="kpi"><small>Promedio por pago</small><b class="num">' + bs(d.hist.length ? c.tot / d.hist.length : 0) + '</b><em>Débito fiscal 13%: ' + bs(c.tot * 0.13) + '</em></div>' +
      '</div>' +
      '<div class="card mb"><div class="h2">Datos generales</div><div class="datos" style="margin:0">' +
        dato('Razón social', esc(d.razon || '—')) + dato('NIT', '<span class="num">' + esc(d.nit || '—') + '</span>') + dato('Teléfono', '<span class="num">' + esc(d.telefono || '—') + '</span>') + dato('Ciudad', esc(d.ciudad || '—')) + dato('Correo', esc(d.correo || '—')) +
        dato('Banco', esc(d.banco || '—')) + dato('N.º de cuenta', '<span class="num">' + esc(d.cuenta || '—') + '</span>') + dato('Estado en Yango', esc(d.estadoYango || '—')) + dato('Contador', esc(d.contador === 'SINPAGO' ? 'CONTAX (sin pago de ese mes)' : d.contador)) +
      '</div></div>' +
      '<div class="graf-rejilla mb">' +
        '<div class="card"><div class="h2">Ingresos por fecha de pago <small>últimas 12</small></div><div class="grafico"><canvas id="gInfF"></canvas></div></div>' +
        '<div class="card"><div class="h2">Ingresos por mes <small>últimos 12 meses</small></div><div class="grafico"><canvas id="gInfM"></canvas></div></div>' +
      '</div>' +
      '<div class="card mb"><div class="h2">Proyección impositiva <small>por mes de la factura</small></div><div class="grafico"><canvas id="gInfI"></canvas></div></div>') +
      observaciones(d) +
      '<div class="card"><div class="h2">Historial de pagos y facturación <small>' + entero(c.filas.length) + ' filas · ' + bs(c.tot) + ' pagado</small></div>' +
        (c.filas.length ? '<div class="tabla-ancha">' + X.tabla(corregir.concat([
          { t: 'Estado', html: function (f) { return f.nohab ? X.chip('neutro', f.estado) : f.pend ? X.chip(f.ok ? 'pend' : 'mal', f.estado) : X.chip('ok', 'Pagado'); } },
          { t: 'Semana', html: function (f) { return '<b class="num">' + esc(f.semana) + '</b>'; } },
          { t: 'Rango (días)', html: function (f) { return '<span style="white-space:nowrap">' + esc(f.rango) + '</span>'; } },
          { t: 'Importe', clase: 'monto', html: function (f) { return bs(f.importe); } },
          { t: 'Fecha de pago', html: function (f) { return f.fecha ? '<span class="num">' + X.fecha(f.fecha) + '</span>' : '<span class="muted">—</span>'; } },
          { t: 'N.º factura', html: function (f) { return esc(f.factura); } },
          { t: 'Fecha factura', html: function (f) { return esc(f.fechaFactura); } },
          { t: 'NIT factura', html: function (f) { return '<span class="num">' + esc(f.nit) + '</span>'; } },
          { t: 'N.º autorización', html: function (f) { return '<span class="sub num" style="max-width:180px;display:block;overflow:hidden;text-overflow:ellipsis" title="' + esc(f.autorizacion) + '">' + esc(f.autorizacion) + '</span>'; } },
          { t: 'Mes declaración', html: function (f) { return esc(f.mes); } },
          { t: 'Débito fiscal 13%', clase: 'monto', html: function (f) { return bs(f.importe * 0.13); } },
          { t: 'IT 3%', clase: 'monto', html: function (f) { return bs(f.importe * 0.03); } }
        ]), c.filas, { tam: 50, pag: IN.pag || 0, pie: d.hist.length ? '<td colspan="' + (3 + corregir.length) + '">Total pagado</td><td class="monto">' + bs(c.tot) + '</td><td colspan="6"></td><td class="monto">' + bs(c.tot * 0.13) + '</td><td class="monto">' + bs(c.tot * 0.03) + '</td>' : '' }) + '</div>' : X.vacio('Sin pagos registrados')) +
      '</div>';
  }
  function graficos(el, d) {
    var c = cifras(d), col = X.colores(), tip = { callbacks: { label: function (x) { return x.dataset.label + ': ' + bs(x.parsed.y); } } };
    var eje = { y: { ticks: { callback: function (v) { return 'Bs ' + entero(v); } } } };
    var g = function (id, etq, sets, ley) {
      var cv = el.querySelector(id); if (!cv) return;
      X.grafico(cv, { type: 'bar', data: { labels: etq, datasets: sets }, options: { maintainAspectRatio: false, plugins: { legend: { display: !!ley, position: 'bottom' }, tooltip: tip }, scales: eje } });
    };
    g('#gInfF', c.fechas.etq, [{ label: 'Pagado', data: c.fechas.v, backgroundColor: col.fuerte }]);
    g('#gInfM', c.meses.etq, [{ label: 'Total del mes', data: c.meses.v, backgroundColor: col.medio }]);
    g('#gInfI', c.imp.etq, [{ label: 'Débito fiscal (13%)', data: c.imp.df, backgroundColor: col.fuerte }, { label: 'IT (3%)', data: c.imp.it, backgroundColor: col.medio }], true);
  }

  /* ══════════ PÁGINA ══════════ */
  function cargarPerfil(uid) {
    if (IN.perfilDe === uid || !S.portalUsuario) return;
    IN.perfilDe = uid; IN.perfil = null;
    X.dbP.collection('perfiles').doc(uid).get().then(function (d) {
      if (IN.perfilDe !== uid) return;
      IN.perfil = d.exists ? d.data() : null;
      if (S.pagina === 'informe' && IN.perfil) X.refrescar();
    }, function () { });
  }
  X.pagina('informe', {
    t: 'Repartidor', i: 'persona', sec: 'Operación', oculta: true, padre: 'repartidores',
    render: function () {
      var cab = X.titulo('Informe del repartidor', 'Pagos, facturas e impuestos. Con «Descargar PDF» sale el informe para enviárselo.', '<button class="btn sec" data-ir="repartidores">' + ic('repartidor') + 'Volver a Repartidores</button>');
      if (!D.repartidores) return cab + X.esqueleto(2);
      var res = buscar(IN.buscar);
      var caja = '<div class="card mb"><div class="herr"><div class="buscar">' + ic('buscar') + '<input type="search" id="bInf" placeholder="Nombre, ID, celular, NIT, razón social o autorización" value="' + esc(IN.buscar) + '" autocomplete="off"></div>' +
        '</div>' +
        (IN.buscar && !IN.id ? (res.length ? '<div class="lista-res">' + res.map(function (x) {
          return '<button class="fila-res" data-inf="' + esc(x.id) + '"><b>' + esc(x.nombre || 'Sin nombre') + '</b><span class="num muted">ID ' + esc(x.id) + '</span></button>';
        }).join('') + '</div>' : X.vacio('No encontramos a nadie con «' + esc(IN.buscar) + '»', 'Prueba con otra parte del nombre o con el ID.')) : '') + '</div>';
      if (!IN.id) return cab + caja;
      var d = datos(IN.id); cargarPerfil(d.uid);
      return cab + caja + vista(d);
    },
    despues: function (el) {
      var b = el.querySelector('#bInf');
      if (b) b.addEventListener('input', X.debounce(function () { IN.buscar = b.value; IN.id = ''; X.refrescar(); X.setFoco('#bInf'); }, 250));
      el.querySelectorAll('[data-inf]').forEach(function (x) { x.addEventListener('click', function () { abrir(x.getAttribute('data-inf')); }); });
      var p = el.querySelector('#infPdf'); if (p) p.addEventListener('click', function () { pdf(datos(IN.id)); });
      var pi = el.querySelector('#infPdfI'); if (pi) pi.addEventListener('click', function () { pdf(datos(IN.id), true); });
      el.querySelectorAll('[data-infv]').forEach(function (b) { b.addEventListener('click', function () { IN.vista = b.getAttribute('data-infv'); X.refrescar(); }); });
      if (!IN.id || !D.repartidores) return;
      var d = datos(IN.id); graficos(el, d);
      var fi = el.querySelector('#infFicha'); if (fi) fi.addEventListener('click', function () { X.detalleRepartidor(d.uid); });
      el.querySelectorAll('.tabla-ancha [data-pag]').forEach(function (b) { b.addEventListener('click', function () { IN.pag = Number(b.getAttribute('data-pag')); X.refrescar(); }); });
    }
  });
  function abrir(id) {
    var c = candidatos()[String(id)];
    IN.id = String(id); IN.pag = 0; IN.buscar = c && c.nombre ? c.nombre : String(id);
    if (S.pagina === 'informe') X.refrescar(); else X.ir('informe');
  }

  X.informe = { abrir: abrir, _puro: { buscar: buscar, datos: datos, htmlPdf: htmlPdf, cifras: cifras, estadoInterno: estadoInterno, css: function (b) { return INF_CSS.replace(/BASE/g, b); } } };
})();
