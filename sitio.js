// TizaLab · comportamiento del sitio (todo el contenido se ve también sin JavaScript)
(function () {
  'use strict';
  var CORREO = 'contacto@tizalab.cl';
  var doc = document.documentElement;
  doc.classList.add('js');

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
      if (!asunto) return;
      var valor = a.getAttribute('data-asunto');
      for (var k = 0; k < asunto.options.length; k++) {
        if (asunto.options[k].text === valor) { asunto.selectedIndex = k; break; }
      }
    });
  });

  // El formulario arma un correo listo para enviar (no guarda datos en ningún servidor)
  var form = document.getElementById('formContacto');
  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var d = new FormData(form);
      var texto = (d.get('mensaje') || '').toString().trim();
      var cuerpo = [
        'Hola, equipo TizaLab:', '',
        texto || 'Me gustaría conversar sobre ' + d.get('asunto') + '.', '',
        'Nombre: ' + d.get('nombre'),
        'Cargo: ' + (d.get('cargo') || '-'),
        'Colegio y comuna: ' + d.get('colegio')
      ].join('\n');
      location.href = 'mailto:' + CORREO +
        '?subject=' + encodeURIComponent(d.get('asunto') + ' · ' + d.get('colegio')) +
        '&body=' + encodeURIComponent(cuerpo);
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
