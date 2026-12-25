# Arma el sitio TizaLab desde las plantillas de fuente/: encabezado y pie compartidos,
# contenido editable (fuente/contenido.json, el mismo que edita el panel /admin),
# íconos Lucide (licencia ISC) en línea y rutas relativas para cada página.
#
# Uso: python3 fuente/armar.py
# La dirección del servidor (Worker) se toma de fuente/config.json o de la variable
# de entorno TIZALAB_API, que tiene prioridad (sirve para probar en local).
import html, json, os, re, pathlib, sys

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

# ---------- Reglas del contenido (las mismas que valida servidor/tizalab-api.mjs) ----------
ESTADOS = ('Idea', 'En diseño', 'En prueba', 'Disponible')
SLUG = re.compile(r'^[a-z0-9-]{2,40}\Z')
CONTROL = re.compile(r'[\x00-\x08\x0b-\x1f\x7f]')


def iconos_disponibles():
    return sorted(p.stem for p in ICONOS.glob('*.svg'))


def validar(c, iconos):
    """Devuelve una lista de errores en castellano; vacía si el contenido sirve."""
    errores = []

    def texto(v, donde, minimo, maximo):
        if not isinstance(v, str):
            errores.append(f'{donde}: falta el texto.')
            return
        largo = len(v.strip())
        if largo < minimo or largo > maximo:
            errores.append(f'{donde}: debe tener entre {minimo} y {maximo} caracteres (tiene {largo}).')
        if CONTROL.search(v):
            errores.append(f'{donde}: tiene caracteres no válidos.')
        if '{{' in v or '}}' in v:  # son las marcas de estas plantillas: el armado se detendría
            errores.append(f'{donde}: no puede llevar «{{{{» ni «}}}}».')

    if not isinstance(c, dict) or set(c) != {'cifras', 'laboratorio', 'preguntas'}:
        return ['El contenido debe tener exactamente «cifras», «laboratorio» y «preguntas».']
    cifras = c['cifras']
    if not isinstance(cifras, list) or len(cifras) != 4:
        errores.append('Cifras: deben ser exactamente 4.')
    else:
        for i, x in enumerate(cifras, 1):
            if not isinstance(x, dict):
                errores.append(f'Cifra {i}: formato no válido.'); continue
            texto(x.get('valor'), f'Cifra {i}, valor', 1, 12)
            texto(x.get('texto'), f'Cifra {i}, texto', 2, 80)
    ideas = c['laboratorio']
    if not isinstance(ideas, list) or not 1 <= len(ideas) <= 9:
        errores.append('Laboratorio: debe tener entre 1 y 9 ideas.')
    else:
        vistos = set()
        for i, x in enumerate(ideas, 1):
            if not isinstance(x, dict):
                errores.append(f'Idea {i}: formato no válido.'); continue
            ident = x.get('id')
            if not isinstance(ident, str) or not SLUG.match(ident):
                errores.append(f'Idea {i}: identificador no válido.')
            elif ident in vistos:
                errores.append(f'Idea {i}: identificador repetido ({ident}).')
            vistos.add(str(ident))
            icono_ = x.get('icono') if isinstance(x.get('icono'), str) else ''
            if icono_ not in iconos:
                errores.append(f'Idea {i}: el ícono «{icono_[:40]}» no existe.')
            if x.get('estado') not in ESTADOS:
                errores.append(f'Idea {i}: el estado debe ser uno de: {", ".join(ESTADOS)}.')
            texto(x.get('titulo'), f'Idea {i}, título', 3, 60)
            texto(x.get('texto'), f'Idea {i}, texto', 10, 240)
    grupos = c['preguntas']
    if not isinstance(grupos, list) or not 1 <= len(grupos) <= 8:
        errores.append('Preguntas: debe haber entre 1 y 8 temas.')
    else:
        vistos, portada = set(), 0
        for g_i, g in enumerate(grupos, 1):
            if not isinstance(g, dict):
                errores.append(f'Tema {g_i}: formato no válido.'); continue
            ident = g.get('id')
            if not isinstance(ident, str) or not SLUG.match(ident):
                errores.append(f'Tema {g_i}: identificador no válido.')
            elif ident in vistos:
                errores.append(f'Tema {g_i}: identificador repetido ({ident}).')
            vistos.add(str(ident))
            texto(g.get('titulo'), f'Tema {g_i}, título', 2, 40)
            items = g.get('items')
            if not isinstance(items, list) or not 1 <= len(items) <= 12:
                errores.append(f'Tema {g_i}: debe tener entre 1 y 12 preguntas.'); continue
            for q_i, q in enumerate(items, 1):
                if not isinstance(q, dict):
                    errores.append(f'Tema {g_i}, pregunta {q_i}: formato no válido.'); continue
                texto(q.get('pregunta'), f'Tema {g_i}, pregunta {q_i}', 5, 140)
                texto(q.get('respuesta'), f'Tema {g_i}, respuesta {q_i}', 10, 900)
                if 'portada' in q and not isinstance(q['portada'], bool):
                    errores.append(f'Tema {g_i}, pregunta {q_i}: «portada» debe ser sí o no.')
                portada += 1 if q.get('portada') is True else 0
        if portada > 4:
            errores.append(f'Portada: como máximo 4 preguntas (hay {portada}).')
    return errores


# ---------- Piezas de HTML ----------
def e(v):
    return html.escape(v.strip(), quote=True)


def icono(nombre):
    svg = (ICONOS / f'{nombre}.svg').read_text(encoding='utf-8')
    svg = re.sub(r'<!--.*?-->', '', svg, flags=re.S)
    cuerpo = re.search(r'<svg[^>]*>(.*)</svg>', svg, flags=re.S).group(1)
    cuerpo = re.sub(r'\s+', ' ', cuerpo).replace('> <', '><').strip()
    return ('<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" '
            'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + cuerpo + '</svg>')


def asunto_de(idea):
    return 'Me interesa: ' + idea['titulo'].strip()


def html_cifras(c):
    filas = ''.join(f'<li><b>{e(x["valor"])}</b><span>{e(x["texto"])}</span></li>' for x in c['cifras'])
    return f'<ul class="cifras">{filas}</ul>'


def html_laboratorio(c):
    tarjetas = []
    for x in c['laboratorio']:
        tarjetas.append(
            f'<article class="idea">{icono(x["icono"])}<span class="chip">{e(x["estado"])}</span>'
            f'<h4>{e(x["titulo"])}</h4><p>{e(x["texto"])}</p>'
            f'<a href="#contacto" data-asunto="{e(asunto_de(x))}" data-idea="{x["id"]}">Me interesa {icono("arrow-right")}</a></article>')
    return '\n          '.join(tarjetas)


def html_asuntos(c):
    return '\n                '.join(f'<option>{e(asunto_de(x))}</option>' for x in c['laboratorio'])


def detalles(items, sangria):
    return sangria.join(f'<details>{sangria}  <summary>{e(q["pregunta"])}</summary>{sangria}  <p>{e(q["respuesta"])}</p>{sangria}</details>'
                        for q in items)


def html_portada(c):
    todas = [q for g in c['preguntas'] for q in g['items']]
    elegidas = [q for q in todas if q.get('portada') is True][:4] or todas[:4]
    return detalles(elegidas, '\n            ')


def html_indice(c):
    return '\n            '.join(f'<a href="#{g["id"]}">{e(g["titulo"])}</a>' for g in c['preguntas'])


def html_grupos(c):
    bloques = []
    for g in c['preguntas']:
        bloques.append(
            f'<section class="faq-grupo" id="{g["id"]}" aria-labelledby="g-{g["id"]}">\n'
            f'              <h2 id="g-{g["id"]}">{e(g["titulo"])}</h2>\n'
            f'              <div class="faq__lista">\n                '
            + detalles(g['items'], '\n                ') +
            '\n              </div>\n            </section>')
    return '\n\n            '.join(bloques)


def leer_api():
    api = os.environ.get('TIZALAB_API')
    if api is None:
        config = fuente / 'config.json'
        api = json.loads(config.read_text(encoding='utf-8')).get('api', '') if config.exists() else ''
    api = api.strip().rstrip('/')
    if api and not re.match(r'^https?://[a-z0-9.-]+(:[0-9]+)?$', api):
        sys.exit(f'fuente/config.json: «api» debe ser solo el origen del Worker (https://...), sin ruta. Recibido: {api!r}')
    return api


def main():
    contenido = json.loads((fuente / 'contenido.json').read_text(encoding='utf-8'))
    errores = validar(contenido, set(iconos_disponibles()))
    if errores:
        sys.exit('fuente/contenido.json tiene errores:\n- ' + '\n- '.join(errores))
    api = leer_api()

    piezas = {
        'cifras': html_cifras(contenido),
        'laboratorio': html_laboratorio(contenido),
        'asuntos': html_asuntos(contenido),
        'preguntas:portada': html_portada(contenido),
        'preguntas:indice': html_indice(contenido),
        'preguntas:grupos': html_grupos(contenido),
        'form:boton': 'Enviar mensaje' if api else 'Escribir el correo',
        'form:nota': ('Usamos tus datos solo para responderte. Puedes pedir que los borremos cuando quieras.'
                      if api else 'Se abre tu correo con el mensaje listo. No guardamos tus datos en este sitio.'),
        'api': e(api),
        'csp-api': api or "'none'",
    }

    cabeza = (fuente / 'partes/cabeza.html').read_text(encoding='utf-8')
    pie = (fuente / 'partes/pie.html').read_text(encoding='utf-8')
    for p in PAGINAS:
        html_ = cabeza + (fuente / 'paginas' / p['archivo']).read_text(encoding='utf-8') + pie
        html_ = re.sub(r'\{\{actual:([a-z]+)\}\}', lambda m: ' aria-current="page"' if m.group(1) == p['actual'] else '', html_)
        for k, v in piezas.items():
            html_ = html_.replace('{{%s}}' % k, v)
        for k in ('titulo', 'descripcion', 'raiz', 'inicio'):
            html_ = html_.replace('{{%s}}' % k, p[k])
        html_ = re.sub(r'\{\{i:([a-z0-9-]+)\}\}', lambda m: icono(m.group(1)), html_).replace('{{logo}}', LOGO)
        assert '{{' not in html_, (p['salida'], re.findall(r'\{\{[^}]*\}\}', html_))
        destino = salida / p['salida']
        destino.parent.mkdir(parents=True, exist_ok=True)
        destino.write_text(html_, encoding='utf-8')
        print('ok', p['salida'], len(html_), 'bytes')

    # Panel /admin: página aparte, sin menú del sitio y fuera de los buscadores
    admin = (fuente / 'admin.html').read_text(encoding='utf-8')
    admin = admin.replace('{{api}}', e(api)).replace('{{csp-api}}', api or 'https:').replace('{{logo}}', LOGO)
    admin = re.sub(r'\{\{i:([a-z0-9-]+)\}\}', lambda m: icono(m.group(1)), admin)
    assert '{{' not in admin, re.findall(r'\{\{[^}]*\}\}', admin)
    (salida / 'admin').mkdir(exist_ok=True)
    (salida / 'admin/index.html').write_text(admin, encoding='utf-8')
    print('ok admin/index.html', len(admin), 'bytes')

    (salida / 'img/favicon.svg').write_text(LOGO.replace(' aria-hidden="true"', ' xmlns="http://www.w3.org/2000/svg"') + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
