# Arma el sitio TizaLab desde las plantillas de fuente/: encabezado y pie compartidos,
# íconos Lucide (licencia ISC) en línea y rutas relativas para cada página.
import re, pathlib
fuente = pathlib.Path(__file__).resolve().parent
salida = fuente.parent

ICONOS = fuente / 'iconos'
LOGO = ('<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#0a0a0a"/>'
        '<rect x="7.5" y="13.5" width="17" height="5" rx="2.5" transform="rotate(-38 16 16)" fill="#fff"/>'
        '<circle cx="24" cy="24" r="2.4" fill="#2fd08f"/></svg>')

PAGINAS = [
    dict(archivo='inicio.html', salida='index.html', raiz='', inicio='#arriba', actual='',
         titulo='TizaLab · Tecnología para colegios',
         descripcion='TizaLab desarrolla tecnología para colegios: CorrigeYa, para corregir pruebas con una foto, y TizaLab Colegio, con intranet docente, app para familias y página web. Desde Iquique, para todo Chile.'),
    dict(archivo='tecnologia.html', salida='tecnologia/index.html', raiz='../', inicio='../', actual='tecnologia',
         titulo='Tecnología · TizaLab',
         descripcion='Cómo están hechos CorrigeYa y TizaLab Colegio: un servidor y una base de datos por colegio, lector de hojas propio, respaldos con restauración a cualquier minuto y pruebas antes de cada publicación.'),
    dict(archivo='preguntas.html', salida='preguntas/index.html', raiz='../', inicio='../', actual='preguntas',
         titulo='Preguntas frecuentes · TizaLab',
         descripcion='Respuestas sobre instalación, datos y seguridad, acceso de profes y familias, y CorrigeYa.'),
]

def icono(m):
    svg = (ICONOS / f'{m.group(1)}.svg').read_text(encoding='utf-8')
    svg = re.sub(r'<!--.*?-->', '', svg, flags=re.S)
    cuerpo = re.search(r'<svg[^>]*>(.*)</svg>', svg, flags=re.S).group(1)
    cuerpo = re.sub(r'\s+', ' ', cuerpo).replace('> <', '><').strip()
    return ('<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" '
            'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + cuerpo + '</svg>')

cabeza = (fuente / 'partes/cabeza.html').read_text(encoding='utf-8')
pie = (fuente / 'partes/pie.html').read_text(encoding='utf-8')
for p in PAGINAS:
    html = cabeza + (fuente / 'paginas' / p['archivo']).read_text(encoding='utf-8') + pie
    html = re.sub(r'\{\{actual:([a-z]+)\}\}', lambda m: ' aria-current="page"' if m.group(1) == p['actual'] else '', html)
    for k in ('titulo', 'descripcion', 'raiz', 'inicio'):
        html = html.replace('{{%s}}' % k, p[k])
    html = re.sub(r'\{\{i:([a-z0-9-]+)\}\}', icono, html).replace('{{logo}}', LOGO)
    assert '{{' not in html, (p['salida'], re.findall(r'\{\{[^}]*\}\}', html))
    destino = salida / p['salida']
    destino.parent.mkdir(parents=True, exist_ok=True)
    destino.write_text(html, encoding='utf-8')
    print('ok', p['salida'], len(html), 'bytes')
(salida / 'img/favicon.svg').write_text(LOGO.replace(' aria-hidden="true"', ' xmlns="http://www.w3.org/2000/svg"') + '\n', encoding='utf-8')
