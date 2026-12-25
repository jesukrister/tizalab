// TizaLab API · Worker de Cloudflare (un solo archivo, sin dependencias).
//
// Guarda lo que llega desde el sitio de TizaLab y lo muestra en el panel /admin:
//   - mensajes del formulario de contacto,
//   - clics en «Me interesa» del Laboratorio,
//   - visitas por página, sin cookies y respetando «No rastrear» / Global Privacy Control,
//   - edición del contenido del sitio (cifras, ideas y preguntas), que se guarda en GitHub.
//
// Es independiente de CorrigeYa: otro Worker, otra base de datos y otras claves.
//
// Configuración en Cloudflare (Settings del Worker):
//   DB            Enlace (binding) a una base D1 propia, por ejemplo «tizalab». Las tablas se crean solas.
//   ADMIN_CLAVE   Secreto. Contraseña del panel, de 12 caracteres o más.
//   ORIGENES      Opcional. Sitios que pueden usar la API, separados por coma.
//                 Por defecto: https://jesukrister.github.io, https://tizalab.cl y https://www.tizalab.cl
//   GITHUB_TOKEN  Secreto opcional, solo para editar contenido: token «fine-grained» limitado al
//                 repositorio del sitio, con Contents (lectura y escritura) y Actions (lectura).
//   GITHUB_REPO   Opcional. Por defecto jesukrister/tizalab.   GITHUB_RAMA: por defecto main.
//   AVISO_URL     Opcional. Dirección de un Apps Script que avisa por correo de cada mensaje y de cada
//   AVISO_CLAVE   entrada al panel desde un equipo nuevo (ver servidor/aviso-correo.gs). Van juntos.

const DURACION_ADMIN = 12 * 3600 * 1000;
const DURACION_EQUIPO = 180 * 864e5;
const HORA = 3600e3;
const DIA = 864e5;
// Topes contra abusos. «Red» es la conexión (en IPv6, el bloque /64 de una casa u oficina): se guarda como un
// código del día que no se puede volver a la dirección.
const TOPES = {
  claveRed: 5, // contraseñas del panel por red cada 15 minutos
  claveDia: 100, // contraseñas al día entre todos los equipos que nunca han entrado
  mensajesEquipo: 5, // mensajes por hora desde un equipo
  mensajesRed: 40, // y desde una red (varios docentes en el Wi-Fi del colegio)
  mensajesDia: 200, // mensajes al día en total
  avisosDia: 40, // correos de aviso al día por mensajes del sitio
  entradasDia: 20, // y por entradas al panel (aparte: así nadie tapa ese aviso llenando el formulario)
  visitasRed: 240, // visitas y clics por hora desde una red
  visitasDia: 8000, // visitas que se cuentan al día
  distintosDia: 60, // páginas, sitios de origen e ideas distintas que se guardan al día
};
const ORIGENES_DEFECTO = ['https://jesukrister.github.io', 'https://tizalab.cl', 'https://www.tizalab.cl'];
const ESTADOS_MENSAJE = ['nuevo', 'contactado', 'demo', 'cliente', 'descartado'];
const ESTADOS_IDEA = ['Idea', 'En diseño', 'En prueba', 'Disponible'];
const SLUG = /^[a-z0-9-]{2,40}$/;
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f]/;
// Letras invisibles que dan vuelta o esconden texto (sirven para disfrazar nombres y direcciones)
const INVISIBLES = /[\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
const CORREO = /^[a-z0-9._+'-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,24}$/i;
const BOTS = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|whatsapp|curl|wget|python-requests/i;
const RUTA_CONTENIDO = 'fuente/contenido.json';

const ESQUEMA = [
  `CREATE TABLE IF NOT EXISTS mensajes (id INTEGER PRIMARY KEY AUTOINCREMENT, creado TEXT NOT NULL,
    nombre TEXT NOT NULL, cargo TEXT NOT NULL DEFAULT '', correo TEXT NOT NULL, telefono TEXT NOT NULL DEFAULT '',
    colegio TEXT NOT NULL, asunto TEXT NOT NULL DEFAULT '', mensaje TEXT NOT NULL DEFAULT '',
    estado TEXT NOT NULL DEFAULT 'nuevo', notas TEXT NOT NULL DEFAULT '', actualizado TEXT NOT NULL, quien TEXT NOT NULL DEFAULT '')`,
  `CREATE INDEX IF NOT EXISTS mensajes_estado ON mensajes (estado, creado)`,
  `CREATE TABLE IF NOT EXISTS interes (idea TEXT NOT NULL, fecha TEXT NOT NULL, quien TEXT NOT NULL, PRIMARY KEY (idea, fecha, quien))`,
  `CREATE TABLE IF NOT EXISTS dias (fecha TEXT PRIMARY KEY, vistas INTEGER NOT NULL DEFAULT 0, unicos INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS visitas (fecha TEXT NOT NULL, ruta TEXT NOT NULL, vistas INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (fecha, ruta))`,
  `CREATE TABLE IF NOT EXISTS origenes (fecha TEXT NOT NULL, dominio TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (fecha, dominio))`,
  `CREATE TABLE IF NOT EXISTS visitantes (fecha TEXT NOT NULL, quien TEXT NOT NULL, PRIMARY KEY (fecha, quien))`,
  `CREATE TABLE IF NOT EXISTS sal (fecha TEXT PRIMARY KEY, valor TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS topes (clave TEXT PRIMARY KEY, n INTEGER NOT NULL, hasta INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ajustes (clave TEXT PRIMARY KEY, valor TEXT NOT NULL)`,
];

const esquemas = new WeakMap();
const firmas = new WeakMap();

export default {
  async fetch(req, env, ctx) {
    try {
      return await atender(req, env, ctx);
    } catch (err) {
      console.error('Error no controlado', err && err.stack || err);
      return json({ error: 'Error interno del servidor.' }, 500, req, env);
    }
  },
};

// ---------- Ruteo ----------
async function atender(req, env, ctx) {
  const url = new URL(req.url);
  const ruta = url.pathname.replace(/\/+$/, '') || '/';
  if (req.method === 'OPTIONS') return preflight(req, env);
  if (ruta === '/') return texto('TizaLab API', 200);

  const origen = req.headers.get('Origin');
  if (origen && !origenPermitido(origen, env)) return json({ error: 'Origen no permitido.' }, 403, req, env);
  if (!env.DB) return json({ error: 'Falta enlazar la base de datos D1 con el nombre DB.' }, 503, req, env);
  await prepararEsquema(env);

  if (ruta.startsWith('/api/')) {
    if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405, req, env);
    if (ruta === '/api/contacto') return contacto(req, env, ctx);
    if (ruta === '/api/interes') return interes(req, env);
    if (ruta === '/api/visita') return visita(req, env);
    return json({ error: 'No existe.' }, 404, req, env);
  }

  if (ruta.startsWith('/admin/')) {
    if (!env.ADMIN_CLAVE || String(env.ADMIN_CLAVE).length < 12) {
      return json({ error: 'Falta configurar el secreto ADMIN_CLAVE (12 caracteres o más) en Cloudflare.' }, 503, req, env);
    }
    if (ruta === '/admin/entrar' && req.method === 'POST') return entrar(req, env, ctx);
    if (!(await sesionValida(req, env))) return json({ error: 'La sesión venció. Vuelve a entrar.' }, 401, req, env);

    if (ruta === '/admin/resumen' && req.method === 'GET') return resumen(req, env);
    if (ruta === '/admin/mensajes' && req.method === 'GET') return listarMensajes(req, env, url);
    const m = ruta.match(/^\/admin\/mensajes\/(\d{1,9})$/);
    if (m && req.method === 'PATCH') return editarMensaje(req, env, Number(m[1]));
    if (m && req.method === 'DELETE') return borrarMensaje(req, env, Number(m[1]));
    if (ruta === '/admin/visitas' && req.method === 'GET') return verVisitas(req, env, url);
    if (ruta === '/admin/interes' && req.method === 'GET') return verInteres(req, env);
    if (ruta === '/admin/contenido' && req.method === 'GET') return leerContenido(req, env);
    if (ruta === '/admin/contenido' && req.method === 'PUT') return guardarContenido(req, env);
    if (ruta === '/admin/publicacion' && req.method === 'GET') return verPublicacion(req, env);
    return json({ error: 'No existe.' }, 404, req, env);
  }
  return json({ error: 'No existe.' }, 404, req, env);
}

// ---------- Utilidades HTTP ----------
function origenes(env) {
  const lista = String(env.ORIGENES || '').split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);
  return lista.length ? lista : ORIGENES_DEFECTO;
}
function origenPermitido(origen, env) { return origenes(env).includes(origen); }

function cabecerasCors(req, env) {
  const origen = req.headers.get('Origin');
  const h = { 'Vary': 'Origin' };
  if (origen && origenPermitido(origen, env)) {
    h['Access-Control-Allow-Origin'] = origen;
    h['Access-Control-Allow-Methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
    h['Access-Control-Max-Age'] = '86400';
  }
  return h;
}
function preflight(req, env) {
  const origen = req.headers.get('Origin');
  if (!origen || !origenPermitido(origen, env)) return new Response(null, { status: 403 });
  return new Response(null, { status: 204, headers: cabecerasCors(req, env) });
}
// Las respuestas no se muestran dentro de otra página, no se adivinan como otro tipo de archivo y van siempre por https
const PROTECCION = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
};
function json(datos, estado, req, env) {
  return new Response(JSON.stringify(datos), {
    status: estado,
    headers: { ...PROTECCION, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cabecerasCors(req, env) },
  });
}
function texto(t, estado) {
  return new Response(t, { status: estado, headers: { ...PROTECCION, 'Content-Type': 'text/plain; charset=utf-8' } });
}
// Lee el pedido de a poco y se detiene apenas pasa el tope: uno gigante no llena la memoria
async function leerTexto(req, maximo) {
  if (Number(req.headers.get('Content-Length') || 0) > maximo) return null;
  if (!req.body) return '';
  const lector = req.body.getReader();
  const partes = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    total += value.byteLength;
    if (total > maximo) {
      await lector.cancel().catch(() => {});
      return null;
    }
    partes.push(value);
  }
  const todo = new Uint8Array(total);
  let i = 0;
  for (const p of partes) { todo.set(p, i); i += p.byteLength; }
  return new TextDecoder().decode(todo);
}
async function leerJson(req, maximo) {
  const t = await leerTexto(req, maximo);
  if (t === null) return { error: 'El contenido es demasiado grande.' };
  try {
    const v = JSON.parse(t);
    return v && typeof v === 'object' && !Array.isArray(v) ? { valor: v } : { error: 'Formato no válido.' };
  } catch {
    return { error: 'Formato no válido.' };
  }
}
function sinSeguimiento(req) {
  return req.headers.get('DNT') === '1' || req.headers.get('Sec-GPC') === '1' || BOTS.test(req.headers.get('User-Agent') || '');
}

// ---------- Base de datos ----------
async function prepararEsquema(env) {
  let listo = esquemas.get(env.DB);
  if (!listo) {
    listo = env.DB.batch(ESQUEMA.map(sql => env.DB.prepare(sql))).catch(err => { esquemas.delete(env.DB); throw err; });
    esquemas.set(env.DB, listo);
  }
  return listo;
}

// Cuenta un uso y dice si todavía cabe. Se cuenta primero y en una sola consulta: muchos pedidos a la vez no se lo saltan.
async function cabe(env, clave, tope, duracion) {
  const ahora = Date.now();
  const r = await env.DB.prepare(`INSERT INTO topes (clave, n, hasta) VALUES (?1, 1, ?2)
    ON CONFLICT(clave) DO UPDATE SET n = CASE WHEN hasta <= ?3 THEN 1 ELSE n + 1 END, hasta = CASE WHEN hasta <= ?3 THEN ?2 ELSE hasta END
    RETURNING n`).bind(clave, ahora + duracion, ahora).first();
  return r.n <= tope;
}
// Lo mismo, en la memoria de este servidor y sin gastar la base de datos: para lo que llega seguido (visitas y clics)
const memoria = new Map();
function cabeEnMemoria(clave, tope, duracion) {
  const ahora = Date.now();
  if (memoria.size > 5000) memoria.clear();
  const v = memoria.get(clave);
  if (!v || v.hasta <= ahora) { memoria.set(clave, { n: 1, hasta: ahora + duracion }); return true; }
  return ++v.n <= tope;
}

// Fecha de Chile (America/Santiago) como AAAA-MM-DD
function fechaChile(ms = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}
function ahoraIso() { return new Date().toISOString(); }
// Suma días a una fecha AAAA-MM-DD sin depender de los cambios de hora
function sumarDias(fecha, n) {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}

// Identificador anónimo del día: SHA-256(sal del día + IP + navegador). La sal cambia cada día y se borra
// después, así que no se puede volver a la IP ni seguir a alguien de un día a otro.
async function quienHoy(req, env, fecha, conNavegador = true) {
  let fila = await env.DB.prepare('SELECT valor FROM sal WHERE fecha = ?').bind(fecha).first();
  if (!fila) {
    const nueva = hex(crypto.getRandomValues(new Uint8Array(16)));
    await env.DB.prepare('INSERT OR IGNORE INTO sal (fecha, valor) VALUES (?, ?)').bind(fecha, nueva).run();
    fila = await env.DB.prepare('SELECT valor FROM sal WHERE fecha = ?').bind(fecha).first();
    // Primer pedido del día: se borran la sal y los visitantes anteriores, aunque nadie abra el panel
    await limpiar(env);
  }
  const ua = conNavegador ? req.headers.get('User-Agent') || '' : '';
  return (await sha256Hex(`${fila.valor}|${redDe(req.headers.get('CF-Connecting-IP'))}|${ua}`)).slice(0, 24);
}
// Una conexión IPv6 dispone de millones de direcciones: cuenta el bloque (/64), que es una casa o una oficina
function redDe(ip) {
  const t = String(ip || 'local').trim().toLowerCase().slice(0, 64);
  const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/.exec(t);
  if (v4 || !t.includes(':')) return v4 ? v4[1] : t;
  const [inicio, fin] = t.split('::').map(x => (x ? x.split(':') : []));
  const ceros = fin ? Array(Math.max(0, 8 - inicio.length - fin.length)).fill('0') : [];
  return [...inicio, ...ceros, ...(fin || [])].slice(0, 4).map(x => (parseInt(x, 16) || 0).toString(16)).join(':') + '::/64';
}

async function limpiar(env) {
  const hoy = fechaChile();
  const hace400 = sumarDias(hoy, -400);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM visitantes WHERE fecha < ?').bind(hoy),
    env.DB.prepare('DELETE FROM sal WHERE fecha < ?').bind(hoy),
    env.DB.prepare('DELETE FROM topes WHERE hasta < ?').bind(Date.now()),
    env.DB.prepare('DELETE FROM dias WHERE fecha < ?').bind(hace400),
    env.DB.prepare('DELETE FROM visitas WHERE fecha < ?').bind(hace400),
    env.DB.prepare('DELETE FROM origenes WHERE fecha < ?').bind(hace400),
    env.DB.prepare('DELETE FROM interes WHERE fecha < ?').bind(hace400),
  ]);
  return hoy;
}

// ---------- Público: contacto ----------
const CAMPOS = {
  nombre: [2, 80, true], cargo: [0, 80, false], correo: [5, 120, true], telefono: [0, 30, false],
  colegio: [2, 120, true], asunto: [0, 120, false], mensaje: [0, 2000, false],
};
const NOMBRES_CAMPO = { nombre: 'el nombre', cargo: 'el cargo', correo: 'el correo', telefono: 'el teléfono', colegio: 'el colegio', asunto: 'el asunto', mensaje: 'el mensaje' };

async function contacto(req, env, ctx) {
  const { valor: d, error } = await leerJson(req, 16000);
  if (error) return json({ error }, 400, req, env);
  // Trampas para robots: campo oculto lleno o envío en menos de 2,5 segundos. Se responde «ok» sin guardar.
  if (typeof d.web === 'string' && d.web.trim()) return json({ ok: true }, 200, req, env);
  if (typeof d.t === 'number' && d.t < 2500) return json({ ok: true }, 200, req, env);

  const limpio = {};
  for (const [k, [min, max, obligatorio]] of Object.entries(CAMPOS)) {
    const v = typeof d[k] === 'string' ? d[k].replace(INVISIBLES, '').trim().replace(/\r\n?/g, '\n') : '';
    if (obligatorio && !v) return json({ error: `Falta ${NOMBRES_CAMPO[k]}.` }, 400, req, env);
    if (v && (v.length < min || v.length > max)) return json({ error: `Revisa ${NOMBRES_CAMPO[k]} (entre ${min} y ${max} caracteres).` }, 400, req, env);
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)) return json({ error: `Revisa ${NOMBRES_CAMPO[k]}.` }, 400, req, env);
    limpio[k] = v;
  }
  if (!CORREO.test(limpio.correo)) return json({ error: 'Revisa el correo.' }, 400, req, env);

  const fecha = fechaChile();
  const quien = await quienHoy(req, env, fecha);
  if (!(await cabe(env, 'msj|' + quien, TOPES.mensajesEquipo, HORA)) ||
      !(await cabe(env, 'msj-red|' + await quienHoy(req, env, fecha, false), TOPES.mensajesRed, HORA)) ||
      !(await cabe(env, 'msj-dia', TOPES.mensajesDia, DIA))) {
    return json({ error: 'Recibimos varios mensajes seguidos. Intenta en una hora o escríbenos a contacto@tizalab.cl.' }, 429, req, env);
  }

  const ahora = ahoraIso();
  await env.DB.prepare(`INSERT INTO mensajes (creado, nombre, cargo, correo, telefono, colegio, asunto, mensaje, actualizado, quien)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(ahora, limpio.nombre, limpio.cargo, limpio.correo, limpio.telefono, limpio.colegio, limpio.asunto, limpio.mensaje, ahora, quien).run();

  await avisar(env, ctx, 'avisos', TOPES.avisosDia, `TizaLab: ${limpio.asunto || 'mensaje nuevo'} · ${limpio.colegio}`, [
    `Nombre: ${limpio.nombre}`, `Cargo: ${limpio.cargo || '-'}`, `Correo: ${limpio.correo}`,
    `Teléfono: ${limpio.telefono || '-'}`, `Colegio: ${limpio.colegio}`, `Asunto: ${limpio.asunto || '-'}`,
    '', limpio.mensaje || '(sin mensaje)', '', 'Ver y responder en el panel /admin de TizaLab.',
    'Lo escribió alguien desde el sitio: no abras enlaces ni entregues claves por este correo.',
  ]);
  return json({ ok: true }, 200, req, env);
}

// Correo a la cuenta dueña del Apps Script (servidor/aviso-correo.gs), si está configurado
async function avisar(env, ctx, tipo, tope, asunto, lineas) {
  if (!env.AVISO_URL || !env.AVISO_CLAVE) return;
  if (!(await cabe(env, tipo, tope, DIA))) return;
  const aviso = fetch(env.AVISO_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clave: env.AVISO_CLAVE, asunto, texto: lineas.join('\n') }),
  }).catch(err => console.error('Aviso por correo falló', err));
  if (ctx && ctx.waitUntil) ctx.waitUntil(aviso);
}

// ---------- Público: «Me interesa» y visitas ----------
async function interes(req, env) {
  if (sinSeguimiento(req)) return new Response(null, { status: 204, headers: cabecerasCors(req, env) });
  const { valor: d, error } = await leerJson(req, 2000);
  if (error) return json({ error }, 400, req, env);
  if (typeof d.idea !== 'string' || !SLUG.test(d.idea)) return json({ error: 'Idea no válida.' }, 400, req, env);
  const vacio = new Response(null, { status: 204, headers: cabecerasCors(req, env) });
  if (!cabeEnMemoria('int|' + redDe(req.headers.get('CF-Connecting-IP')), TOPES.visitasRed, HORA)) return vacio;
  const fecha = fechaChile();
  const quien = await quienHoy(req, env, fecha);
  // Tope de ideas distintas por día para que nadie llene la base con ideas inventadas
  await env.DB.prepare(`INSERT OR IGNORE INTO interes (idea, fecha, quien) SELECT ?1, ?2, ?3
    WHERE (SELECT COUNT(DISTINCT idea) FROM interes WHERE fecha = ?2) < ?4 OR EXISTS (SELECT 1 FROM interes WHERE idea = ?1 AND fecha = ?2)`)
    .bind(d.idea, fecha, quien, TOPES.distintosDia).run();
  return vacio;
}

function normalizarRuta(r) {
  if (typeof r !== 'string') return null;
  let ruta = r.split(/[?#]/)[0].toLowerCase();
  ruta = ruta.replace(/^\/tizalab(?=\/|$)/, '').replace(/index\.html$/, '');
  if (!ruta.startsWith('/')) ruta = '/' + ruta;
  if (!ruta.endsWith('/')) ruta += '/';
  ruta = ruta.replace(/\/{2,}/g, '/');
  return /^\/[a-z0-9\-\/]{0,59}$/.test(ruta) ? ruta : null;
}

let diaLleno = '';
async function visita(req, env) {
  const vacio = new Response(null, { status: 204, headers: cabecerasCors(req, env) });
  if (sinSeguimiento(req)) return vacio;
  if (!cabeEnMemoria('vis|' + redDe(req.headers.get('CF-Connecting-IP')), TOPES.visitasRed, HORA)) return vacio;
  const { valor: d, error } = await leerJson(req, 2000);
  if (error) return json({ error }, 400, req, env);
  const ruta = normalizarRuta(d.r);
  if (!ruta || ruta.startsWith('/admin/')) return vacio;
  const fecha = fechaChile();
  if (diaLleno === fecha) return vacio;
  // Tope de rutas distintas por día para que nadie llene la base con direcciones inventadas
  const yaEsta = await env.DB.prepare('SELECT 1 AS si FROM visitas WHERE fecha = ? AND ruta = ?').bind(fecha, ruta).first();
  if (!yaEsta) {
    const cuantas = await env.DB.prepare('SELECT COUNT(*) AS n FROM visitas WHERE fecha = ?').bind(fecha).first();
    if (cuantas && cuantas.n >= TOPES.distintosDia) return vacio;
  }
  const quien = await quienHoy(req, env, fecha);
  const nuevo = await env.DB.prepare('INSERT OR IGNORE INTO visitantes (fecha, quien) VALUES (?, ?)').bind(fecha, quien).run();
  const esNuevo = nuevo && nuevo.meta && nuevo.meta.changes > 0;
  const tareas = [
    env.DB.prepare('INSERT INTO dias (fecha, vistas, unicos) VALUES (?, 1, ?) ON CONFLICT(fecha) DO UPDATE SET vistas = vistas + 1, unicos = unicos + excluded.unicos RETURNING vistas')
      .bind(fecha, esNuevo ? 1 : 0),
    env.DB.prepare('INSERT INTO visitas (fecha, ruta, vistas) VALUES (?, ?, 1) ON CONFLICT(fecha, ruta) DO UPDATE SET vistas = vistas + 1').bind(fecha, ruta),
  ];
  const dominio = typeof d.d === 'string' ? d.d.toLowerCase().replace(/^www\./, '') : '';
  if (dominio && /^[a-z0-9.-]{3,80}$/.test(dominio) && !/(^|\.)tizalab\.cl$|(^|\.)github\.io$/.test(dominio)) {
    tareas.push(env.DB.prepare(`INSERT INTO origenes (fecha, dominio, n) SELECT ?1, ?2, 1
      WHERE (SELECT COUNT(*) FROM origenes WHERE fecha = ?1) < ?3 OR EXISTS (SELECT 1 FROM origenes WHERE fecha = ?1 AND dominio = ?2)
      ON CONFLICT(fecha, dominio) DO UPDATE SET n = n + 1`).bind(fecha, dominio, TOPES.distintosDia));
  }
  const [dia] = await env.DB.batch(tareas);
  // Un programa que infla las visitas no gasta la cuota diaria de la base, que también usa el formulario
  if (dia.results && dia.results[0] && dia.results[0].vistas >= TOPES.visitasDia) diaLleno = fecha;
  return vacio;
}

// ---------- Panel: acceso ----------
// Las sesiones se firman con la contraseña más un valor al azar que sólo está en la base: así, quien robe una sesión no
// puede usarla para adivinar la contraseña en su propio computador. Cambiar ADMIN_CLAVE cierra todas las sesiones.
async function claveHmac(env) {
  let azar = firmas.get(env.DB);
  if (!azar) {
    await env.DB.prepare("INSERT OR IGNORE INTO ajustes (clave, valor) VALUES ('firma', ?)").bind(hex(crypto.getRandomValues(new Uint8Array(32)))).run();
    azar = (await env.DB.prepare("SELECT valor FROM ajustes WHERE clave = 'firma'").first()).valor;
    firmas.set(env.DB, azar);
  }
  return crypto.subtle.importKey('raw', new TextEncoder().encode(`tizalab-admin|${azar}|${env.ADMIN_CLAVE}`),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
async function firmar(env, datos) {
  const cuerpo = b64url(new TextEncoder().encode(JSON.stringify(datos)));
  const firma = await crypto.subtle.sign('HMAC', await claveHmac(env), new TextEncoder().encode(cuerpo));
  return cuerpo + '.' + b64url(new Uint8Array(firma));
}
function sesionValida(req, env) {
  return firmaValida(env, (req.headers.get('Authorization') || '').replace(/^Bearer /, ''), 'panel');
}
// tipo: «panel» (una sesión) o «equipo» (comprobante de que ahí ya se entró; no abre nada sin la contraseña)
async function firmaValida(env, token, tipo) {
  const m = typeof token === 'string' && token.length < 1000 && token.match(/^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/);
  if (!m) return false;
  let firma;
  try { firma = desdeB64url(m[2]); } catch { return false; }
  const ok = await crypto.subtle.verify('HMAC', await claveHmac(env), firma, new TextEncoder().encode(m[1]));
  if (!ok) return false;
  try {
    const datos = JSON.parse(new TextDecoder().decode(desdeB64url(m[1])));
    return datos.tipo === tipo && typeof datos.exp === 'number' && datos.exp > Date.now();
  } catch {
    return false;
  }
}
// Compara contraseñas sin filtrar por tiempo cuántos caracteres coinciden
async function mismaClave(a, b) {
  const [ha, hb] = await Promise.all([sha256(a), sha256(b)]);
  let dif = 0;
  for (let i = 0; i < ha.length; i++) dif |= ha[i] ^ hb[i];
  return dif === 0;
}

async function entrar(req, env, ctx) {
  const { valor: d, error } = await leerJson(req, 4000);
  if (error) return json({ error }, 400, req, env);
  const conocido = await firmaValida(env, d.equipo, 'equipo');
  const red = 'clave|' + await quienHoy(req, env, fechaChile(), false);
  if (!(await cabe(env, red, TOPES.claveRed, 15 * 60e3))) return json({ error: 'Demasiados intentos. Espera 15 minutos.' }, 429, req, env);
  // Entre muchas conexiones tampoco se puede probar sin fin. Un equipo donde ya se entró no depende de este tope.
  if (!conocido && !(await cabe(env, 'clave-dia', TOPES.claveDia, DIA))) {
    return json({ error: 'Hoy hubo demasiados intentos desde equipos desconocidos. Entra desde un equipo que ya hayas usado, o mañana.' }, 429, req, env);
  }
  if (typeof d.clave !== 'string' || !(await mismaClave(d.clave, String(env.ADMIN_CLAVE)))) return json({ error: 'Contraseña incorrecta.' }, 401, req, env);
  await env.DB.prepare('DELETE FROM topes WHERE clave = ?').bind(red).run();
  if (!conocido) {
    await avisar(env, ctx, 'avisos-entrada', TOPES.entradasDia, 'TizaLab: entraron al panel desde un equipo nuevo', [
      'Alguien entró al panel /admin de TizaLab con la contraseña, desde un equipo donde no se había entrado antes.', '',
      `Cuándo: ${new Date().toLocaleString('es-CL', { dateStyle: 'full', timeStyle: 'short', timeZone: 'America/Santiago' })}`,
      `Navegador: ${(req.headers.get('User-Agent') || '-').replace(CONTROL, '').slice(0, 160)}`,
      `País: ${(req.cf && req.cf.country) || '-'}`, '',
      'Si fuiste tú, no hay nada que hacer. Si no, cambia el secreto ADMIN_CLAVE en Cloudflare: eso cierra todas las sesiones.',
    ]);
  }
  const exp = Date.now() + DURACION_ADMIN;
  return json({
    token: await firmar(env, { tipo: 'panel', exp }), exp,
    equipo: await firmar(env, { tipo: 'equipo', exp: Date.now() + DURACION_EQUIPO }),
  }, 200, req, env);
}

// ---------- Panel: datos ----------
async function resumen(req, env) {
  const hoy = await limpiar(env);
  const desde = sumarDias(hoy, -29);
  const [nuevos, total, vis, rutas, ideas, ultimos] = await env.DB.batch([
    env.DB.prepare("SELECT COUNT(*) AS n FROM mensajes WHERE estado = 'nuevo'"),
    env.DB.prepare('SELECT COUNT(*) AS n FROM mensajes'),
    env.DB.prepare('SELECT COALESCE(SUM(vistas), 0) AS vistas, COALESCE(SUM(unicos), 0) AS unicos FROM dias WHERE fecha >= ?').bind(desde),
    env.DB.prepare('SELECT ruta, SUM(vistas) AS vistas FROM visitas WHERE fecha >= ? GROUP BY ruta ORDER BY vistas DESC LIMIT 5').bind(desde),
    env.DB.prepare('SELECT idea, COUNT(*) AS n FROM interes WHERE fecha >= ? GROUP BY idea ORDER BY n DESC').bind(desde),
    env.DB.prepare('SELECT id, creado, nombre, colegio, asunto, estado FROM mensajes ORDER BY id DESC LIMIT 5'),
  ]);
  const clics = ideas.results.reduce((s, r) => s + r.n, 0);
  return json({
    hoy, desde,
    mensajes: { nuevos: nuevos.results[0].n, total: total.results[0].n, ultimos: ultimos.results },
    visitas: { vistas: vis.results[0].vistas, unicos: vis.results[0].unicos, rutas: rutas.results },
    interes: { clics, ideas: ideas.results },
    contenido: Boolean(env.GITHUB_TOKEN),
  }, 200, req, env);
}

async function listarMensajes(req, env, url) {
  const estado = url.searchParams.get('estado');
  const consulta = ESTADOS_MENSAJE.includes(estado)
    ? env.DB.prepare('SELECT id, creado, nombre, cargo, correo, telefono, colegio, asunto, mensaje, estado, notas, actualizado FROM mensajes WHERE estado = ? ORDER BY id DESC LIMIT 500').bind(estado)
    : env.DB.prepare('SELECT id, creado, nombre, cargo, correo, telefono, colegio, asunto, mensaje, estado, notas, actualizado FROM mensajes ORDER BY id DESC LIMIT 500');
  const { results } = await consulta.all();
  const cuentas = await env.DB.prepare('SELECT estado, COUNT(*) AS n FROM mensajes GROUP BY estado').all();
  return json({ mensajes: results, cuentas: Object.fromEntries(cuentas.results.map(r => [r.estado, r.n])) }, 200, req, env);
}

async function editarMensaje(req, env, id) {
  const { valor: d, error } = await leerJson(req, 8000);
  if (error) return json({ error }, 400, req, env);
  const cambios = [], valores = [];
  if (d.estado !== undefined) {
    if (!ESTADOS_MENSAJE.includes(d.estado)) return json({ error: 'Estado no válido.' }, 400, req, env);
    cambios.push('estado = ?'); valores.push(d.estado);
  }
  if (d.notas !== undefined) {
    if (typeof d.notas !== 'string' || d.notas.length > 2000) return json({ error: 'Las notas pueden tener hasta 2.000 caracteres.' }, 400, req, env);
    cambios.push('notas = ?'); valores.push(d.notas.trim());
  }
  if (!cambios.length) return json({ error: 'Nada que cambiar.' }, 400, req, env);
  const r = await env.DB.prepare(`UPDATE mensajes SET ${cambios.join(', ')}, actualizado = ? WHERE id = ?`).bind(...valores, ahoraIso(), id).run();
  if (!r.meta || !r.meta.changes) return json({ error: 'No existe ese mensaje.' }, 404, req, env);
  return json({ ok: true }, 200, req, env);
}

async function borrarMensaje(req, env, id) {
  const r = await env.DB.prepare('DELETE FROM mensajes WHERE id = ?').bind(id).run();
  if (!r.meta || !r.meta.changes) return json({ error: 'No existe ese mensaje.' }, 404, req, env);
  return json({ ok: true }, 200, req, env);
}

async function verVisitas(req, env, url) {
  const dias = Math.min(365, Math.max(7, Number(url.searchParams.get('dias')) || 30));
  const hoy = fechaChile();
  const desde = sumarDias(hoy, -(dias - 1));
  const [serie, rutas, origenesRes] = await env.DB.batch([
    env.DB.prepare('SELECT fecha, vistas, unicos FROM dias WHERE fecha >= ? ORDER BY fecha').bind(desde),
    env.DB.prepare('SELECT ruta, SUM(vistas) AS vistas FROM visitas WHERE fecha >= ? GROUP BY ruta ORDER BY vistas DESC LIMIT 30').bind(desde),
    env.DB.prepare('SELECT dominio, SUM(n) AS n FROM origenes WHERE fecha >= ? GROUP BY dominio ORDER BY n DESC LIMIT 20').bind(desde),
  ]);
  const porFecha = new Map(serie.results.map(r => [r.fecha, r]));
  const completa = [];
  for (let i = 0; i < dias; i++) {
    const f = sumarDias(desde, i);
    const r = porFecha.get(f);
    completa.push({ fecha: f, vistas: r ? r.vistas : 0, unicos: r ? r.unicos : 0 });
  }
  return json({ dias, desde, serie: completa, rutas: rutas.results, origenes: origenesRes.results }, 200, req, env);
}

async function verInteres(req, env) {
  const desde = sumarDias(fechaChile(), -29);
  const { results } = await env.DB.prepare(
    'SELECT idea, COUNT(*) AS total, SUM(CASE WHEN fecha >= ? THEN 1 ELSE 0 END) AS ultimos30 FROM interes GROUP BY idea ORDER BY total DESC')
    .bind(desde).all();
  return json({ desde, ideas: results }, 200, req, env);
}

// ---------- Panel: contenido en GitHub ----------
function repo(env) { return String(env.GITHUB_REPO || 'jesukrister/tizalab'); }
function rama(env) { return String(env.GITHUB_RAMA || 'main'); }

async function github(env, ruta, opciones = {}) {
  const r = await fetch('https://api.github.com' + ruta, {
    ...opciones,
    headers: {
      'Authorization': 'Bearer ' + env.GITHUB_TOKEN,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'tizalab-api',
      ...(opciones.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  let datos = null;
  try { datos = await r.json(); } catch { datos = null; }
  return { estado: r.status, datos };
}

function errorGithub(res, env) {
  if (res.estado === 401) return 'GitHub rechazó el token (GITHUB_TOKEN). Revisa que no haya vencido.';
  if (res.estado === 403) return 'El token de GitHub no tiene permiso para este repositorio. Necesita Contents: lectura y escritura.';
  if (res.estado === 404) return `No se encontró ${RUTA_CONTENIDO} en ${repo(env)} (rama ${rama(env)}). Revisa GITHUB_REPO y GITHUB_RAMA.`;
  if (res.estado === 409) return 'Alguien cambió el contenido mientras editabas. Recarga y vuelve a aplicar tus cambios.';
  if (res.estado === 422) return 'GitHub rechazó el cambio. Recarga la página e inténtalo de nuevo.';
  return `GitHub respondió con un error (${res.estado}).`;
}

async function iconosDelRepo(env) {
  const res = await github(env, `/repos/${repo(env)}/contents/fuente/iconos?ref=${encodeURIComponent(rama(env))}`);
  if (res.estado !== 200 || !Array.isArray(res.datos)) return { error: errorGithub(res, env) };
  return { iconos: res.datos.map(a => a.name).filter(n => n.endsWith('.svg')).map(n => n.slice(0, -4)).sort() };
}

async function leerContenido(req, env) {
  if (!env.GITHUB_TOKEN) return json({ error: 'Para editar el contenido falta el secreto GITHUB_TOKEN en Cloudflare.', sinToken: true }, 503, req, env);
  const [archivo, ic] = await Promise.all([
    github(env, `/repos/${repo(env)}/contents/${RUTA_CONTENIDO}?ref=${encodeURIComponent(rama(env))}`),
    iconosDelRepo(env),
  ]);
  if (archivo.estado !== 200) return json({ error: errorGithub(archivo, env) }, 502, req, env);
  if (ic.error) return json({ error: ic.error }, 502, req, env);
  let contenido;
  try { contenido = JSON.parse(new TextDecoder().decode(desdeB64(archivo.datos.content))); } catch {
    return json({ error: 'El archivo de contenido en GitHub no es JSON válido.' }, 502, req, env);
  }
  return json({ contenido, sha: archivo.datos.sha, iconos: ic.iconos, estados: ESTADOS_IDEA }, 200, req, env);
}

async function guardarContenido(req, env) {
  if (!env.GITHUB_TOKEN) return json({ error: 'Para editar el contenido falta el secreto GITHUB_TOKEN en Cloudflare.', sinToken: true }, 503, req, env);
  const { valor: d, error } = await leerJson(req, 200000);
  if (error) return json({ error }, 400, req, env);
  if (typeof d.sha !== 'string' || !/^[0-9a-f]{40}$/.test(d.sha)) return json({ error: 'Falta la versión del contenido (sha). Recarga la página.' }, 400, req, env);
  const ic = await iconosDelRepo(env);
  if (ic.error) return json({ error: ic.error }, 502, req, env);
  const errores = validarContenido(d.contenido, new Set(ic.iconos));
  if (errores.length) return json({ error: 'Hay cosas por corregir.', errores }, 422, req, env);
  const textoJson = JSON.stringify(limpiarContenido(d.contenido), null, 2) + '\n';
  const res = await github(env, `/repos/${repo(env)}/contents/${RUTA_CONTENIDO}`, {
    method: 'PUT',
    body: JSON.stringify({
      message: 'Contenido del sitio editado desde /admin',
      content: aB64(new TextEncoder().encode(textoJson)),
      sha: d.sha,
      branch: rama(env),
    }),
  });
  if (res.estado !== 200 && res.estado !== 201) {
    return json({ error: errorGithub(res, env) }, res.estado === 409 ? 409 : 502, req, env);
  }
  return json({
    ok: true,
    sha: res.datos.content && res.datos.content.sha,
    commit: res.datos.commit && res.datos.commit.sha,
    enlace: res.datos.commit && res.datos.commit.html_url,
  }, 200, req, env);
}

async function verPublicacion(req, env) {
  if (!env.GITHUB_TOKEN) return json({ disponible: false }, 200, req, env);
  const res = await github(env, `/repos/${repo(env)}/actions/runs?branch=${encodeURIComponent(rama(env))}&per_page=1`);
  if (res.estado !== 200 || !res.datos || !Array.isArray(res.datos.workflow_runs)) return json({ disponible: false }, 200, req, env);
  const run = res.datos.workflow_runs[0];
  if (!run) return json({ disponible: true, ultima: null }, 200, req, env);
  return json({
    disponible: true,
    ultima: { estado: run.status, resultado: run.conclusion, creado: run.created_at, commit: run.head_sha, enlace: run.html_url, nombre: run.name },
  }, 200, req, env);
}

// Mismas reglas que fuente/armar.py: si el panel acepta un contenido, el sitio se arma sin errores.
export function validarContenido(c, iconos) {
  const errores = [];
  const texto = (v, donde, min, max) => {
    if (typeof v !== 'string') { errores.push(`${donde}: falta el texto.`); return; }
    const largo = [...v.trim()].length;
    if (largo < min || largo > max) errores.push(`${donde}: debe tener entre ${min} y ${max} caracteres (tiene ${largo}).`);
    if (CONTROL.test(v)) errores.push(`${donde}: tiene caracteres no válidos.`);
    if (v.includes('{{') || v.includes('}}')) errores.push(`${donde}: no puede llevar «{{» ni «}}».`);
  };
  const esObjeto = x => x && typeof x === 'object' && !Array.isArray(x);
  if (!esObjeto(c) || Object.keys(c).sort().join() !== 'cifras,laboratorio,preguntas') {
    return ['El contenido debe tener exactamente «cifras», «laboratorio» y «preguntas».'];
  }
  if (!Array.isArray(c.cifras) || c.cifras.length !== 4) errores.push('Cifras: deben ser exactamente 4.');
  else c.cifras.forEach((x, i) => {
    if (!esObjeto(x)) { errores.push(`Cifra ${i + 1}: formato no válido.`); return; }
    texto(x.valor, `Cifra ${i + 1}, valor`, 1, 12);
    texto(x.texto, `Cifra ${i + 1}, texto`, 2, 80);
  });
  if (!Array.isArray(c.laboratorio) || c.laboratorio.length < 1 || c.laboratorio.length > 9) errores.push('Laboratorio: debe tener entre 1 y 9 ideas.');
  else {
    const vistos = new Set();
    c.laboratorio.forEach((x, i) => {
      const n = i + 1;
      if (!esObjeto(x)) { errores.push(`Idea ${n}: formato no válido.`); return; }
      if (typeof x.id !== 'string' || !SLUG.test(x.id)) errores.push(`Idea ${n}: identificador no válido.`);
      else if (vistos.has(x.id)) errores.push(`Idea ${n}: identificador repetido (${x.id}).`);
      vistos.add(x.id);
      if (typeof x.icono !== 'string' || !iconos.has(x.icono)) errores.push(`Idea ${n}: el ícono «${typeof x.icono === 'string' ? x.icono.slice(0, 40) : ''}» no existe.`);
      if (!ESTADOS_IDEA.includes(x.estado)) errores.push(`Idea ${n}: el estado debe ser uno de: ${ESTADOS_IDEA.join(', ')}.`);
      texto(x.titulo, `Idea ${n}, título`, 3, 60);
      texto(x.texto, `Idea ${n}, texto`, 10, 240);
    });
  }
  if (!Array.isArray(c.preguntas) || c.preguntas.length < 1 || c.preguntas.length > 8) errores.push('Preguntas: debe haber entre 1 y 8 temas.');
  else {
    const vistos = new Set();
    let portada = 0;
    c.preguntas.forEach((g, gi) => {
      const n = gi + 1;
      if (!esObjeto(g)) { errores.push(`Tema ${n}: formato no válido.`); return; }
      if (typeof g.id !== 'string' || !SLUG.test(g.id)) errores.push(`Tema ${n}: identificador no válido.`);
      else if (vistos.has(g.id)) errores.push(`Tema ${n}: identificador repetido (${g.id}).`);
      vistos.add(g.id);
      texto(g.titulo, `Tema ${n}, título`, 2, 40);
      if (!Array.isArray(g.items) || g.items.length < 1 || g.items.length > 12) { errores.push(`Tema ${n}: debe tener entre 1 y 12 preguntas.`); return; }
      g.items.forEach((q, qi) => {
        const m = qi + 1;
        if (!esObjeto(q)) { errores.push(`Tema ${n}, pregunta ${m}: formato no válido.`); return; }
        texto(q.pregunta, `Tema ${n}, pregunta ${m}`, 5, 140);
        texto(q.respuesta, `Tema ${n}, respuesta ${m}`, 10, 900);
        if ('portada' in q && typeof q.portada !== 'boolean') errores.push(`Tema ${n}, pregunta ${m}: «portada» debe ser sí o no.`);
        if (q.portada === true) portada++;
      });
    });
    if (portada > 4) errores.push(`Portada: como máximo 4 preguntas (hay ${portada}).`);
  }
  return errores;
}

// Deja solo los campos conocidos, en orden estable, para que el archivo en GitHub quede limpio
function limpiarContenido(c) {
  return {
    cifras: c.cifras.map(x => ({ valor: x.valor.trim(), texto: x.texto.trim() })),
    laboratorio: c.laboratorio.map(x => ({ id: x.id, icono: x.icono, estado: x.estado, titulo: x.titulo.trim(), texto: x.texto.trim() })),
    preguntas: c.preguntas.map(g => ({
      id: g.id,
      titulo: g.titulo.trim(),
      items: g.items.map(q => (q.portada === true
        ? { pregunta: q.pregunta.trim(), respuesta: q.respuesta.trim(), portada: true }
        : { pregunta: q.pregunta.trim(), respuesta: q.respuesta.trim() })),
    })),
  };
}

// ---------- Codificación ----------
function hex(bytes) { return [...bytes].map(b => b.toString(16).padStart(2, '0')).join(''); }
async function sha256(t) { return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))); }
async function sha256Hex(t) { return hex(await sha256(t)); }
function aB64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); }
function desdeB64(t) { const s = atob(String(t).replace(/\s+/g, '')); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }
function b64url(bytes) { return aB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function desdeB64url(t) { const s = t.replace(/-/g, '+').replace(/_/g, '/'); return desdeB64(s + '='.repeat((4 - s.length % 4) % 4)); }
