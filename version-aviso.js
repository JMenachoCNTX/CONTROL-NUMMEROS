/* Aviso de nueva versión (NUMMEROS)
   Cada 3 minutos (y al volver a la pestaña) revisa si la página o sus archivos .js/.css cambiaron en el servidor.
   Si cambiaron, muestra un aviso para actualizar. No hay que tocar nada al publicar: se detecta solo.
   Uso: <script src="version-aviso.js" data-nombre="Panel" defer></script>
   - Con data-nombre: ventana grande centrada con la imagen de la vista previa del enlace (meta og:image), sin emojis
     (igual que el Portal de repartidores 3.46). Panel, CONTROL, pasarela y Portal del Cliente la usan desde el 16/12/2026.
   - data-texto (opcional): la frase después de «Toca Actualizar ahora para verlas.». La letra es la de la página.
   - Sin data-nombre: la franja chica de abajo, como antes.
   En localhost se prueba con ?verAviso */
(function () {
  if (!/^https?:$/.test(location.protocol)) return;
  var LOCAL = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  if (LOCAL && !/[?&]verAviso/.test(location.search)) return;
  var yo = document.currentScript, NOMBRE = yo && yo.getAttribute("data-nombre"),
      TEXTO = (yo && yo.getAttribute("data-texto")) || "Si estás llenando algo, guárdalo antes.";
  var CADA = 3 * 60 * 1000, base = null, avisado = false;

  function archivos() {
    var l = [location.pathname];
    document.querySelectorAll("script[src],link[rel=stylesheet][href]").forEach(function (e) {
      try { var u = new URL(e.getAttribute("src") || e.getAttribute("href"), location.href); if (u.origin === location.origin) l.push(u.pathname); } catch (x) {}
    });
    return l.filter(function (v, i) { return l.indexOf(v) === i; });
  }
  function huella(t) { var h = 0; for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return t.length + ":" + h; }
  function leer() {
    return Promise.all(archivos().map(function (p) {
      return fetch(p + "?_v=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.text() : ""; }).catch(function () { return null; });
    })).then(function (t) { return t.some(function (x) { return x === null; }) ? null : huella(t.join("\u0001")); });
  }
  /* Imagen de la vista previa del enlace, servida desde este mismo sitio */
  function imagen() {
    var m = document.querySelector('meta[property="og:image"]');
    if (!m) return "";
    try { var u = new URL(m.getAttribute("content"), location.href); return u.origin === location.origin || LOCAL ? u.pathname : ""; } catch (x) { return ""; }
  }
  function grande() {
    var img = imagen(), f = document.createElement("div");
    f.setAttribute("role", "dialog"); f.setAttribute("aria-modal", "true"); f.setAttribute("aria-label", "Nueva versión de " + NOMBRE);
    f.style.cssText = "position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:18px;background:rgba(5,31,32,.62);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);animation:nmVerFondo .25s ease";
    f.innerHTML = '<style>@keyframes nmVerFondo{from{opacity:0}}@keyframes nmVerCaja{from{opacity:0;transform:translateY(18px) scale(.96)}}' +
      '.nmver-b1:hover{filter:brightness(1.06);transform:translateY(-1px)}.nmver-b2:hover{background:rgba(218,241,222,.12)}</style>' +
      '<div style="width:min(480px,100%);max-height:calc(100dvh - 36px);overflow:auto;border-radius:22px;background:#0B2B26;color:#DAF1DE;box-shadow:0 30px 80px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.12);animation:nmVerCaja .35s cubic-bezier(.2,.8,.3,1);font-size:15px;line-height:1.45;font-weight:400">' +
        '<div style="position:relative;aspect-ratio:1200/630;background:#051F20' + (img ? ' url(' + img + ') center/cover no-repeat' : '') + '">' +
          '<span style="position:absolute;left:14px;top:14px;padding:6px 12px;border-radius:999px;background:#DAF1DE;color:#0B2B26;font:700 12px Akshar,Arimo,sans-serif;letter-spacing:.12em;text-transform:uppercase;box-shadow:0 6px 16px rgba(0,0,0,.35)">Nueva versión</span></div>' +
        '<div style="padding:20px 22px 22px">' +
          '<div style="font:700 26px/1.1 Akshar,Arimo,sans-serif;color:#fff;margin-bottom:8px">' + NOMBRE + ' se actualizó</div>' +
          '<p style="margin:0 0 18px;color:#B9D7C2">Hay mejoras nuevas. Toca <b style="color:#fff">Actualizar ahora</b> para verlas. ' + TEXTO + '</p>' +
          '<button type="button" class="nmver-b1" style="display:block;width:100%;border:0;border-radius:999px;padding:14px 18px;background:linear-gradient(180deg,#FFFFFF,#DAF1DE);color:#0B2B26;font:700 17px Akshar,Arimo,sans-serif;letter-spacing:.03em;cursor:pointer;box-shadow:-6px 8px 18px rgba(0,0,0,.35),inset 0 1px 0 #fff;transition:transform .15s,filter .15s">Actualizar ahora</button>' +
          '<button type="button" class="nmver-b2" style="display:block;width:100%;margin-top:8px;border:0;border-radius:999px;padding:11px;background:transparent;color:#8EB69B;font:600 14px Akshar,Arimo,sans-serif;cursor:pointer">Más tarde</button>' +
        '</div></div>';
    return f;
  }
  function chico() {
    var d = document.createElement("div");
    d.setAttribute("role", "status");
    d.style.cssText = "position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:2147483000;display:flex;align-items:center;gap:12px;flex-wrap:wrap;justify-content:center;max-width:calc(100vw - 32px);padding:12px 16px;border-radius:14px;background:#0B2B26;color:#DAF1DE;box-shadow:0 10px 30px rgba(0,0,0,.35);font:500 14px/1.35 Arimo,Helvetica,Arial,sans-serif";
    d.innerHTML = '<span>🔄 Hay una <b>nueva versión</b> del sistema.</span>' +
      '<button type="button" style="border:0;border-radius:9px;padding:8px 14px;background:#8EB69B;color:#051F20;font:700 14px Arimo,Helvetica,Arial,sans-serif;cursor:pointer">Actualizar ahora</button>' +
      '<button type="button" aria-label="Cerrar" style="border:0;background:transparent;color:#DAF1DE;font-size:18px;cursor:pointer;padding:0 4px">✕</button>';
    return d;
  }
  function mostrar() {
    if (avisado) return; avisado = true;
    var d = NOMBRE ? grande() : chico(), b = d.querySelectorAll("button");
    b[0].onclick = function () { location.reload(); };
    b[1].onclick = function () { d.remove(); avisado = false; };   // vuelve a avisar en la próxima revisión
    if (NOMBRE) d.addEventListener("keydown", function (e) { if (e.key === "Escape") b[1].click(); });
    document.body.appendChild(d);
    if (NOMBRE) b[0].focus();
  }
  function revisar() {
    if (avisado || document.hidden) return;
    leer().then(function (h) {
      if (!h) return;
      if (base === null) { base = h; return; }
      if (h !== base) mostrar();
    });
  }
  window.__nmVerAviso = mostrar;
  if (LOCAL) { window.addEventListener("load", function () { setTimeout(mostrar, 500); }); return; }
  setTimeout(revisar, 5000);
  setInterval(revisar, CADA);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) revisar(); });
})();
