/**
 * TizaLab · aviso por correo de cada mensaje nuevo del sitio (opcional).
 *
 * El Worker tizalab-api llama a este script cuando alguien envía el formulario de contacto o
 * entra al panel desde un equipo nuevo, y el script le escribe a la cuenta de Google dueña del
 * script. Sólo a ella: quien conociera la clave no podría usarlo para mandar correos a otros.
 *
 * Instalación (una vez):
 * 1. En script.google.com, crear un proyecto nuevo y pegar este archivo.
 * 2. Configuración del proyecto › Propiedades del script › agregar AVISO_CLAVE con una
 *    clave larga inventada, de 20 caracteres o más (la misma irá en Cloudflare).
 * 3. Implementar › Nueva implementación › Aplicación web:
 *    «Ejecutar como: yo» y «Quién tiene acceso: cualquier persona». Autorizar.
 * 4. Copiar la dirección que termina en /exec.
 * 5. En Cloudflare, en el Worker tizalab-api: variable AVISO_URL = esa dirección y
 *    secreto AVISO_CLAVE = la misma clave del paso 2.
 * 6. Para probar, ejecutar la función probar() desde el editor: llega un correo de prueba.
 */
function doPost(e) {
  var datos;
  try {
    datos = JSON.parse(e.postData.contents);
  } catch (err) {
    return respuesta({ ok: false, error: 'formato' });
  }
  var clave = PropertiesService.getScriptProperties().getProperty('AVISO_CLAVE');
  if (!clave || clave.length < 20 || !datos || datos.clave !== clave) return respuesta({ ok: false, error: 'clave' });
  if (!cabeHoy()) return respuesta({ ok: false, error: 'tope' });
  var asunto = String(datos.asunto || 'TizaLab: mensaje nuevo').replace(/\s+/g, ' ').slice(0, 200);
  var texto = String(datos.texto || '').slice(0, 5000);
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), asunto, texto);
  return respuesta({ ok: true });
}

// Como máximo 60 avisos al día, para no gastar la cuota de correos de la cuenta
function cabeHoy() {
  var candado = LockService.getScriptLock();
  if (!candado.tryLock(5000)) return false;
  try {
    var propiedades = PropertiesService.getScriptProperties();
    var hoy = Utilities.formatDate(new Date(), 'America/Santiago', 'yyyy-MM-dd');
    var partes = String(propiedades.getProperty('AVISOS_HOY') || '').split('|');
    var van = partes[0] === hoy ? Number(partes[1]) || 0 : 0;
    if (van >= 60) return false;
    propiedades.setProperty('AVISOS_HOY', hoy + '|' + (van + 1));
    return true;
  } finally {
    candado.releaseLock();
  }
}

function doGet() {
  return respuesta({ ok: true, servicio: 'aviso de TizaLab' });
}

function probar() {
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'TizaLab: prueba de aviso',
    'Si te llegó este correo, el aviso de mensajes nuevos está listo.');
}

function respuesta(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
