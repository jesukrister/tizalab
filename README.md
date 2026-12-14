# TizaLab · sitio web

Sitio estático de TizaLab. No necesita servidor ni base de datos. El formulario
de contacto abre el correo de la persona con el mensaje listo (no guarda datos
en ningún lado).

Es independiente de CorrigeYa: no comparte código, dominio ni configuración con
el repositorio de la app.

## Páginas

| Dirección | Archivo | Qué tiene |
|---|---|---|
| `/` | `index.html` | Portada: productos, adelantos de tecnología y preguntas, laboratorio, contacto |
| `/tecnologia/` | `tecnologia/index.html` | «Bajo el capó» completo y ficha técnica |
| `/preguntas/` | `preguntas/index.html` | Todas las preguntas frecuentes, por tema |

## Cómo editar

Las páginas se arman desde `fuente/`, para que el menú y el pie sean iguales en todas:

- `fuente/partes/cabeza.html`: `<head>`, título, menú.
- `fuente/partes/pie.html`: pie de página.
- `fuente/paginas/*.html`: el contenido de cada página.
- `fuente/armar.py`: la lista de páginas (con su título y descripción) y el armado.

Después de cambiar algo en `fuente/`, en la carpeta del repositorio:

```
python3 fuente/armar.py
```

Eso regenera `index.html`, `tecnologia/index.html` y `preguntas/index.html`.
Para un ícono nuevo, copiar su `.svg` de [Lucide](https://lucide.dev) a `fuente/iconos/`
y usarlo como `{{i:nombre}}`. Los estilos están en `estilos.css` y el comportamiento
en `sitio.js` (se editan directo).

## Publicar con GitHub Pages

1. Settings › Pages › Build and deployment › Source: **Deploy from a branch**.
2. Branch: **main**, carpeta **/ (root)** › Save.
3. Cuando esté el dominio, escribir `tizalab.cl` en «Custom domain» y crear en el
   DNS los registros que GitHub indica.

## Antes de publicar

- Crear el correo contacto@tizalab.cl (o cambiarlo en `fuente/paginas/inicio.html` y `sitio.js`).
- Si el dominio no es tizalab.cl, cambiar la dirección de `og:image` en `fuente/partes/cabeza.html`.

## Créditos

- Las pantallas usan datos de demostración inventados («Colegio Demostración»).
- Tipografía Geist (SIL Open Font License), ver `fuentes/LICENCIA-Geist.txt`.
- Íconos Lucide (licencia ISC), ver `fuente/iconos/LICENCIA-Lucide.txt`.
