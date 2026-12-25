// TizaLab · panel /admin (mensajes, visitas, interés y contenido del sitio).
// Todo lo que llega de visitantes se muestra como texto (textContent), nunca como HTML.
(function () {
  'use strict';
  // El panel no se abre dentro de otra página (evita trampas de clics)
  if (window.top !== window.self) { document.documentElement.textContent = ''; return; }

  var ESTADOS = [
    ['nuevo', 'Nuevo'], ['contactado', 'Contactado'], ['demo', 'Demo agendada'],
    ['cliente', 'Cliente'], ['descartado', 'Descartado']
  ];
  var NOMBRE_ESTADO = {};
  ESTADOS.forEach(function (e) { NOMBRE_ESTADO[e[0]] = e[1]; });
  var PAGINAS = { '/': 'Inicio', '/tecnologia/': 'Tecnología', '/preguntas/': 'Preguntas frecuentes' };
  var CLAVE_TOKEN = 'tizalab-admin-token';
  var CLAVE_API = 'tizalab-admin-api';
  // Comprobante firmado de que en este equipo ya se entró: no abre nada sin la contraseña
  var CLAVE_EQUIPO = 'tizalab-admin-equipo';

  var meta = document.querySelector('meta[name="tizalab-api"]');
  var estado = { token: null, vista: 'resumen', resumen: null, contenido: null, cambios: false, filtro: '' };

  // ---------- Utilidades ----------
  function $(id) { return document.getElementById(id); }
  function el(etiqueta, attrs) {
    var n = document.createElement(etiqueta);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'texto') n.textContent = v;
      else if (k === 'clase') n.className = v;
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else if (k === 'valor') n.value = v;
      else if (v === true) n.setAttribute(k, '');
      else n.setAttribute(k, v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var h = arguments[i];
      if (h === null || h === undefined || h === false) continue;
      if (Array.isArray(h)) h.forEach(function (x) { if (x) n.appendChild(typeof x === 'string' ? document.createTextNode(x) : x); });
      else n.appendChild(typeof h === 'string' ? document.createTextNode(h) : h);
    }
    return n;
  }
  function vaciar(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
  function numero(n) { return Number(n || 0).toLocaleString('es-CL'); }
  function fechaHora(iso) {
    try { return new Date(iso).toLocaleString('es-CL', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Santiago' }); } catch (e) { return iso; }
  }
  function fechaCorta(f) {
    var p = String(f).split('-');
    var meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    return Number(p[2]) + ' ' + meses[Number(p[1]) - 1];
  }
  function nombrePagina(r) { return PAGINAS[r] || r; }
  function avisar(texto, tipo) {
    var a = $('aviso');
    a.textContent = texto;
    a.className = 'adm-aviso' + (tipo ? ' adm-aviso--' + tipo : '');
    a.hidden = false;
    clearTimeout(avisar.t);
    avisar.t = setTimeout(function () { a.hidden = true; }, 4200);
  }
  function apiBase() {
    var v = (meta && meta.getAttribute('content')) || '';
    if (!v) { try { v = localStorage.getItem(CLAVE_API) || ''; } catch (e) { v = ''; } }
    return v.replace(/\/+$/, '');
  }
  function guardarToken(token, recordar) {
    estado.token = token;
    try {
      sessionStorage.setItem(CLAVE_TOKEN, token);
      if (recordar) localStorage.setItem(CLAVE_TOKEN, token); else localStorage.removeItem(CLAVE_TOKEN);
    } catch (e) { /* almacenamiento bloqueado: la sesión dura lo que dure la pestaña */ }
  }
  function leerToken() {
    try { return sessionStorage.getItem(CLAVE_TOKEN) || localStorage.getItem(CLAVE_TOKEN); } catch (e) { return estado.token; }
  }
  function borrarToken() {
    estado.token = null;
    try { sessionStorage.removeItem(CLAVE_TOKEN); localStorage.removeItem(CLAVE_TOKEN); } catch (e) { /* nada */ }
  }

  function llamar(metodo, ruta, cuerpo) {
    var base = apiBase();
    if (!base) return Promise.reject(new Error('Falta la dirección del servidor.'));
    var opciones = { method: metodo, headers: {}, mode: 'cors' };
    if (estado.token) opciones.headers.Authorization = 'Bearer ' + estado.token;
    if (cuerpo !== undefined) { opciones.headers['Content-Type'] = 'application/json'; opciones.body = JSON.stringify(cuerpo); }
    return fetch(base + ruta, opciones).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401 && ruta !== '/admin/entrar') { salir('La sesión venció. Vuelve a entrar.'); }
        if (!r.ok) { var err = new Error(j.error || 'Error ' + r.status); err.datos = j; err.estado = r.status; throw err; }
        return j;
      });
    }, function () { throw new Error('No se pudo conectar con el servidor.'); });
  }

  // ---------- Entrar y salir ----------
  function mostrarEntrar(mensaje) {
    $('vistaPanel').hidden = true;
    $('salir').hidden = true;
    $('vistaEntrar').hidden = false;
    $('errorEntrar').textContent = mensaje || '';
    $('cajaServidor').hidden = Boolean(meta && meta.getAttribute('content'));
    try { $('apiManual').value = localStorage.getItem(CLAVE_API) || ''; } catch (e) { /* nada */ }
    setTimeout(function () { $('clave').focus(); }, 0);
  }
  function salir(mensaje) {
    borrarToken();
    estado.contenido = null;
    estado.cambios = false;
    mostrarEntrar(mensaje);
  }
  $('salir').addEventListener('click', function () {
    if (estado.cambios && !confirm('Hay cambios del contenido sin publicar. ¿Salir igual?')) return;
    salir('');
  });
  $('formEntrar').addEventListener('submit', function (e) {
    e.preventDefault();
    var manual = $('apiManual').value.trim();
    if (manual && !/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:/])/.test(manual + '/')) {
      $('errorEntrar').textContent = 'La dirección del servidor debe empezar con https://';
      return;
    }
    if (manual) { try { localStorage.setItem(CLAVE_API, manual.replace(/\/+$/, '')); } catch (err) { /* nada */ } }
    var boton = $('botonEntrar');
    boton.disabled = true;
    $('errorEntrar').textContent = '';
    var equipo = '';
    try { equipo = localStorage.getItem(CLAVE_EQUIPO) || ''; } catch (err) { /* nada */ }
    llamar('POST', '/admin/entrar', { clave: $('clave').value, equipo: equipo }).then(function (j) {
      guardarToken(j.token, $('recordar').checked);
      try { if (j.equipo) localStorage.setItem(CLAVE_EQUIPO, j.equipo); } catch (err) { /* nada */ }
      $('clave').value = '';
      abrirPanel();
    }, function (err) {
      $('errorEntrar').textContent = err.message;
    }).then(function () { boton.disabled = false; });
  });

  // ---------- Pestañas ----------
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.adm-tabs [role="tab"]'));
  function elegirVista(nombre, foco) {
    if (estado.vista === 'contenido' && nombre !== 'contenido' && estado.cambios &&
        !confirm('Hay cambios del contenido sin publicar. ¿Salir de esta sección igual?')) return;
    estado.vista = nombre;
    tabs.forEach(function (t) {
      var activa = t.getAttribute('data-vista') === nombre;
      t.setAttribute('aria-selected', activa ? 'true' : 'false');
      t.tabIndex = activa ? 0 : -1;
      $('v-' + t.getAttribute('data-vista')).hidden = !activa;
      if (activa && foco) t.focus();
    });
    try { history.replaceState(null, '', '#' + nombre); } catch (e) { /* nada */ }
    ({ resumen: verResumen, mensajes: verMensajes, visitas: verVisitas, interes: verInteres, contenido: verContenido })[nombre]();
  }
  tabs.forEach(function (t, i) {
    t.addEventListener('click', function () { elegirVista(t.getAttribute('data-vista'), false); });
    t.addEventListener('keydown', function (e) {
      var j = null;
      if (e.key === 'ArrowRight') j = (i + 1) % tabs.length;
      else if (e.key === 'ArrowLeft') j = (i - 1 + tabs.length) % tabs.length;
      if (j !== null) { e.preventDefault(); elegirVista(tabs[j].getAttribute('data-vista'), true); }
    });
  });

  function abrirPanel() {
    $('vistaEntrar').hidden = true;
    $('vistaPanel').hidden = false;
    $('salir').hidden = false;
    var inicial = (location.hash || '').slice(1);
    elegirVista(['resumen', 'mensajes', 'visitas', 'interes', 'contenido'].indexOf(inicial) >= 0 ? inicial : 'resumen', false);
  }
  function cargando(caja) { vaciar(caja).appendChild(el('p', { clase: 'adm-suave adm-cargando', texto: 'Cargando…' })); }
  function fallo(caja, err) {
    vaciar(caja).appendChild(el('div', { clase: 'adm-tarjeta adm-tarjeta--error' },
      el('p', { texto: err.message }),
      el('button', { clase: 'btn btn--borde btn--chico', type: 'button', texto: 'Reintentar', onclick: function () { elegirVista(estado.vista, false); } })));
  }
  function actualizarGlobo(n) {
    var g = $('globoNuevos');
    g.hidden = !n;
    g.textContent = n > 99 ? '99+' : String(n || '');
    g.setAttribute('aria-label', n + ' mensajes nuevos');
  }

  // ---------- Resumen ----------
  function tarjetaCifra(valor, nombre, detalle) {
    return el('div', { clase: 'adm-cifra' }, el('b', { texto: valor }), el('span', { texto: nombre }), detalle ? el('small', { texto: detalle }) : null);
  }
  function verResumen() {
    var caja = $('v-resumen');
    cargando(caja);
    llamar('GET', '/admin/resumen').then(function (r) {
      // Con permiso de contenido, se cargan los títulos de las ideas para no mostrar sus identificadores
      if (r.contenido && !estado.contenido) return cargarContenido().then(function () { return r; }, function () { return r; });
      return r;
    }).then(function (r) {
      estado.resumen = r;
      actualizarGlobo(r.mensajes.nuevos);
      vaciar(caja);
      caja.appendChild(el('div', { clase: 'adm-cifras' },
        tarjetaCifra(numero(r.mensajes.nuevos), 'Mensajes nuevos', numero(r.mensajes.total) + ' en total'),
        tarjetaCifra(numero(r.visitas.vistas), 'Visitas', 'últimos 30 días'),
        tarjetaCifra(numero(r.visitas.unicos), 'Visitantes', 'distintos por día, sumados'),
        tarjetaCifra(numero(r.interes.clics), 'Clics en «Me interesa»', 'últimos 30 días')));

      var ultimos = el('div', { clase: 'adm-tarjeta' }, el('h2', { texto: 'Últimos mensajes' }));
      if (!r.mensajes.ultimos.length) ultimos.appendChild(el('p', { clase: 'adm-suave', texto: 'Todavía no llegan mensajes. Cuando alguien escriba desde el sitio, aparecerá aquí.' }));
      else ultimos.appendChild(el('ul', { clase: 'adm-lista' }, r.mensajes.ultimos.map(function (m) {
        return el('li', null, el('button', { type: 'button', clase: 'adm-enlace', onclick: function () { elegirVista('mensajes', false); } },
          el('b', { texto: m.nombre }), ' · ' + m.colegio),
          el('span', { clase: 'adm-chip adm-chip--' + m.estado, texto: NOMBRE_ESTADO[m.estado] || m.estado }),
          el('small', { clase: 'adm-suave', texto: fechaHora(m.creado) + (m.asunto ? ' · ' + m.asunto : '') }));
      })));

      var paginas = el('div', { clase: 'adm-tarjeta' }, el('h2', { texto: 'Páginas más vistas' }), tablaSimple(
        ['Página', 'Visitas'], r.visitas.rutas.map(function (x) { return [nombrePagina(x.ruta), numero(x.vistas)]; }), 'Sin visitas en los últimos 30 días.'));
      var ideas = el('div', { clase: 'adm-tarjeta' }, el('h2', { texto: 'Interés por idea' }), tablaSimple(
        ['Idea', 'Clics'], r.interes.ideas.map(function (x) { return [nombreIdea(x.idea), numero(x.n)]; }), 'Nadie ha marcado «Me interesa» en los últimos 30 días.'));
      caja.appendChild(el('div', { clase: 'adm-rejilla' }, ultimos, el('div', { clase: 'adm-columna' }, paginas, ideas)));
      caja.appendChild(el('p', { clase: 'adm-suave adm-pie', texto: 'Las visitas se cuentan sin cookies y sin guardar direcciones IP. No se cuentan visitas de quienes activaron «No rastrear» en su navegador.' }));
    }, function (err) { fallo(caja, err); });
  }
  function tablaSimple(cabeza, filas, vacio) {
    if (!filas.length) return el('p', { clase: 'adm-suave', texto: vacio });
    return el('table', { clase: 'adm-tabla' },
      el('thead', null, el('tr', null, cabeza.map(function (c) { return el('th', { scope: 'col', texto: c }); }))),
      el('tbody', null, filas.map(function (f) { return el('tr', null, f.map(function (c) { return el('td', { texto: c }); })); })));
  }
  function nombreIdea(id) {
    var c = estado.contenido && estado.contenido.datos;
    if (c) for (var i = 0; i < c.laboratorio.length; i++) if (c.laboratorio[i].id === id) return c.laboratorio[i].titulo;
    var t = String(id).replace(/-/g, ' ');
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  // ---------- Mensajes ----------
  function verMensajes() {
    var caja = $('v-mensajes');
    cargando(caja);
    llamar('GET', '/admin/mensajes' + (estado.filtro ? '?estado=' + estado.filtro : '')).then(function (r) {
      var total = 0;
      Object.keys(r.cuentas).forEach(function (k) { total += r.cuentas[k]; });
      actualizarGlobo(r.cuentas.nuevo || 0);
      vaciar(caja);
      var filtros = el('div', { clase: 'adm-filtros', role: 'group', 'aria-label': 'Filtrar por estado' },
        [['', 'Todos', total]].concat(ESTADOS.map(function (e) { return [e[0], e[1], r.cuentas[e[0]] || 0]; })).map(function (f) {
          return el('button', { type: 'button', clase: 'adm-filtro', 'aria-pressed': estado.filtro === f[0] ? 'true' : 'false',
            onclick: function () { estado.filtro = f[0]; verMensajes(); } }, f[1] + ' ', el('span', { texto: String(f[2]) }));
        }));
      var exportar = el('button', { type: 'button', clase: 'btn btn--borde btn--chico', texto: 'Descargar CSV', onclick: function () { descargarCsv(r.mensajes); } });
      caja.appendChild(el('div', { clase: 'adm-encabezado' }, filtros, r.mensajes.length ? exportar : null));
      if (!r.mensajes.length) {
        caja.appendChild(el('div', { clase: 'adm-tarjeta adm-vacio' }, el('p', { texto: estado.filtro ? 'No hay mensajes con este estado.' : 'Todavía no llegan mensajes del sitio.' })));
        return;
      }
      caja.appendChild(el('div', { clase: 'adm-mensajes' }, r.mensajes.map(tarjetaMensaje)));
    }, function (err) { fallo(caja, err); });
  }

  function tarjetaMensaje(m) {
    var selector = el('select', { 'aria-label': 'Estado del mensaje de ' + m.nombre },
      ESTADOS.map(function (e) { var o = el('option', { value: e[0], texto: e[1] }); if (e[0] === m.estado) o.selected = true; return o; }));
    selector.addEventListener('change', function () {
      llamar('PATCH', '/admin/mensajes/' + m.id, { estado: selector.value }).then(function () {
        m.estado = selector.value;
        avisar('Estado actualizado: ' + NOMBRE_ESTADO[m.estado] + '.', 'ok');
        if (estado.filtro) verMensajes();
        else llamar('GET', '/admin/resumen').then(function (r) { actualizarGlobo(r.mensajes.nuevos); }, function () {});
      }, function (err) { selector.value = m.estado; avisar(err.message, 'error'); });
    });
    var notas = el('textarea', { rows: '2', maxlength: '2000', placeholder: 'Notas internas (solo las ves tú)', 'aria-label': 'Notas sobre ' + m.nombre });
    notas.value = m.notas || '';
    var guardar = el('button', { type: 'button', clase: 'btn btn--borde btn--chico', texto: 'Guardar nota', onclick: function () {
      llamar('PATCH', '/admin/mensajes/' + m.id, { notas: notas.value }).then(function () { m.notas = notas.value; avisar('Nota guardada.', 'ok'); },
        function (err) { avisar(err.message, 'error'); });
    } });
    var borrar = el('button', { type: 'button', clase: 'adm-borrar', texto: 'Borrar', onclick: function () {
      if (!confirm('¿Borrar el mensaje de ' + m.nombre + '? No se puede deshacer.')) return;
      llamar('DELETE', '/admin/mensajes/' + m.id).then(function () { avisar('Mensaje borrado.', 'ok'); verMensajes(); },
        function (err) { avisar(err.message, 'error'); });
    } });
    var asunto = encodeURIComponent('Re: ' + (m.asunto || 'Tu mensaje a TizaLab'));
    return el('article', { clase: 'adm-tarjeta adm-mensaje' + (m.estado === 'nuevo' ? ' adm-mensaje--nuevo' : '') },
      el('header', { clase: 'adm-mensaje__cabeza' },
        el('div', null,
          el('h3', { texto: m.nombre }),
          el('p', { clase: 'adm-suave', texto: [m.cargo, m.colegio].filter(Boolean).join(' · ') })),
        selector),
      el('p', { clase: 'adm-mensaje__meta' },
        m.asunto ? el('span', { clase: 'adm-chip', texto: m.asunto }) : null,
        el('time', { datetime: m.creado, texto: fechaHora(m.creado) })),
      m.mensaje ? el('p', { clase: 'adm-mensaje__texto', texto: m.mensaje }) : el('p', { clase: 'adm-suave', texto: 'Sin mensaje escrito.' }),
      el('p', { clase: 'adm-mensaje__contacto' },
        el('a', { href: 'mailto:' + encodeURIComponent(m.correo).replace('%40', '@') + '?subject=' + asunto, texto: m.correo }),
        m.telefono ? el('a', { href: 'tel:' + m.telefono.replace(/[^0-9+]/g, ''), texto: m.telefono }) : null),
      el('div', { clase: 'adm-mensaje__notas' }, notas, el('div', { clase: 'adm-acciones' }, guardar, borrar)));
  }

  function descargarCsv(lista) {
    var columnas = [['creado', 'Fecha'], ['nombre', 'Nombre'], ['cargo', 'Cargo'], ['correo', 'Correo'], ['telefono', 'Teléfono'],
      ['colegio', 'Colegio'], ['asunto', 'Asunto'], ['mensaje', 'Mensaje'], ['estado', 'Estado'], ['notas', 'Notas']];
    var celda = function (v) {
      var t = String(v === null || v === undefined ? '' : v);
      if (/^[\s\u0000-\u001f]*[=+\-@\uff1d\uff0b\uff0d\uff20]|^[\t\r\n]/.test(t)) t = "'" + t; // evita que una planilla lo lea como fórmula
      return '"' + t.replace(/"/g, '""') + '"';
    };
    var filas = [columnas.map(function (c) { return celda(c[1]); }).join(';')].concat(lista.map(function (m) {
      return columnas.map(function (c) { return celda(c[0] === 'estado' ? NOMBRE_ESTADO[m.estado] : c[0] === 'creado' ? fechaHora(m.creado) : m[c[0]]); }).join(';');
    }));
    var blob = new Blob(['﻿' + filas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = el('a', { href: URL.createObjectURL(blob), download: 'mensajes-tizalab-' + new Date().toISOString().slice(0, 10) + '.csv' });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  // ---------- Visitas ----------
  estado.dias = 30;
  function verVisitas() {
    var caja = $('v-visitas');
    cargando(caja);
    llamar('GET', '/admin/visitas?dias=' + estado.dias).then(function (r) {
      vaciar(caja);
      var rango = el('select', { 'aria-label': 'Período' }, [7, 30, 90, 365].map(function (d) {
        var o = el('option', { value: String(d), texto: d === 365 ? 'Último año' : 'Últimos ' + d + ' días' });
        if (d === estado.dias) o.selected = true;
        return o;
      }));
      rango.addEventListener('change', function () { estado.dias = Number(rango.value); verVisitas(); });
      var totalV = 0, totalU = 0;
      r.serie.forEach(function (d) { totalV += d.vistas; totalU += d.unicos; });
      caja.appendChild(el('div', { clase: 'adm-encabezado' },
        el('p', { clase: 'adm-resumen-linea' }, el('b', { texto: numero(totalV) }), ' visitas · ', el('b', { texto: numero(totalU) }), ' visitantes por día, sumados'),
        rango));
      caja.appendChild(el('div', { clase: 'adm-tarjeta' }, el('h2', { texto: 'Visitas por día' }), grafico(r.serie)));
      caja.appendChild(el('div', { clase: 'adm-rejilla adm-rejilla--mitades' },
        el('div', { clase: 'adm-tarjeta' }, el('h2', { texto: 'Páginas' }),
          tablaSimple(['Página', 'Visitas'], r.rutas.map(function (x) { return [nombrePagina(x.ruta), numero(x.vistas)]; }), 'Sin visitas en este período.')),
        el('div', { clase: 'adm-tarjeta' }, el('h2', { texto: 'Desde dónde llegan' }),
          tablaSimple(['Sitio', 'Visitas'], r.origenes.map(function (x) { return [x.dominio, numero(x.n)]; }), 'Sin datos: la mayoría entra directo o desde buscadores que no informan el origen.'))));
    }, function (err) { fallo(caja, err); });
  }

  // Barras de visitas por día y una línea con los visitantes distintos (SVG hecho a mano)
  function grafico(serie) {
    var NS = 'http://www.w3.org/2000/svg';
    var W = 720, H = 220, izq = 40, der = 8, arriba = 12, abajo = 28;
    var max = 0;
    serie.forEach(function (d) { if (d.vistas > max) max = d.vistas; });
    var tope = max <= 4 ? 4 : Math.ceil(max / 4) * 4;
    var ancho = (W - izq - der) / serie.length;
    var y = function (v) { return arriba + (H - arriba - abajo) * (1 - v / tope); };
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('class', 'adm-grafico');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Visitas por día: ' + serie.length + ' días, máximo ' + max + ' visitas en un día');
    function nodo(tipo, attrs, textoNodo) {
      var n = document.createElementNS(NS, tipo);
      Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
      if (textoNodo !== undefined) n.textContent = textoNodo;
      svg.appendChild(n);
      return n;
    }
    [0, tope / 2, tope].forEach(function (v) {
      nodo('line', { x1: izq, x2: W - der, y1: y(v), y2: y(v), class: 'adm-grafico__guia' });
      nodo('text', { x: izq - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'adm-grafico__eje' }, numero(v));
    });
    var puntos = [];
    serie.forEach(function (d, i) {
      var x = izq + i * ancho;
      var alto = H - abajo - y(d.vistas);
      var barra = nodo('rect', { x: x + ancho * 0.15, y: y(d.vistas), width: Math.max(1, ancho * 0.7), height: Math.max(0, alto), rx: Math.min(3, ancho * 0.2), class: 'adm-grafico__barra' });
      var titulo = document.createElementNS(NS, 'title');
      titulo.textContent = fechaCorta(d.fecha) + ': ' + d.vistas + ' visitas, ' + d.unicos + ' visitantes';
      barra.appendChild(titulo);
      puntos.push((x + ancho / 2).toFixed(1) + ',' + y(d.unicos).toFixed(1));
    });
    nodo('polyline', { points: puntos.join(' '), class: 'adm-grafico__linea' });
    var marcas = serie.length <= 7 ? serie.map(function (_, i) { return i; }) : [0, Math.floor((serie.length - 1) / 2), serie.length - 1];
    marcas.forEach(function (i) {
      var x = izq + i * ancho + ancho / 2;
      nodo('text', { x: x, y: H - 8, 'text-anchor': i === 0 && serie.length > 7 ? 'start' : i === serie.length - 1 && serie.length > 7 ? 'end' : 'middle', class: 'adm-grafico__eje' }, fechaCorta(serie[i].fecha));
    });
    return el('figure', { clase: 'adm-figura' }, svg,
      el('figcaption', { clase: 'adm-leyenda' },
        el('span', { clase: 'adm-leyenda__barra' }), 'Visitas', el('span', { clase: 'adm-leyenda__linea' }), 'Visitantes distintos'));
  }

  // ---------- Interés ----------
  // El ancho va por CSSOM (no por el atributo style), que la política de seguridad permite
  function relleno(pct) { var d = el('div', { clase: 'adm-barras__relleno' }); d.style.width = pct + '%'; return d; }
  function verInteres() {
    var caja = $('v-interes');
    cargando(caja);
    var conContenido = estado.contenido ? Promise.resolve() : cargarContenido().catch(function () { return null; });
    Promise.all([llamar('GET', '/admin/interes'), conContenido]).then(function (res) {
      var r = res[0];
      vaciar(caja);
      var c = estado.contenido && estado.contenido.datos;
      var porId = {};
      r.ideas.forEach(function (x) { porId[x.idea] = x; });
      var filas = c ? c.laboratorio.map(function (i) { return { id: i.id, titulo: i.titulo, estadoIdea: i.estado, total: porId[i.id] ? porId[i.id].total : 0, ultimos: porId[i.id] ? porId[i.id].ultimos30 : 0 }; })
        : r.ideas.map(function (x) { return { id: x.idea, titulo: x.idea, total: x.total, ultimos: x.ultimos30 }; });
      if (c) r.ideas.forEach(function (x) {
        if (!c.laboratorio.some(function (i) { return i.id === x.idea; })) filas.push({ id: x.idea, titulo: x.idea + ' (ya no está en el sitio)', total: x.total, ultimos: x.ultimos30 });
      });
      filas.sort(function (a, b) { return b.total - a.total; });
      var max = 1;
      filas.forEach(function (f) { if (f.total > max) max = f.total; });
      caja.appendChild(el('div', { clase: 'adm-tarjeta' },
        el('h2', { texto: 'Clics en «Me interesa» por idea del Laboratorio' }),
        el('p', { clase: 'adm-suave', texto: 'Cada persona cuenta una vez por idea y por día. Sirve para decidir qué construir primero.' }),
        filas.length ? el('ul', { clase: 'adm-barras' }, filas.map(function (f) {
          return el('li', null,
            el('div', { clase: 'adm-barras__nombre' }, el('b', { texto: f.titulo }), f.estadoIdea ? el('span', { clase: 'adm-chip', texto: f.estadoIdea }) : null),
            el('div', { clase: 'adm-barras__pista' }, relleno(Math.round(100 * f.total / max))),
            el('div', { clase: 'adm-barras__num' }, el('b', { texto: numero(f.total) }), el('small', { texto: numero(f.ultimos) + ' en 30 días' })));
        })) : el('p', { clase: 'adm-suave', texto: 'Todavía no hay clics.' })));
    }, function (err) { fallo(caja, err); });
  }

  // ---------- Contenido ----------
  function copia(x) { return JSON.parse(JSON.stringify(x)); }
  function cargarContenido() {
    return llamar('GET', '/admin/contenido').then(function (r) {
      estado.contenido = { datos: r.contenido, original: copia(r.contenido), sha: r.sha, iconos: r.iconos, estados: r.estados };
      return estado.contenido;
    });
  }
  function slug(t, usados) {
    var base = String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 34) || 'item';
    if (base.length < 2) base = base + '-x';
    var s = base, n = 2;
    while (usados.indexOf(s) >= 0) s = base + '-' + n++;
    return s;
  }
  function marcarCambio() {
    estado.cambios = JSON.stringify(estado.contenido.datos) !== JSON.stringify(estado.contenido.original);
    var barra = document.querySelector('.adm-publicar');
    if (barra) barra.classList.toggle('adm-publicar--cambios', estado.cambios);
    var t = $('textoCambios');
    if (t) t.textContent = estado.cambios ? 'Hay cambios sin publicar.' : 'Sin cambios.';
    var p = $('cuentaPortada');
    if (p) {
      var n = 0;
      estado.contenido.datos.preguntas.forEach(function (g) { g.items.forEach(function (q) { if (q.portada) n++; }); });
      p.textContent = 'En la portada: ' + n + ' de 4 preguntas';
      p.classList.toggle('adm-error', n > 4);
    }
  }
  window.addEventListener('beforeunload', function (e) { if (estado.cambios) { e.preventDefault(); e.returnValue = ''; } });

  function campo(etiqueta, control, ayuda) {
    return el('label', { clase: 'adm-campo' }, el('span', { texto: etiqueta }), control, ayuda ? el('small', { clase: 'adm-suave', texto: ayuda }) : null);
  }
  function entrada(obj, clave, max, multilinea) {
    var c = el(multilinea ? 'textarea' : 'input', { maxlength: String(max), rows: multilinea ? '3' : null });
    c.value = obj[clave] || '';
    c.addEventListener('input', function () { obj[clave] = c.value; marcarCambio(); });
    return c;
  }
  function selector(obj, clave, opciones) {
    var s = el('select', null, opciones.map(function (o) { var op = el('option', { value: o, texto: o }); if (o === obj[clave]) op.selected = true; return op; }));
    s.addEventListener('change', function () { obj[clave] = s.value; marcarCambio(); });
    return s;
  }
  function botonesOrden(lista, i, redibujar, nombre) {
    return el('div', { clase: 'adm-orden' },
      el('button', { type: 'button', clase: 'adm-icono-btn', 'aria-label': 'Subir ' + nombre, title: 'Subir', disabled: i === 0, texto: '↑',
        onclick: function () { var x = lista.splice(i, 1)[0]; lista.splice(i - 1, 0, x); marcarCambio(); redibujar(); } }),
      el('button', { type: 'button', clase: 'adm-icono-btn', 'aria-label': 'Bajar ' + nombre, title: 'Bajar', disabled: i === lista.length - 1, texto: '↓',
        onclick: function () { var x = lista.splice(i, 1)[0]; lista.splice(i + 1, 0, x); marcarCambio(); redibujar(); } }),
      el('button', { type: 'button', clase: 'adm-icono-btn adm-icono-btn--quitar', 'aria-label': 'Quitar ' + nombre, title: 'Quitar', disabled: lista.length === 1, texto: '×',
        onclick: function () { if (confirm('¿Quitar ' + nombre + '?')) { lista.splice(i, 1); marcarCambio(); redibujar(); } } }));
  }

  function verContenido() {
    var caja = $('v-contenido');
    if (estado.contenido) { dibujarEditor(); return; }
    cargando(caja);
    cargarContenido().then(dibujarEditor, function (err) {
      vaciar(caja);
      if (err.datos && err.datos.sinToken) {
        caja.appendChild(el('div', { clase: 'adm-tarjeta' },
          el('h2', { texto: 'Editar el contenido desde aquí' }),
          el('p', { texto: 'Falta un permiso para guardar en GitHub. Se configura una sola vez:' }),
          el('ol', { clase: 'adm-pasos' },
            el('li', { texto: 'En GitHub: Settings › Developer settings › Personal access tokens › Fine-grained tokens › Generate new token.' }),
            el('li', { texto: 'Repositorio: solo jesukrister/tizalab. Permisos: Contents «Read and write» y Actions «Read-only».' }),
            el('li', { texto: 'En Cloudflare, en el Worker tizalab-api: Settings › Variables and Secrets › agregar el secreto GITHUB_TOKEN con ese token.' })),
          el('p', { clase: 'adm-suave', texto: 'Mientras tanto, el contenido se puede editar en fuente/contenido.json del repositorio.' })));
      } else fallo(caja, err);
    });
  }

  function dibujarEditor() {
    var caja = vaciar($('v-contenido'));
    var c = estado.contenido.datos;

    // Cifras
    var cifras = el('div', { clase: 'adm-tarjeta' }, el('h2', { texto: 'Cifras' }),
      el('p', { clase: 'adm-suave', texto: 'Las cuatro cifras de la portada y de la página de tecnología.' }),
      el('div', { clase: 'adm-cifras-editor' }, c.cifras.map(function (x, i) {
        return el('div', { clase: 'adm-fila-cifra' },
          campo('Cifra ' + (i + 1), entrada(x, 'valor', 12)),
          campo('Qué significa', entrada(x, 'texto', 80)));
      })));

    // Laboratorio
    var listaIdeas = el('div', { clase: 'adm-items' });
    function dibujarIdeas() {
      vaciar(listaIdeas);
      c.laboratorio.forEach(function (x, i) {
        listaIdeas.appendChild(el('div', { clase: 'adm-item' },
          el('div', { clase: 'adm-item__cabeza' },
            el('b', { texto: 'Idea ' + (i + 1) }),
            x.id ? el('small', { clase: 'adm-suave', texto: 'id: ' + x.id }) : el('small', { clase: 'adm-suave', texto: 'nueva' }),
            botonesOrden(c.laboratorio, i, dibujarIdeas, 'la idea ' + (i + 1))),
          el('div', { clase: 'adm-item__campos adm-item__campos--idea' },
            campo('Título', entrada(x, 'titulo', 60)),
            campo('Estado', selector(x, 'estado', estado.contenido.estados)),
            campo('Ícono', selector(x, 'icono', estado.contenido.iconos))),
          campo('Texto', entrada(x, 'texto', 240, true))));
      });
      agregarIdea.disabled = c.laboratorio.length >= 9;
    }
    var agregarIdea = el('button', { type: 'button', clase: 'btn btn--borde btn--chico', texto: '+ Agregar idea', onclick: function () {
      c.laboratorio.push({ id: '', icono: estado.contenido.iconos.indexOf('target') >= 0 ? 'target' : estado.contenido.iconos[0], estado: 'Idea', titulo: '', texto: '' });
      marcarCambio(); dibujarIdeas();
    } });
    dibujarIdeas();
    var laboratorio = el('div', { clase: 'adm-tarjeta' }, el('h2', { texto: 'Laboratorio' }),
      el('p', { clase: 'adm-suave', texto: 'Ideas de la portada con su botón «Me interesa». El identificador no cambia al editar el título, así no se pierden los clics.' }),
      listaIdeas, agregarIdea);

    // Preguntas
    var listaGrupos = el('div', { clase: 'adm-items' });
    function dibujarGrupos() {
      vaciar(listaGrupos);
      c.preguntas.forEach(function (g, gi) {
        var items = el('div', { clase: 'adm-subitems' });
        g.items.forEach(function (q, qi) {
          var marca = el('input', { type: 'checkbox' });
          marca.checked = q.portada === true;
          marca.addEventListener('change', function () { if (marca.checked) q.portada = true; else delete q.portada; marcarCambio(); });
          items.appendChild(el('div', { clase: 'adm-subitem' },
            el('div', { clase: 'adm-item__cabeza' }, el('b', { texto: 'Pregunta ' + (qi + 1) }),
              el('label', { clase: 'adm-check' }, marca, ' En la portada'),
              botonesOrden(g.items, qi, dibujarGrupos, 'la pregunta ' + (qi + 1))),
            campo('Pregunta', entrada(q, 'pregunta', 140)),
            campo('Respuesta', entrada(q, 'respuesta', 900, true))));
        });
        listaGrupos.appendChild(el('div', { clase: 'adm-item' },
          el('div', { clase: 'adm-item__cabeza' },
            el('b', { texto: 'Tema ' + (gi + 1) }),
            g.id ? el('small', { clase: 'adm-suave', texto: 'id: ' + g.id }) : el('small', { clase: 'adm-suave', texto: 'nuevo' }),
            botonesOrden(c.preguntas, gi, dibujarGrupos, 'el tema ' + (gi + 1))),
          campo('Nombre del tema', entrada(g, 'titulo', 40)),
          items,
          el('button', { type: 'button', clase: 'btn btn--borde btn--chico', texto: '+ Agregar pregunta', disabled: g.items.length >= 12,
            onclick: function () { g.items.push({ pregunta: '', respuesta: '' }); marcarCambio(); dibujarGrupos(); } })));
      });
      agregarGrupo.disabled = c.preguntas.length >= 8;
      marcarCambio();
    }
    var agregarGrupo = el('button', { type: 'button', clase: 'btn btn--borde btn--chico', texto: '+ Agregar tema', onclick: function () {
      c.preguntas.push({ id: '', titulo: '', items: [{ pregunta: '', respuesta: '' }] });
      marcarCambio(); dibujarGrupos();
    } });
    var preguntas = el('div', { clase: 'adm-tarjeta' }, el('h2', { texto: 'Preguntas frecuentes' }),
      el('p', { clase: 'adm-suave', id: 'cuentaPortada' }),
      listaGrupos, agregarGrupo);
    dibujarGrupos();

    // Barra para publicar
    var errores = el('div', { clase: 'adm-errores', id: 'erroresContenido', role: 'alert' });
    var estadoPub = el('p', { clase: 'adm-suave', id: 'estadoPublicacion' });
    var publicar = el('button', { type: 'button', clase: 'btn btn--negro', id: 'botonPublicar', texto: 'Publicar cambios', onclick: publicarContenido });
    var descartar = el('button', { type: 'button', clase: 'btn btn--borde', texto: 'Descartar', onclick: function () {
      if (!estado.cambios || confirm('¿Descartar los cambios sin publicar?')) {
        estado.contenido.datos = copia(estado.contenido.original); estado.cambios = false; dibujarEditor();
      }
    } });
    caja.appendChild(el('div', { clase: 'adm-contenido' }, cifras, laboratorio, preguntas, errores));
    caja.appendChild(el('div', { clase: 'adm-publicar' },
      el('div', null, el('b', { id: 'textoCambios', texto: 'Sin cambios.' }), estadoPub),
      el('div', { clase: 'adm-acciones' }, descartar, publicar)));
    marcarCambio();
  }

  function publicarContenido() {
    var c = estado.contenido.datos;
    var usados = c.laboratorio.map(function (x) { return x.id; }).filter(Boolean);
    c.laboratorio.forEach(function (x) { if (!x.id) { x.id = slug(x.titulo, usados); usados.push(x.id); } });
    var usadosG = c.preguntas.map(function (g) { return g.id; }).filter(Boolean);
    c.preguntas.forEach(function (g) { if (!g.id) { g.id = slug(g.titulo, usadosG); usadosG.push(g.id); } });
    var boton = $('botonPublicar');
    var errores = vaciar($('erroresContenido'));
    boton.disabled = true;
    $('estadoPublicacion').textContent = 'Guardando…';
    llamar('PUT', '/admin/contenido', { contenido: c, sha: estado.contenido.sha }).then(function (r) {
      estado.contenido.sha = r.sha;
      estado.contenido.original = copia(c);
      marcarCambio();
      dibujarEditor();
      avisar('Cambios guardados. El sitio se actualiza en uno o dos minutos.', 'ok');
      seguirPublicacion(r.commit, r.enlace);
    }, function (err) {
      $('estadoPublicacion').textContent = '';
      errores.appendChild(el('p', { texto: err.message }));
      if (err.datos && err.datos.errores) errores.appendChild(el('ul', null, err.datos.errores.map(function (t) { return el('li', { texto: t }); })));
      errores.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }).then(function () { var b = $('botonPublicar'); if (b) b.disabled = false; });
  }

  function seguirPublicacion(commit, enlace) {
    var intentos = 0;
    var mostrar = function (texto, url) {
      var p = $('estadoPublicacion');
      if (!p) return;
      vaciar(p).appendChild(document.createTextNode(texto + ' '));
      if (url) p.appendChild(el('a', { href: url, target: '_blank', rel: 'noopener', texto: 'Ver en GitHub' }));
    };
    mostrar('Guardado en GitHub. Publicando el sitio…', enlace);
    var revisar = function () {
      intentos++;
      llamar('GET', '/admin/publicacion').then(function (r) {
        if (!r.disponible) { mostrar('Guardado. El sitio se actualiza en uno o dos minutos.', enlace); return; }
        var u = r.ultima;
        if (u && u.commit === commit && u.estado === 'completed') {
          if (u.resultado === 'success') mostrar('Listo: el sitio ya muestra los cambios.', null);
          else mostrar('La publicación falló. Revisa el detalle:', u.enlace);
          return;
        }
        if (intentos < 30) { mostrar('Publicando el sitio…', u && u.commit === commit ? u.enlace : enlace); setTimeout(revisar, 8000); }
        else mostrar('La publicación está tardando más de lo normal.', u && u.enlace);
      }, function () { if (intentos < 30) setTimeout(revisar, 8000); });
    };
    setTimeout(revisar, 6000);
  }

  // ---------- Inicio ----------
  estado.token = leerToken();
  if (estado.token && apiBase()) abrirPanel();
  else mostrarEntrar(apiBase() ? '' : 'Escribe la dirección del servidor abajo para entrar.');
  if (!apiBase()) $('cajaServidor').open = true;
})();
