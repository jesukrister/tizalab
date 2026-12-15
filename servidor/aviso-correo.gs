/**
 * TizaLab · aviso por correo de cada mensaje nuevo del sitio (opcional).
 *
 * El Worker tizalab-api llama a este script cuando alguien envía el formulario de contacto,
 * y el script le escribe a la cuenta de Google dueña del script. No guarda nada.
 *
 * Instalación (una vez):
 * 1. En script.google.com, crear un proyecto nuevo y pegar este archivo.
 * 2. Configuración del proyecto › Propiedades del script › agregar AVISO_CLAVE con una
 *    clave larga inventada (la misma irá en Cloudflare).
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
  if (!clave || datos.clave !== clave) return respuesta({ ok: false, error: 'clave' });
  var asunto = String(datos.asunto || 'TizaLab: mensaje nuevo').slice(0, 200);
  var texto = String(datos.texto || '').slice(0, 5000);
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), asunto, texto);
  return respuesta({ ok: true });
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
