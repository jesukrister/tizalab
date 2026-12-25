// Pruebas del Worker tizalab-api con una base D1 simulada sobre SQLite (node:sqlite).
// Uso: node --test servidor/pruebas.test.mjs
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import worker, { validarContenido } from './tizalab-api.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORIGEN = 'https://jesukrister.github.io';
const CLAVE = 'una-clave-larga-de-prueba';
const CONTENIDO = JSON.parse(readFileSync(path.join(RAIZ, 'fuente/contenido.json'), 'utf8'));
const ICONOS = execFileSync('ls', [path.join(RAIZ, 'fuente/iconos')]).toString().split('\n').filter(n => n.endsWith('.svg')).map(n => n.slice(0, -4));

// ---------- D1 simulada ----------
class Sentencia {
  constructor(db, sql, args = []) { this.db = db; this.sql = sql; this.args = args; }
  bind(...args) { return new Sentencia(this.db, this.sql, args); }
  esConsulta() { return /^\s*(SELECT|WITH)\b|\bRETURNING\b/i.test(this.sql); }
  ejecutar() {
    const st = this.db.prepare(this.sql);
    if (this.esConsulta()) return { results: st.all(...this.args), success: true, meta: {} };
    const r = st.run(...this.args);
    return { results: [], success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
  async first() { const r = this.db.prepare(this.sql).get(...this.args); return r === undefined ? null : { ...r }; }
  async all() { return this.ejecutar(); }
  async run() { return this.ejecutar(); }
}
class D1Simulada {
  constructor() { this.db = new DatabaseSync(':memory:'); }
  prepare(sql) { return new Sentencia(this.db, sql); }
  async batch(sentencias) {
    this.db.exec('BEGIN');
    try {
      const r = sentencias.map(s => s.ejecutar());
      this.db.exec('COMMIT');
      return r;
    } catch (err) { this.db.exec('ROLLBACK'); throw err; }
  }
}

// ---------- Ayudas ----------
let env, llamadasGithub, respuestasGithub;
const fetchOriginal = globalThis.fetch;
beforeEach(() => {
  env = { DB: new D1Simulada(), ADMIN_CLAVE: CLAVE };
  llamadasGithub = [];
  respuestasGithub = {};
  globalThis.fetch = async (url, opciones = {}) => {
    const u = String(url);
    if (!u.startsWith('https://api.github.com/')) throw new Error('fetch inesperado: ' + u);
    const metodo = opciones.method || 'GET';
    llamadasGithub.push({ url: u, metodo, cuerpo: opciones.body ? JSON.parse(opciones.body) : null, headers: opciones.headers });
    const clave = metodo + ' ' + u.replace('https://api.github.com', '').split('?')[0];
    const r = respuestasGithub[clave];
    if (!r) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify(r.datos), { status: r.estado || 200 });
  };
});
process.on('exit', () => { globalThis.fetch = fetchOriginal; });

function pedir(metodo, ruta, { cuerpo, origen = ORIGEN, token, ip = '10.0.0.1', ua = 'Mozilla/5.0 Prueba', headers = {} } = {}) {
  const h = { 'User-Agent': ua, 'CF-Connecting-IP': ip, ...headers };
  if (origen) h.Origin = origen;
  if (token) h.Authorization = 'Bearer ' + token;
  const init = { method: metodo, headers: h };
  if (cuerpo !== undefined) init.body = typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo);
  return worker.fetch(new Request('https://tizalab-api.ejemplo.workers.dev' + ruta, init), env, { waitUntil() {} });
}
async function entrar() {
  const r = await pedir('POST', '/admin/entrar', { cuerpo: { clave: CLAVE } });
  assert.equal(r.status, 200);
  return (await r.json()).token;
}
const mensajeValido = (extra = {}) => ({
  nombre: 'Ana Pérez', cargo: 'UTP', correo: 'ana@colegio-demo.cl', telefono: '+56 9 1234 5678',
  colegio: 'Colegio Demostración, Iquique', asunto: 'Demo de TizaLab Colegio', mensaje: 'Queremos ver la intranet.', web: '', t: 9000, ...extra,
});
const b64 = t => Buffer.from(t, 'utf8').toString('base64');

// ---------- Básico y CORS ----------
test('responde en la raíz y crea las tablas solas', async () => {
  const r = await pedir('GET', '/');
  assert.equal(r.status, 200);
  assert.equal(await r.text(), 'TizaLab API');
  const r2 = await pedir('POST', '/api/visita', { cuerpo: { r: '/' } });
  assert.equal(r2.status, 204);
  const tablas = env.DB.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(x => x.name);
  for (const t of ['mensajes', 'interes', 'dias', 'visitas', 'origenes', 'visitantes', 'sal', 'topes', 'ajustes']) assert.ok(tablas.includes(t), t);
});

test('CORS: solo los sitios permitidos', async () => {
  const ok = await pedir('OPTIONS', '/api/contacto');
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'), ORIGEN);
  const otro = await pedir('OPTIONS', '/api/contacto', { origen: 'https://malicioso.example' });
  assert.equal(otro.status, 403);
  const post = await pedir('POST', '/api/contacto', { origen: 'https://malicioso.example', cuerpo: mensajeValido() });
  assert.equal(post.status, 403);
  env.ORIGENES = 'http://127.0.0.1:8812';
  const local = await pedir('OPTIONS', '/api/contacto', { origen: 'http://127.0.0.1:8812' });
  assert.equal(local.status, 204);
  assert.equal((await pedir('OPTIONS', '/api/contacto')).status, 403, 'con ORIGENES propio, el de por defecto ya no vale');
});

test('sin base de datos enlazada avisa qué falta', async () => {
  delete env.DB;
  const r = await pedir('POST', '/api/visita', { cuerpo: { r: '/' } });
  assert.equal(r.status, 503);
  assert.match((await r.json()).error, /DB/);
});

// ---------- Contacto ----------
test('contacto: guarda un mensaje válido', async () => {
  const r = await pedir('POST', '/api/contacto', { cuerpo: mensajeValido() });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  const filas = env.DB.db.prepare('SELECT * FROM mensajes').all();
  assert.equal(filas.length, 1);
  assert.equal(filas[0].nombre, 'Ana Pérez');
  assert.equal(filas[0].estado, 'nuevo');
  assert.equal(filas[0].correo, 'ana@colegio-demo.cl');
});

test('contacto: valida campos obligatorios y el correo', async () => {
  for (const [cambio, patron] of [[{ correo: '' }, /correo/], [{ correo: 'sin-arroba' }, /correo/], [{ nombre: '' }, /nombre/],
    [{ colegio: 'x' }, /colegio/], [{ mensaje: 'a'.repeat(2001) }, /mensaje/]]) {
    const r = await pedir('POST', '/api/contacto', { cuerpo: mensajeValido(cambio) });
    assert.equal(r.status, 400, JSON.stringify(cambio));
    assert.match((await r.json()).error, patron);
  }
  const malo = await pedir('POST', '/api/contacto', { cuerpo: 'esto no es json' });
  assert.equal(malo.status, 400);
  assert.equal(env.DB.db.prepare('SELECT COUNT(*) AS n FROM mensajes').get().n, 0);
});

test('contacto: los robots reciben «ok» pero no se guarda nada', async () => {
  assert.equal((await pedir('POST', '/api/contacto', { cuerpo: mensajeValido({ web: 'http://spam.example' }) })).status, 200);
  assert.equal((await pedir('POST', '/api/contacto', { cuerpo: mensajeValido({ t: 300 }) })).status, 200);
  assert.equal(env.DB.db.prepare('SELECT COUNT(*) AS n FROM mensajes').get().n, 0);
});

test('contacto: máximo 5 mensajes por hora desde el mismo equipo', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await pedir('POST', '/api/contacto', { cuerpo: mensajeValido() })).status, 200);
  const sexto = await pedir('POST', '/api/contacto', { cuerpo: mensajeValido() });
  assert.equal(sexto.status, 429);
  assert.equal((await pedir('POST', '/api/contacto', { cuerpo: mensajeValido(), ip: '10.0.0.2' })).status, 200, 'otro equipo sí puede');
});

test('contacto: avisa por correo cuando está configurado', async () => {
  env.AVISO_URL = 'https://script.google.com/macros/s/prueba/exec';
  env.AVISO_CLAVE = 'clave-del-aviso';
  const enviados = [];
  const anterior = globalThis.fetch;
  globalThis.fetch = async (url, op) => { enviados.push({ url: String(url), cuerpo: JSON.parse(op.body) }); return new Response('{"ok":true}'); };
  const esperas = [];
  const r = await worker.fetch(new Request('https://x.workers.dev/api/contacto', {
    method: 'POST', headers: { Origin: ORIGEN, 'CF-Connecting-IP': '1.1.1.1', 'User-Agent': 'Mozilla' }, body: JSON.stringify(mensajeValido()),
  }), env, { waitUntil: p => esperas.push(p) });
  await Promise.all(esperas);
  globalThis.fetch = anterior;
  assert.equal(r.status, 200);
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].cuerpo.clave, 'clave-del-aviso');
  assert.match(enviados[0].cuerpo.asunto, /Colegio Demostración/);
  assert.match(enviados[0].cuerpo.texto, /ana@colegio-demo\.cl/);
});

// ---------- Visitas e interés ----------
test('visitas: cuenta vistas, visitantes distintos, rutas y orígenes', async () => {
  await pedir('POST', '/api/visita', { cuerpo: { r: '/tizalab/', d: 'www.google.com' } });
  await pedir('POST', '/api/visita', { cuerpo: { r: '/tizalab/tecnologia/index.html' } });
  await pedir('POST', '/api/visita', { cuerpo: { r: '/preguntas/', d: 'jesukrister.github.io' }, ip: '10.0.0.9' });
  const dia = env.DB.db.prepare('SELECT * FROM dias').get();
  assert.equal(dia.vistas, 3);
  assert.equal(dia.unicos, 2);
  const rutas = env.DB.db.prepare('SELECT ruta, vistas FROM visitas ORDER BY ruta').all().map(x => x.ruta + '=' + x.vistas);
  assert.deepEqual(rutas, ['/=1', '/preguntas/=1', '/tecnologia/=1']);
  const origenes = env.DB.db.prepare('SELECT dominio, n FROM origenes').all();
  assert.deepEqual(origenes.map(o => o.dominio), ['google.com'], 'el propio sitio no cuenta como origen');
});

test('visitas: respeta No rastrear y GPC, ignora robots, el panel y rutas raras', async () => {
  await pedir('POST', '/api/visita', { cuerpo: { r: '/' }, headers: { DNT: '1' } });
  await pedir('POST', '/api/visita', { cuerpo: { r: '/' }, headers: { 'Sec-GPC': '1' } });
  await pedir('POST', '/api/visita', { cuerpo: { r: '/' }, ua: 'Googlebot/2.1' });
  await pedir('POST', '/api/visita', { cuerpo: { r: '/admin/' } });
  await pedir('POST', '/api/visita', { cuerpo: { r: '/<script>/' } });
  await pedir('POST', '/api/visita', { cuerpo: { r: 123 } });
  assert.equal(env.DB.db.prepare('SELECT COUNT(*) AS n FROM dias').get().n, 0);
});

test('visitas: no guarda la IP ni datos del navegador', async () => {
  await pedir('POST', '/api/visita', { cuerpo: { r: '/' }, ip: '203.0.113.77', ua: 'Mozilla/5.0 Navegador-Unico-123' });
  const volcado = JSON.stringify(['visitantes', 'dias', 'visitas', 'sal'].map(t => env.DB.db.prepare(`SELECT * FROM ${t}`).all()));
  assert.ok(!volcado.includes('203.0.113.77'));
  assert.ok(!volcado.includes('Navegador-Unico'));
});

test('interés: una vez por persona, idea y día', async () => {
  for (let i = 0; i < 3; i++) assert.equal((await pedir('POST', '/api/interes', { cuerpo: { idea: 'asistencia' } })).status, 204);
  await pedir('POST', '/api/interes', { cuerpo: { idea: 'asistencia' }, ip: '10.0.0.5' });
  await pedir('POST', '/api/interes', { cuerpo: { idea: 'retiro' } });
  assert.equal((await pedir('POST', '/api/interes', { cuerpo: { idea: 'No Válida!' } })).status, 400);
  const cuentas = env.DB.db.prepare('SELECT idea, COUNT(*) AS n FROM interes GROUP BY idea ORDER BY idea').all().map(x => x.idea + '=' + x.n);
  assert.deepEqual(cuentas, ['asistencia=2', 'retiro=1']);
});

// ---------- Acceso al panel ----------
test('panel: sin ADMIN_CLAVE (o muy corta) no deja entrar', async () => {
  delete env.ADMIN_CLAVE;
  assert.equal((await pedir('POST', '/admin/entrar', { cuerpo: { clave: 'x' } })).status, 503);
  env.ADMIN_CLAVE = 'corta';
  assert.equal((await pedir('POST', '/admin/entrar', { cuerpo: { clave: 'corta' } })).status, 503);
});

test('panel: contraseña, token y bloqueo por intentos', async () => {
  assert.equal((await pedir('GET', '/admin/resumen')).status, 401);
  assert.equal((await pedir('POST', '/admin/entrar', { cuerpo: { clave: 'equivocada' } })).status, 401);
  const token = await entrar();
  assert.equal((await pedir('GET', '/admin/resumen', { token })).status, 200);
  const [cuerpo, firma] = token.split('.');
  const alterado = cuerpo + '.' + (firma[0] === 'A' ? 'B' : 'A') + firma.slice(1);
  assert.equal((await pedir('GET', '/admin/resumen', { token: alterado })).status, 401);
  const vencido = Buffer.from(JSON.stringify({ exp: Date.now() - 1000 })).toString('base64url') + '.' + firma;
  assert.equal((await pedir('GET', '/admin/resumen', { token: vencido })).status, 401);
  env.ADMIN_CLAVE = CLAVE + '-nueva';
  assert.equal((await pedir('GET', '/admin/resumen', { token })).status, 401, 'cambiar la contraseña cierra las sesiones');
  env.ADMIN_CLAVE = CLAVE;
  for (let i = 0; i < 4; i++) await pedir('POST', '/admin/entrar', { cuerpo: { clave: 'mala' }, ip: '10.9.9.9' });
  const quinto = await pedir('POST', '/admin/entrar', { cuerpo: { clave: CLAVE }, ip: '10.9.9.9', ua: 'otro navegador' });
  assert.equal(quinto.status, 200, '4 fallos todavía dejan entrar (y al acertar la cuenta vuelve a cero)');
  for (let i = 0; i < 5; i++) await pedir('POST', '/admin/entrar', { cuerpo: { clave: 'mala' }, ip: '10.9.9.9' });
  const sexto = await pedir('POST', '/admin/entrar', { cuerpo: { clave: CLAVE }, ip: '10.9.9.9', ua: 'otro navegador' });
  assert.equal(sexto.status, 429, 'tras 5 fallos se bloquea esa IP aunque cambie el navegador');
});

// ---------- Datos del panel ----------
test('panel: resumen, mensajes, cambio de estado, notas y borrado', async () => {
  await pedir('POST', '/api/contacto', { cuerpo: mensajeValido() });
  await pedir('POST', '/api/contacto', { cuerpo: mensajeValido({ nombre: 'Luis Rojas', colegio: 'Liceo Demo' }), ip: '10.0.0.3' });
  await pedir('POST', '/api/visita', { cuerpo: { r: '/' } });
  await pedir('POST', '/api/interes', { cuerpo: { idea: 'convivencia' } });
  const token = await entrar();
  const res = await (await pedir('GET', '/admin/resumen', { token })).json();
  assert.equal(res.mensajes.nuevos, 2);
  assert.equal(res.visitas.vistas, 1);
  assert.equal(res.interes.clics, 1);
  assert.equal(res.mensajes.ultimos[0].nombre, 'Luis Rojas');
  assert.equal(res.contenido, false);

  const lista = await (await pedir('GET', '/admin/mensajes', { token })).json();
  assert.equal(lista.mensajes.length, 2);
  const id = lista.mensajes[1].id;
  assert.equal((await pedir('PATCH', `/admin/mensajes/${id}`, { token, cuerpo: { estado: 'inventado' } })).status, 400);
  assert.equal((await pedir('PATCH', `/admin/mensajes/${id}`, { token, cuerpo: { estado: 'demo', notas: 'Demo el martes 10:00' } })).status, 200);
  assert.equal((await pedir('PATCH', '/admin/mensajes/9999', { token, cuerpo: { estado: 'demo' } })).status, 404);
  const demos = await (await pedir('GET', '/admin/mensajes?estado=demo', { token })).json();
  assert.equal(demos.mensajes.length, 1);
  assert.equal(demos.mensajes[0].notas, 'Demo el martes 10:00');
  assert.deepEqual(demos.cuentas, { demo: 1, nuevo: 1 });
  assert.equal((await pedir('DELETE', `/admin/mensajes/${id}`, { token })).status, 200);
  assert.equal((await pedir('DELETE', `/admin/mensajes/${id}`, { token })).status, 404);
  assert.equal((await (await pedir('GET', '/admin/mensajes', { token })).json()).mensajes.length, 1);
});

test('panel: serie de visitas completa con días en cero', async () => {
  await pedir('POST', '/api/visita', { cuerpo: { r: '/' } });
  const token = await entrar();
  const r = await (await pedir('GET', '/admin/visitas?dias=7', { token })).json();
  assert.equal(r.serie.length, 7);
  assert.equal(r.serie.at(-1).vistas, 1);
  assert.equal(r.serie[0].vistas, 0);
  const fechas = r.serie.map(x => x.fecha);
  assert.equal(new Set(fechas).size, 7, 'sin días repetidos');
  assert.deepEqual([...fechas].sort(), fechas);
  const anio = await (await pedir('GET', '/admin/visitas?dias=9999', { token })).json();
  assert.equal(anio.serie.length, 365);
});

test('panel: interés por idea, total y últimos 30 días', async () => {
  await pedir('POST', '/api/interes', { cuerpo: { idea: 'retiro' } });
  await pedir('POST', '/api/interes', { cuerpo: { idea: 'retiro' }, ip: '10.1.1.1' });
  env.DB.db.prepare("INSERT INTO interes (idea, fecha, quien) VALUES ('retiro', '2020-01-01', 'antiguo')").run();
  const token = await entrar();
  const r = await (await pedir('GET', '/admin/interes', { token })).json();
  assert.deepEqual(r.ideas, [{ idea: 'retiro', total: 3, ultimos30: 2 }]);
});

// ---------- Contenido en GitHub ----------
function prepararGithub() {
  env.GITHUB_TOKEN = 'github_pat_prueba';
  respuestasGithub['GET /repos/jesukrister/tizalab/contents/fuente/contenido.json'] = {
    datos: { sha: 'a'.repeat(40), content: b64(JSON.stringify(CONTENIDO, null, 2)).replace(/(.{60})/g, '$1\n') },
  };
  respuestasGithub['GET /repos/jesukrister/tizalab/contents/fuente/iconos'] = {
    datos: ICONOS.map(n => ({ name: n + '.svg' })).concat([{ name: 'LICENCIA-Lucide.txt' }]),
  };
}

test('contenido: sin GITHUB_TOKEN explica qué falta', async () => {
  const token = await entrar();
  const r = await pedir('GET', '/admin/contenido', { token });
  assert.equal(r.status, 503);
  assert.equal((await r.json()).sinToken, true);
});

test('contenido: lee el archivo y los íconos desde GitHub', async () => {
  prepararGithub();
  const token = await entrar();
  const r = await pedir('GET', '/admin/contenido', { token });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.deepEqual(j.contenido, CONTENIDO);
  assert.equal(j.sha, 'a'.repeat(40));
  assert.ok(j.iconos.includes('user-check') && !j.iconos.includes('LICENCIA-Lucide'));
  assert.equal(llamadasGithub[0].headers.Authorization, 'Bearer github_pat_prueba');
});

test('contenido: guarda en GitHub un JSON limpio con tildes intactas', async () => {
  prepararGithub();
  respuestasGithub['PUT /repos/jesukrister/tizalab/contents/fuente/contenido.json'] = {
    estado: 200, datos: { content: { sha: 'b'.repeat(40) }, commit: { sha: 'c'.repeat(40), html_url: 'https://github.com/jesukrister/tizalab/commit/ccc' } },
  };
  const token = await entrar();
  const nuevo = structuredClone(CONTENIDO);
  nuevo.laboratorio[0].titulo = '  Asistencia diaria con alerta  ';
  nuevo.laboratorio.push({ id: 'clase-compartida', icono: 'school', estado: 'Idea', titulo: 'Clase compartida', texto: 'Un profe de una escuela enseña a varias escuelas a la vez.', extra: 'se descarta' });
  const r = await pedir('PUT', '/admin/contenido', { token, cuerpo: { contenido: nuevo, sha: 'a'.repeat(40) } });
  assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
  const j = await r.json();
  assert.equal(j.commit, 'c'.repeat(40));
  const put = llamadasGithub.find(l => l.metodo === 'PUT');
  assert.equal(put.cuerpo.sha, 'a'.repeat(40));
  assert.equal(put.cuerpo.branch, 'main');
  const guardado = Buffer.from(put.cuerpo.content, 'base64').toString('utf8');
  assert.ok(guardado.endsWith('\n'));
  const datos = JSON.parse(guardado);
  assert.equal(datos.laboratorio[0].titulo, 'Asistencia diaria con alerta');
  assert.equal(datos.laboratorio.at(-1).extra, undefined);
  assert.match(guardado, /Clase compartida/);
  assert.match(guardado, /días/);
});

test('contenido: rechaza contenido inválido con la lista de errores', async () => {
  prepararGithub();
  const token = await entrar();
  const malo = structuredClone(CONTENIDO);
  malo.cifras.push({ valor: '5', texto: 'una quinta cifra' });
  malo.laboratorio[1].icono = 'no-existe';
  malo.preguntas[0].items.forEach(q => { q.portada = true; });
  const r = await pedir('PUT', '/admin/contenido', { token, cuerpo: { contenido: malo, sha: 'a'.repeat(40) } });
  assert.equal(r.status, 422);
  const j = await r.json();
  assert.ok(j.errores.some(e => /Cifras/.test(e)));
  assert.ok(j.errores.some(e => /no-existe/.test(e)));
  assert.ok(j.errores.some(e => /Portada/.test(e)));
  assert.ok(!llamadasGithub.some(l => l.metodo === 'PUT'), 'no se envía nada a GitHub');
});

test('contenido: si alguien cambió el archivo antes, avisa del conflicto', async () => {
  prepararGithub();
  respuestasGithub['PUT /repos/jesukrister/tizalab/contents/fuente/contenido.json'] = { estado: 409, datos: { message: 'conflict' } };
  const token = await entrar();
  const r = await pedir('PUT', '/admin/contenido', { token, cuerpo: { contenido: CONTENIDO, sha: 'a'.repeat(40) } });
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /Recarga/);
});

test('contenido: estado de la última publicación', async () => {
  prepararGithub();
  respuestasGithub['GET /repos/jesukrister/tizalab/actions/runs'] = {
    datos: { workflow_runs: [{ status: 'completed', conclusion: 'success', created_at: '2026-12-15T12:00:00Z', head_sha: 'c'.repeat(40), html_url: 'https://github.com/x', name: 'Publicar sitio' }] },
  };
  const token = await entrar();
  const r = await (await pedir('GET', '/admin/publicacion', { token })).json();
  assert.equal(r.disponible, true);
  assert.equal(r.ultima.resultado, 'success');
  assert.equal(r.ultima.commit, 'c'.repeat(40));
});

// ---------- Mismas reglas que fuente/armar.py ----------
test('las reglas del contenido son las mismas en el servidor y en armar.py', () => {
  const casos = [CONTENIDO];
  const mutar = f => { const c = structuredClone(CONTENIDO); f(c); return c; };
  casos.push(mutar(c => { c.cifras.pop(); }));
  casos.push(mutar(c => { c.cifras[0].valor = '1234567890123'; }));
  casos.push(mutar(c => { c.laboratorio[0].id = 'Con Mayúsculas'; }));
  casos.push(mutar(c => { c.laboratorio[1].id = c.laboratorio[0].id; }));
  casos.push(mutar(c => { c.laboratorio[0].estado = 'Lista'; }));
  casos.push(mutar(c => { c.laboratorio[0].icono = 'no-existe'; }));
  casos.push(mutar(c => { c.laboratorio[0].texto = 'corto'; }));
  casos.push(mutar(c => { c.laboratorio[0].titulo = 'Señal ñandú ' + 'é'.repeat(49); }));
  casos.push(mutar(c => { c.preguntas[0].items[0].respuesta = 'Hola\u0007'; }));
  casos.push(mutar(c => { c.preguntas[0].items[0].portada = 'sí'; }));
  casos.push(mutar(c => { c.preguntas.forEach(g => g.items.forEach(q => { q.portada = true; })); }));
  casos.push(mutar(c => { c.preguntas[1].id = c.preguntas[0].id; }));
  casos.push(mutar(c => { c.preguntas[0].items = []; }));
  casos.push(mutar(c => { c.extra = 1; }));
  casos.push(mutar(c => { c.preguntas[0].items[0].respuesta = 'Usamos {{preguntas:grupos}} para esto.'; }));
  casos.push(mutar(c => { c.cifras[0].texto = 'cierra }} aquí'; }));
  casos.push(mutar(c => { c.laboratorio[0].icono = { toString: 1 }; }));
  casos.push(mutar(c => { c.laboratorio[0].id = 'idea\n'; }));
  casos.push(mutar(c => { c.preguntas[0].id = ['x']; }));
  casos.push(mutar(c => { c.laboratorio = Array.from({ length: 10 }, (_, i) => ({ ...c.laboratorio[0], id: 'idea-' + i })); }));
  const iconos = new Set(ICONOS);
  const enJs = casos.map(c => validarContenido(c, iconos));
  const script = `
import json, sys
sys.path.insert(0, ${JSON.stringify(path.join(RAIZ, 'fuente'))})
import armar
casos = json.loads(sys.stdin.read())
print(json.dumps([armar.validar(c, set(armar.iconos_disponibles())) for c in casos], ensure_ascii=False))`;
  const enPython = JSON.parse(execFileSync('python3', ['-c', script], { input: JSON.stringify(casos) }).toString());
  assert.deepEqual(enJs, enPython);
  assert.deepEqual(enJs[0], [], 'el contenido actual es válido');
  enJs.slice(1).forEach((errores, i) => assert.ok(errores.length > 0, 'el caso ' + (i + 1) + ' debería tener errores'));
});

// ---------- Ataques ----------
const entrarCon = (clave, extra = {}) => pedir('POST', '/admin/entrar', { ...extra, cuerpo: { clave, ...extra.cuerpo } });
const cuantos = (rs, estado) => rs.filter(r => r.status === estado).length;
const contar = sql => env.DB.db.prepare(sql).get().n;

test('ataque: muchas contraseñas a la vez no se saltan el tope', async () => {
  const rs = await Promise.all(Array.from({ length: 60 }, (_, i) => entrarCon('mala' + i)));
  assert.equal(cuantos(rs, 401), 5);
  assert.equal(cuantos(rs, 429), 55);
});

test('ataque: cambiar de dirección dentro de la misma conexión IPv6 no da más intentos', async () => {
  const rs = [];
  for (let i = 0; i < 20; i++) rs.push(await entrarCon('mala', { ip: `2800:300:1:2:${i + 1}::${i + 1}` }));
  assert.equal(cuantos(rs, 401), 5);
  assert.equal((await entrarCon('mala', { ip: '2800:300:1:3::1' })).status, 401, 'otra casa u oficina tiene su propia cuenta');
});

test('ataque: probando desde muchas conexiones hay un tope al día, y el equipo conocido entra igual', async () => {
  const { equipo } = await (await entrarCon(CLAVE)).json();
  const rs = [];
  for (let i = 0; i < 130; i++) rs.push(await entrarCon('mala', { ip: `45.1.${i}.9` }));
  assert.ok(cuantos(rs, 401) <= 100, String(cuantos(rs, 401)));
  assert.equal((await entrarCon(CLAVE, { ip: '45.2.0.1' })).status, 429, 'un equipo desconocido espera, aunque acierte');
  assert.equal((await entrarCon(CLAVE, { ip: '45.2.0.2', cuerpo: { equipo } })).status, 200);
  assert.equal((await entrarCon('mala', { ip: '45.2.0.3', cuerpo: { equipo } })).status, 401, 'el comprobante no abre nada sin la contraseña');
});

test('ataque: el comprobante del equipo no sirve como sesión, ni una sesión como comprobante', async () => {
  const { token, equipo } = await (await entrarCon(CLAVE)).json();
  assert.equal((await pedir('GET', '/admin/mensajes', { token })).status, 200);
  assert.equal((await pedir('GET', '/admin/mensajes', { token: equipo })).status, 401);
  for (const t of ['', '.', 'a.b', 'e30.e30', token + '.x', token.split('.')[0] + '.' + 'A'.repeat(43), 'x'.repeat(5000)]) {
    assert.equal((await pedir('GET', '/admin/mensajes', { token: t })).status, 401, t.slice(0, 30));
  }
});

test('ataque: con una sesión robada no se puede comprobar una contraseña fuera del servidor', async () => {
  const token = await entrar();
  const [cuerpo, firma] = token.split('.');
  const { createHmac } = await import('node:crypto');
  assert.notEqual(createHmac('sha256', 'tizalab-admin|' + CLAVE).update(cuerpo).digest('base64url'), firma);
});

test('avisa por correo la primera vez que se entra desde un equipo, no después', async () => {
  env.AVISO_URL = 'https://script.google.com/macros/s/prueba/exec';
  env.AVISO_CLAVE = 'clave-del-aviso';
  const enviados = [];
  globalThis.fetch = async (url, op) => { enviados.push(JSON.parse(op.body)); return new Response('{"ok":true}'); };
  const { equipo } = await (await entrarCon(CLAVE)).json();
  assert.equal(enviados.length, 1);
  assert.match(enviados[0].asunto, /equipo nuevo/);
  assert.doesNotMatch(JSON.stringify(enviados[0]), new RegExp(CLAVE), 'la contraseña no viaja en el aviso');
  await entrarCon(CLAVE, { cuerpo: { equipo } });
  await entrarCon('mala');
  assert.equal(enviados.length, 1);
});

test('ataque: el formulario tiene topes por equipo, por conexión y por día, también con pedidos simultáneos', async () => {
  env.AVISO_URL = 'https://script.google.com/macros/s/prueba/exec';
  env.AVISO_CLAVE = 'clave-del-aviso';
  let correos = 0;
  globalThis.fetch = async () => { correos++; return new Response('{"ok":true}'); };
  const mandar = (ip, ua) => pedir('POST', '/api/contacto', { cuerpo: mensajeValido(), ip, ua });
  await Promise.all(Array.from({ length: 30 }, () => mandar('45.0.0.1', 'uno')));
  assert.equal(contar('SELECT COUNT(*) AS n FROM mensajes'), 5);
  await Promise.all(Array.from({ length: 80 }, (_, i) => mandar('45.0.0.1', 'otro ' + i)));
  assert.ok(contar('SELECT COUNT(*) AS n FROM mensajes') <= 45);
  for (let i = 0; i < 300; i++) await mandar(`46.0.${i}.1`, 'x');
  assert.ok(contar('SELECT COUNT(*) AS n FROM mensajes') <= 200);
  assert.equal(correos, 40);
  await entrarCon(CLAVE);
  assert.equal(correos, 41, 'llenar el formulario no tapa el aviso de una entrada al panel');
});

test('ataque: el correo del formulario no puede llevar copias escondidas ni letras invisibles', async () => {
  for (const correo of ['ana@demo.cl?bcc=otro%40malo.test', 'ana@demo.cl&cc=x', 'ana%0Abcc:x@demo.cl', 'a@b', '"ana"@demo.cl', '<ana@demo.cl>', 'ana@demo.cl,otro@malo.test']) {
    assert.equal((await pedir('POST', '/api/contacto', { cuerpo: mensajeValido({ correo }) })).status, 400, correo);
  }
  await pedir('POST', '/api/contacto', { cuerpo: mensajeValido({ nombre: 'Ana \u202Etxt.exe', colegio: 'Demo\u2066 x' }) });
  assert.equal(env.DB.db.prepare('SELECT nombre FROM mensajes').get().nombre, 'Ana txt.exe');
});

test('ataque: las visitas inventadas no llenan la base', async () => {
  for (let i = 0; i < 400; i++) await pedir('POST', '/api/visita', { cuerpo: { r: '/', d: `spam${i}.test` }, ua: 'Mozilla ' + i, ip: '47.0.0.1' });
  assert.ok(contar('SELECT COUNT(*) AS n FROM origenes') <= 60);
  assert.ok(contar('SELECT COUNT(*) AS n FROM visitantes') <= 240);
  for (let i = 0; i < 100; i++) await pedir('POST', '/api/interes', { cuerpo: { idea: 'inventada-' + i }, ip: '47.0.0.2' });
  assert.equal(contar('SELECT COUNT(DISTINCT idea) AS n FROM interes'), 60);
  await pedir('POST', '/api/interes', { cuerpo: { idea: 'inventada-3' }, ip: '47.0.0.3' });
  assert.equal(contar("SELECT COUNT(*) AS n FROM interes WHERE idea = 'inventada-3'"), 2, 'las que ya estaban siguen contando');
});

test('ataque: un pedido gigante se corta apenas pasa el tope, y las respuestas llevan sus cabeceras', async () => {
  let leido = 0;
  const cuerpo = new ReadableStream({ pull(c) { if (leido > 20e6) return c.close(); leido += 65536; c.enqueue(new Uint8Array(65536)); } });
  const r = await worker.fetch(new Request('https://x.workers.dev/api/contacto', { method: 'POST', body: cuerpo, duplex: 'half' }), env, { waitUntil() {} });
  assert.equal(r.status, 400);
  assert.ok(leido < 1e6, `leyó ${leido}`);
  assert.match(r.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
  assert.equal(r.headers.get('X-Frame-Options'), 'DENY');
  assert.match(r.headers.get('Strict-Transport-Security'), /max-age=\d{7,}/);
});

test('ataque: datos sin sentido nunca dan un error interno', async () => {
  const token = await entrar();
  await pedir('POST', '/api/contacto', { cuerpo: mensajeValido() });
  const raros = [null, 0, 1, '', [], {}, [null], { toString: 1 }, { valueOf: 1, toString: 1 }, true, '__proto__', { length: 5 }, 'x'.repeat(3000)];
  const campos = [['POST', '/api/contacto', ['nombre', 'correo', 'web', 't', 'mensaje']], ['POST', '/api/visita', ['r', 'd']], ['POST', '/api/interes', ['idea']],
    ['POST', '/admin/entrar', ['clave', 'equipo']], ['PATCH', '/admin/mensajes/1', ['estado', 'notas']], ['PUT', '/admin/contenido', ['sha', 'contenido']]];
  let i = 0;
  for (const raro of raros) for (const [metodo, ruta, claves] of campos) for (const k of claves) {
    const r = await pedir(metodo, ruta, { token, ip: `48.0.${i >> 8}.${i++ & 255}`, cuerpo: { ...mensajeValido(), [k]: raro } });
    assert.notEqual(r.status, 500, `${ruta} con ${k} = ${JSON.stringify(raro).slice(0, 40)}`);
  }
  for (const crudo of ['', 'null', '[]', '"x"', '{', '{"__proto__":{"a":1}}', '\u0000']) for (const ruta of ['/api/contacto', '/api/visita', '/api/interes', '/admin/entrar']) {
    assert.notEqual((await pedir('POST', ruta, { ip: `49.0.0.${i++ & 255}`, cuerpo: crudo })).status, 500, ruta + ' ' + crudo);
  }
});

test('la sal y los visitantes del día anterior se borran solos, aunque nadie abra el panel', async () => {
  await pedir('POST', '/api/visita', { cuerpo: { r: '/' } });
  env.DB.db.exec("UPDATE sal SET fecha = '2020-01-01'; UPDATE visitantes SET fecha = '2020-01-01'");
  await pedir('POST', '/api/visita', { cuerpo: { r: '/' } });
  assert.equal(contar("SELECT COUNT(*) AS n FROM sal WHERE fecha = '2020-01-01'"), 0);
  assert.equal(contar("SELECT COUNT(*) AS n FROM visitantes WHERE fecha = '2020-01-01'"), 0);
  assert.equal(contar('SELECT COUNT(*) AS n FROM sal'), 1);
});
