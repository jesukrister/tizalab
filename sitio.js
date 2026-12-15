// TizaLab · comportamiento del sitio (todo el contenido se ve también sin JavaScript)
(function () {
  'use strict';
  var CORREO = 'contacto@tizalab.cl';
  var doc = document.documentElement;
  doc.classList.add('js');

  // Servidor de TizaLab (Worker). Sin dirección, el sitio funciona igual: el formulario abre el correo.
  var metaApi = document.querySelector('meta[name="tizalab-api"]');
  var API = metaApi ? metaApi.getAttribute('content') : '';
  // Sin seguimiento si el navegador lo pide (No rastrear o Global Privacy Control)
  var privado = navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.globalPrivacyControl === true;
  function avisar(ruta, datos) {
    if (!API || privado) return;
    var cuerpo = JSON.stringify(datos);
    try {
      // text/plain evita la consulta previa (CORS) y sendBeacon sobrevive al cambio de página
      if (navigator.sendBeacon && navigator.sendBeacon(API + ruta, new Blob([cuerpo], { type: 'text/plain' }))) return;
      fetch(API + ruta, { method: 'POST', body: cuerpo, keepalive: true, mode: 'cors' }).catch(function () {});
    } catch (err) { /* contar visitas nunca debe romper la página */ }
  }
  if (API && !/^(localhost|127\.)/.test(location.hostname) || API && /[?&]contar=1/.test(location.search)) {
    var origen = '';
    try { if (document.referrer) origen = new URL(document.referrer).hostname; } catch (err) { origen = ''; }
    if (origen === location.hostname) origen = '';
    avisar('/api/visita', { r: location.pathname, d: origen });
  }

  var anio = document.getElementById('anio');
  if (anio) anio.textContent = String(new Date().getFullYear());

  // Borde de la barra al bajar
  var nav = document.querySelector('.nav');
  var alBajar = function () { if (nav) nav.classList.toggle('con-borde', window.scrollY > 8); };
  alBajar();
  window.addEventListener('scroll', alBajar, { passive: true });

  // Menú del celular: se cierra al elegir una sección
  var chk = document.getElementById('menuAbrir');
  document.querySelectorAll('.nav__menu a').forEach(function (a) {
    a.addEventListener('click', function () { if (chk) chk.checked = false; });
  });

  // Pestañas de TizaLab Colegio
  var tabs = Array.prototype.slice.call(document.querySelectorAll('[role="tab"]'));
  function elegir(tab, foco) {
    tabs.forEach(function (t) {
      var activa = t === tab;
      t.setAttribute('aria-selected', activa ? 'true' : 'false');
      t.tabIndex = activa ? 0 : -1;
      var panel = document.getElementById(t.getAttribute('aria-controls'));
      if (panel) panel.hidden = !activa;
    });
    if (foco) tab.focus();
  }
  if (tabs.length) {
    elegir(tabs[0], false);
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { elegir(t, false); });
      t.addEventListener('keydown', function (e) {
        var j = null;
        if (e.key === 'ArrowRight') j = (i + 1) % tabs.length;
        else if (e.key === 'ArrowLeft') j = (i - 1 + tabs.length) % tabs.length;
        else if (e.key === 'Home') j = 0;
        else if (e.key === 'End') j = tabs.length - 1;
        if (j !== null) { e.preventDefault(); elegir(tabs[j], true); }
      });
    });
  }

  // Los enlaces «Me interesa» eligen el asunto del formulario
  var asunto = document.getElementById('asunto');
  document.querySelectorAll('[data-asunto]').forEach(function (a) {
    a.addEventListener('click', function () {
      var idea = a.getAttribute('data-idea');
      if (idea) avisar('/api/interes', { idea: idea });
      if (!asunto) return;
      var valor = a.getAttribute('data-asunto');
      for (var k = 0; k < asunto.options.length; k++) {
        if (asunto.options[k].text === valor) { asunto.selectedIndex = k; break; }
      }
    });
  });

  // Formulario de contacto: se guarda en el servidor de TizaLab; si no hay servidor
  // o falla, se abre el correo de la persona con el mensaje listo.
  var form = document.getElementById('formContacto');
  if (form) {
    var abierto = Date.now();
    var nota = document.getElementById('formNota');
    var boton = form.querySelector('button[type="submit"]');
    var avisoNota = function (texto, tipo) {
      if (!nota) return;
      nota.textContent = texto;
      nota.className = 'form__nota' + (tipo ? ' form__nota--' + tipo : '');
    };
    var porCorreo = function (d) {
      var texto = (d.get('mensaje') || '').toString().trim();
      var cuerpo = [
        'Hola, equipo TizaLab:', '',
        texto || 'Me gustaría conversar sobre ' + d.get('asunto') + '.', '',
        'Nombre: ' + d.get('nombre'),
        'Cargo: ' + (d.get('cargo') || '-'),
        'Colegio y comuna: ' + d.get('colegio'),
        'Teléfono: ' + (d.get('telefono') || '-')
      ].join('\n');
      location.href = 'mailto:' + CORREO +
        '?subject=' + encodeURIComponent(d.get('asunto') + ' · ' + d.get('colegio')) +
        '&body=' + encodeURIComponent(cuerpo);
    };
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var d = new FormData(form);
      if (!API) { porCorreo(d); return; }
      var datos = { t: Date.now() - abierto };
      ['nombre', 'cargo', 'correo', 'telefono', 'colegio', 'asunto', 'mensaje', 'web'].forEach(function (k) {
        datos[k] = (d.get(k) || '').toString().trim();
      });
      if (boton) boton.disabled = true;
      avisoNota('Enviando…', '');
      fetch(API + '/api/contacto', { method: 'POST', body: JSON.stringify(datos), mode: 'cors' })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          if (res.ok) {
            form.reset();
            abierto = Date.now();
            avisoNota('¡Gracias! Recibimos tu mensaje y te escribimos a la brevedad.', 'ok');
          } else {
            avisoNota(res.j.error || 'No pudimos enviar el mensaje. Escríbenos a ' + CORREO + '.', 'error');
          }
        })
        .catch(function () {
          avisoNota('No pudimos conectar con el servidor. Abrimos tu correo con el mensaje listo.', 'error');
          porCorreo(d);
        })
        .then(function () { if (boton) boton.disabled = false; });
    });
  }

  // Aparecer suave al bajar
  var bloques = document.querySelectorAll('.cabeza, .producto, .tarjeta, .cifras, .ing, .idea, .pasos li, .nosotros > *, .faq > *, .contacto, .ficha, .banda, .faq-grupo');
  if ('IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    var io = new IntersectionObserver(function (entradas) {
      entradas.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('visto'); io.unobserve(en.target); }
      });
    }, { rootMargin: '0px 0px -6% 0px' });
    bloques.forEach(function (b) { b.classList.add('aparece'); io.observe(b); });
  }
})();
