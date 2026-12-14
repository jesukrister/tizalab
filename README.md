# TizaLab · sitio web

Sitio estático de TizaLab: index.html, estilos.css, sitio.js, img/ y fuentes/.
No necesita servidor ni base de datos. El formulario de contacto abre el correo
de la persona con el mensaje listo (no guarda datos en ningún lado).

Es independiente de CorrigeYa: no comparte código, dominio ni configuración con
el repositorio de la app.

## Publicar con GitHub Pages

1. Settings › Pages › Build and deployment › Source: **Deploy from a branch**.
2. Branch: **main**, carpeta **/ (root)** › Save.
3. Cuando esté el dominio, escribir `tizalab.cl` en «Custom domain» y crear en el
   DNS los registros que GitHub indica.

## Antes de publicar

- Crear el correo contacto@tizalab.cl (o cambiarlo en index.html y sitio.js).
- Si el dominio no es tizalab.cl, cambiar la dirección de `og:image` en index.html.

## Créditos

- Las pantallas usan datos de demostración inventados («Colegio Demostración»).
- Tipografía Geist (SIL Open Font License), ver fuentes/LICENCIA-Geist.txt.
- Íconos Lucide (licencia ISC), incluidos dentro de index.html.
