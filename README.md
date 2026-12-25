# TizaLab · sitio web

Sitio de TizaLab con su panel `/admin`. Las páginas son estáticas (GitHub Pages);
el formulario, los clics en «Me interesa», las visitas y la edición de contenido
pasan por un Worker de Cloudflare propio, con su propia base de datos D1.

Es independiente de CorrigeYa: no comparte código, dominio, Worker, base de datos
ni claves con el repositorio de la app.

Mientras el Worker no esté configurado, el sitio funciona igual que antes: el
formulario abre el correo de la persona con el mensaje listo y no se cuenta nada.

## Páginas

| Dirección | Archivo | Qué tiene |
|---|---|---|
| `/` | `index.html` | Portada: productos, adelantos de tecnología y preguntas, laboratorio, contacto |
| `/tecnologia/` | `tecnologia/index.html` | «Bajo el capó» completo y ficha técnica |
| `/preguntas/` | `preguntas/index.html` | Todas las preguntas frecuentes, por tema |
| `/admin/` | `admin/` | Panel privado: mensajes, visitas, interés por idea y edición de contenido |

## Panel /admin

- **Resumen:** mensajes nuevos, visitas y clics en «Me interesa» de los últimos 30 días.
- **Mensajes:** lo que llega del formulario, con estado (nuevo, contactado, demo agendada,
  cliente, descartado), notas internas, respuesta por correo, borrado y descarga en CSV.
- **Visitas:** por día, por página y desde qué sitio llegan. Sin cookies, sin guardar IP
  (solo un código del día que no se puede revertir y que se borra al día siguiente) y sin
  contar a quien activó «No rastrear» o Global Privacy Control. Tampoco cuenta robots ni el
  propio panel.
- **Interés:** clics en «Me interesa» por idea del Laboratorio (una vez por persona y día).
- **Contenido:** las 4 cifras, las ideas del Laboratorio y las preguntas frecuentes.
  Al publicar, el panel guarda `fuente/contenido.json` en GitHub y la Action
  «Publicar sitio» arma y publica las páginas en uno o dos minutos.

### Instalación (una vez)

**1. Base de datos.** Cloudflare › Storage & Databases › D1 › Create: nombre `tizalab`.
Las tablas se crean solas la primera vez.

**2. Worker.** Workers & Pages › Create › Worker: nombre `tizalab-api`. Pegar el contenido
de `servidor/tizalab-api.mjs` en el editor y Deploy.

**3. Enlace y contraseña.** En el Worker, Settings:

- Bindings › Add › D1 database: nombre de variable **`DB`**, base `tizalab`.
- Variables and Secrets › Add › Secret: **`ADMIN_CLAVE`**, la contraseña del panel
  (12 caracteres o más). Que sea larga y que no se use en ninguna otra parte: lo mejor es
  una inventada por un gestor de contraseñas. Cambiarla cierra todas las sesiones abiertas.
- Si el sitio usa otro dominio que `jesukrister.github.io` o `tizalab.cl`: variable
  `ORIGENES` con los orígenes separados por coma (por ejemplo `https://tizalab.cl,https://www.tizalab.cl`).

**4. Dirección en el sitio.** Copiar la dirección del Worker
(`https://tizalab-api.<cuenta>.workers.dev`) en `fuente/config.json`:

```json
{ "api": "https://tizalab-api.<cuenta>.workers.dev" }
```

**5. Publicación con Actions.** En GitHub: Settings › Pages › Build and deployment ›
Source: **GitHub Actions**. Desde ahí, cada cambio en `main` pasa por las pruebas, se arma
y se publica solo (`.github/workflows/publicar.yml`).

**6. Editar contenido desde el panel (opcional).** En GitHub: Settings › Developer settings ›
Personal access tokens › Fine-grained tokens › Generate new token, solo para el
repositorio `jesukrister/tizalab`, con permisos **Contents: Read and write** y
**Actions: Read-only**. Guardarlo en el Worker como secreto **`GITHUB_TOKEN`**.
Si el repositorio o la rama cambian: variables `GITHUB_REPO` y `GITHUB_RAMA`.

**7. Aviso por correo (recomendado).** Llega un correo por cada mensaje del sitio y cada vez
que alguien entra al panel desde un equipo nuevo. Seguir las instrucciones de
`servidor/aviso-correo.gs` (un Apps Script que escribe solo a la cuenta de Google dueña) y
agregar en el Worker la variable `AVISO_URL` y el secreto `AVISO_CLAVE`.

El panel queda en `https://<sitio>/admin/`. No aparece en el menú y está fuera de los buscadores.

### Datos personales

- Se guarda solo lo que la persona escribe en el formulario, hasta que se borra desde el panel.
- Las visitas se guardan sumadas por día y por página durante 400 días. El código diario
  de cada visitante se borra al día siguiente.
- Si alguien pide borrar sus datos, se borra su mensaje desde Mensajes › Borrar.

### Seguridad

Lo que ya hace solo:

- **Contraseña del panel:** 5 intentos cada 15 minutos por conexión y 100 al día entre todos los
  equipos desconocidos. Se cuentan antes de revisarlos, así que mandar muchos a la vez no sirve.
  El equipo donde ya se entró no depende del tope diario: nadie puede dejar afuera a TizaLab.
- **Sesión:** dura 12 horas, va firmada y no sirve para averiguar la contraseña.
- **Formulario:** 5 mensajes por hora por equipo, 40 por conexión y 200 al día en total. Los
  avisos por correo son 40 al día como máximo. No acepta correos con campos escondidos ni letras
  invisibles.
- **Visitas y «Me interesa»:** tope por conexión y por día, para que un programa no llene la base.
- **Páginas:** solo ejecutan los archivos del propio sitio (Content-Security-Policy). El panel no
  se abre dentro de otra página y muestra todo lo que llega como texto.
- **Publicación:** las acciones de GitHub van con su versión exacta y cada trabajo tiene solo los
  permisos que usa.

Lo que depende de TizaLab:

- Verificación en dos pasos en Cloudflare, GitHub y Google. Quien entre a una de esas cuentas no
  necesita romper nada más.
- El `GITHUB_TOKEN` del paso 6, solo para este repositorio y con fecha de vencimiento.
- Si llega un aviso de entrada que no corresponde: cambiar `ADMIN_CLAVE` (cierra todas las
  sesiones), revisar en GitHub los últimos cambios y, si está configurado, renovar `GITHUB_TOKEN`.

## Cómo editar a mano

Las páginas se arman desde `fuente/`, para que el menú y el pie sean iguales en todas:

- `fuente/contenido.json`: cifras, ideas del Laboratorio y preguntas (lo mismo que edita el panel).
- `fuente/partes/cabeza.html`: `<head>`, título, menú.
- `fuente/partes/pie.html`: pie de página.
- `fuente/paginas/*.html`: el resto del contenido de cada página.
- `fuente/admin.html`: la página del panel.
- `fuente/config.json`: la dirección del Worker.
- `fuente/armar.py`: la lista de páginas, las reglas del contenido y el armado.

Después de cambiar algo en `fuente/`, en la carpeta del repositorio:

```
python3 fuente/armar.py
```

Eso regenera `index.html`, `tecnologia/index.html`, `preguntas/index.html` y `admin/index.html`.
Si `contenido.json` tiene un error, el armado se detiene y dice cuál.
Para un ícono nuevo, copiar su `.svg` de [Lucide](https://lucide.dev) a `fuente/iconos/`:
queda disponible en las páginas como `{{i:nombre}}` y en el panel. Los estilos están en
`estilos.css` y `admin/admin.css`, y el comportamiento en `sitio.js` y `admin/admin.js`.

## Pruebas

```
node --test servidor/pruebas.test.mjs
```

Prueban el Worker con una base D1 simulada (formulario, límites, visitas sin rastreo,
acceso al panel, contenido en GitHub), lo atacan (contraseñas y mensajes en masa, sesiones
inventadas, pedidos gigantes, datos sin sentido) y revisan que el panel y `armar.py` apliquen
las mismas reglas al contenido. Necesitan Node 22 o más nuevo. La Action las corre antes de publicar.

## Antes de publicar

- Crear el correo contacto@tizalab.cl (o cambiarlo en `fuente/paginas/inicio.html` y `sitio.js`).
- Si el dominio no es tizalab.cl, cambiar la dirección de `og:image` en `fuente/partes/cabeza.html`.

## Créditos

- Las pantallas usan datos de demostración inventados («Colegio Demostración»).
- Tipografía Geist (SIL Open Font License), ver `fuentes/LICENCIA-Geist.txt`.
- Íconos Lucide (licencia ISC), ver `fuente/iconos/LICENCIA-Lucide.txt`.
