#!/usr/bin/env python3
"""Generador del sitio web estático de la documentación (HTML/CSS/JS a medida).

Lee  docs/*.md  y genera:
  web/index.html            portada
  web/docs/*.html           una página por documento (00..14 + índice)
  web/assets/search-index.js índice de búsqueda para el buscador Ctrl+K
  copia de las figuras del benchmark en web/assets/figs/

Uso:   ../.venv/bin/python build.py          (desde web/)
Salida: sitio listo para abrir con file:// o `python -m http.server`.
"""
from __future__ import annotations

import html as html_mod
import json
import re
import shutil
from pathlib import Path

import markdown

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
WEB = Path(__file__).resolve().parent
OUT = WEB                     # el sitio se escribe junto a build.py
ASSETS = OUT / "assets"
FIGS_SRC = ROOT / "beat_rl_stem" / "figures"
DEMO_SRC = ROOT / "beat_rl_stem" / "demo"
DEMO_EP = 15

# versionado del CSS (?v=…) para invalidar la caché de visitantes al regenerar
def _css_ver() -> str:
    p = ASSETS / "style.css"
    return str(int(p.stat().st_mtime)) if p.exists() else "0"


CSS_VER = _css_ver()

# ---------------------------------------------------------------- metadatos
META = {
    "README":    dict(num="", title="Índice", group="docs",
                      desc="Mapa de toda la documentación del proyecto.",
                      badge=("Guía", "gray")),
    "00-conceptos-microscopia": dict(num="00", title="Conceptos de microscopía", group="curso",
                      desc="Curso mínimo en español: electrones, SEM/TEM/STEM, aberraciones de los 7 pernos, corrector, rónchigram, unidades y vocabulario del reto.",
                      badge=("Curso", "blue")),
    "10-glosario-acronimos": dict(num="10", title="Glosario de acrónimos", group="curso",
                      desc="Todos los acrónimos de la documentación en una línea: STEM, HAADF, EELS, los 7 pernos, PPO/VLM/SINDy, métricas, unidades y licencias.",
                      badge=("Glosario", "blue")),
    "11-vanguardia-digital-twins-2026": dict(num="11", title="Vanguardia 2026: digital twins", group="inv",
                      desc="Búsqueda profunda a 13 nov 2026: DTMicroscope congelado, sucesores asyncroscopy/EDMORE, twins acoplados, MOBO y agentes — qué implica para nosotros.",
                      badge=("Búsqueda 13-nov", "teal")),
    "12-el-problema-exacto": dict(num="12", title="El problema exacto", group="aud",
                      desc="Especificación verificada del CorrectorPlayEnv, la trampa de la explosión (45/100 episodios) y el forense de repos RL_STEM (cadena de fidelidad).",
                      badge=("Spec + forense", "amber")),
    "13-lecciones-diagnostico": dict(num="13", title="Diagnóstico: techo y guardas", group="proy",
                      desc="Techo teórico 90%, taxonomía de las 20 muertes del experto, pipeline local con Ollama, guardas 80→87→89% y la demo grabada del pipeline completo (ep15).",
                      badge=("Fase 0+1 · 89%", "green")),
    "14-comparativa-solucion-vs-competencia": dict(num="14", title="Nosotros vs. H-051", group="proy",
                      desc="Nuestra versión del problema ganador de 2025: comparación exclusiva RL_STEM++ vs. H-051 (RL_STEM), mismo entorno y baseline, con números, rúbrica y límites.",
                      badge=("H-051 · mismo problema", "amber")),
    "15-copiloto-conversacional": dict(num="15", title="Copiloto conversacional", group="proy",
                       desc="Interfaz de chat sobre el bucle de corrección: 6 herramientas, Ollama local qwen3-vl:8b, rónchigram en vivo y los límites honestos (el estado lo da el twin, no la imagen).",
                       badge=("Fase 1 · demo", "teal")),
    "16-del-microscopio-al-modelo": dict(num="16", title="Del microscopio al modelo", group="inv",
                       desc="Investigación del grupo: cómo se aplica ML a imágenes de microscopía en 4 réplicas de proyectos 2025 sobre datos reales (AFM-SPARK, NanORange sin Gemini, denoising STEM y DINOv2/MASK-ViT).",
                       badge=("Investigación del equipo", "blue")),
    "17-enlaces-de-interes": dict(num="17", title="Enlaces de interés", group="inv",
                       desc="Sub-sección de enlaces sugeridos por el equipo: curso myScope de microscopía, playlist de image processing con Python, Veritasium sobre límites de zoom, la charla del NanORange original y la sesión de Perplexity con retos, métricas y composición del equipo.",
                       badge=("Aportados por el equipo", "teal")),
    "01-competicion": dict(num="01", title="La competición", group="inv",
                      desc="Fechas, reglas, premios y rúbrica; áreas oficiales, clasificación práctica de retos y evidencia del Miro 2025.",
                      badge=("Actualizado 2-dic", "teal")),
    "02-ganadores-2024-2025": dict(num="02", title="Ganadores 2024-2025", group="inv",
                      desc="Proyectos ganadores de ambas ediciones, con repositorios y acceso al Miro público de 2025.",
                      badge=("Investigación", "teal")),
    "03-analisis-proyectos": dict(num="03", title="Análisis del podio 2025", group="inv",
                      desc="Análisis técnico profundo de los 4 proyectos del podio de 2025.",
                      badge=("Investigación", "teal")),
    "04-patrones-y-estrategia": dict(num="04", title="Patrones y estrategia", group="inv",
                      desc="Patrones emergentes, qué premia el jurado, implicaciones estratégicas e ideas de proyecto.",
                      badge=("Investigación", "teal")),
    "05-recursos-y-preparacion": dict(num="05", title="Recursos y preparación", group="inv",
                      desc="Digital twins, datasets, curso exprés de microscopía para devs y plan de preparación.",
                      badge=("Investigación", "teal")),
    "06-questions-slack": dict(num="06", title="Cuestionario Slack", group="inv",
                      desc="Preguntas para los organizadores (en inglés) y preguntas abiertas de la competición.",
                      badge=("EN", "blue")),
    "07-auditoria-sindy-rl-stem": dict(num="07", title="Auditoría SINDy a RL_STEM", group="aud",
                      desc="Cadena SINDy restaurada del historial git, bug de signo en el twin (peor que persistencia), reproducción a 1e-8.",
                      badge=("Auditoría", "amber")),
    "08-fase3-agentes": dict(num="08", title="Benchmark de agentes", group="proy",
                      desc="Harness con seeds fijos, twin bit a bit, rónchigram, agentes LLM/VLM/híbridos y ablations.",
                      badge=("Resultados 95%", "green")),
    "09-plantilla-entrega": dict(num="09", title="Plantilla de entrega", group="proy",
                      desc="Storyboard del video de 2 min, estructura del doc de 2 páginas y mapeo a la rúbrica.",
                      badge=("Entrega", "red")),
    "18-tem-view-proyecto": dict(num="18", title="TEM-view: el microscopio interactivo", group="temview",
                      desc="El simulador físico de TEM en el navegador: qué contiene, cómo lo integramos a la web del equipo (i18n ES, narración, despliegue) y qué pasa con su licencia.",
                      badge=("Proyecto hermano", "teal")),
    "19-tem-view-python": dict(num="19", title="TEM-view: Python por dentro", group="temview",
                      desc="Tres mecanismos de Python: Pyodide (WASM) dentro de la pestaña, puente abTEM en localhost y temview-py con tres transportes. Incluye la lección del despliegue.",
                      badge=("Arquitectura", "teal")),
    "20-tem-view-realismo": dict(num="20", title="TEM-view: ¿cuánta física hay?", group="temview",
                      desc="Qué calcula de verdad, qué simplifica y cómo lo declara (etiquetas literature/trend/calibrated, toggle edu/real, validación abTEM). Evaluación como entrenador práctico.",
                      badge=("Análisis", "teal")),
    "21-tem-view-telemetria": dict(num="21", title="TEM-view: telemetría anónima y dataset", group="temview",
                      desc="Los dos sistemas de recolección (métricas de uso y sesiones de alineación), el doble consentimiento, el validador que anonimiza, el dataset rmsreis/tem-view-alignment y por qué nos importa.",
                      badge=("Datos + ética", "teal")),
    "22-reto-dosis-crio": dict(num="22", title="Reto: dosis mínima, resolución máxima", group="temview",
                      desc="El reto elegido para el hackathon: la criomicroscopía como problema de decisión (dosis vs daño vs promediado), TEM-view como banco experimental verificado y el plan de 5 fases.",
                      badge=("Reto elegido", "teal")),
    "23-sintesis-investigacion-llm": dict(num="23", title="Síntesis multi-LLM", group="hack3",
                      desc="Matriz de ~50 pitches de 6 LLMs, clústeres de convergencia 5/6 y ranking de consenso: MCP-Bench/TEM-view, denoising FRC, tuning RL/BO, adquisición activa y unmixing UQ.",
                      badge=("Hackathon 3", "teal")),
    "24-retos-probables-sponsors": dict(num="24", title="Retos probables por sponsor", group="hack3",
                      desc="12 retos deducidos de las categorías de premio y del pool 2025, con probabilidad, clúster y ventaja nuestra.",
                      badge=("Hackathon 3", "teal")),
    "25-edmore-analisis-retos": dict(num="25", title="EDMORE: la app oficial", group="hack3",
                      desc="Inventario de la app oficial (TEM/SEM, MCP, AutoScript/SmartSEM, ground truth, reto 2.4), cobertura de los 12 retos y plan de preparación.",
                      badge=("EDMORE", "green")),
    "26-reto-2.4-ingenieria-inversa-columna": dict(num="26", title="Reto 2.4: ingeniería inversa", group="hack3",
                      desc="Reto oficial (MLM3_Challenges): columna TEM as-built, 18/33/52 parámetros, CRB, scoring 0,6/0,4 y estado medido de nuestra solución: score 0,569 con mediana de miembros, corrección del sobre-disparo y auditoría de cumplimiento.",
                      badge=("Reto oficial · estado medido", "green")),
    "27-reto-sem-3d-surface": dict(num="27", title="Reto: superficies 3-D en SEM", group="hack3",
                      desc="Descripción detallada del reto sem_3d_surface (MLM3): S2 imagen a foco total + mapa de alturas y S3 modelo 3-D desde tilt series, su scoring, el gemelo SEM y nuestro agente con resultados medidos (0,108-0,151 en S2-a, 0,304 en S2-b) y la matriz de modelos con criterio de selección.",
                      badge=("Reto MLM3 · S2 + S3", "green")),
    "28-investigacion-reto-sem-3d": dict(num="28", title="Investigación externa: 6 agentes evaluados", group="hack3",
                      desc="Pedimos a 6 LLMs que investigaran cómo resolver el reto: 15 citas verificadas contra arXiv/DOI/GitHub, 2 atribuciones erróneas, el consenso sobre aBSD y NFH-SEM, por qué el RMS es el 90 % del score y qué pasó al ejecutar el plan por fases.",
                      badge=("Investigación · auditada", "amber")),
    "29-analisis-factibilidad-retos-oficiales-2026": dict(num="29", title="Inventario y factibilidad de los 62 retos", group="hack3",
                      desc="Post-reveal del tablero: matriz de factibilidad de los 62 retos oficiales, auditoría de cumplimiento y licencias, gates de decisión y recomendación ajustada al riesgo entre 3.25, 3.8 y 3.23.",
                      badge=("62 retos · factibilidad", "blue")),
    "30-auditoria-reto-3-8-sem-3d-surface": dict(num="30", title="Auditoría: compatibilidad con el reto 3.8", group="hack3",
                      desc="Contraste ejecutable entre el contrato oficial align(tem, task) y el kit SEM: veredicto no compatible, tabla PASS/FAIL, auditoría del estado oculto y criterios de aceptación.",
                      badge=("Auditoría de cumplimiento", "amber")),
    "31-estado-solucion-sem-3d-surface": dict(num="31", title="Estado actual de la solución SEM 3-D", group="hack3",
                      desc="Informe para la reunión del equipo: scores de producción por tarea, semáforo de madurez, bloqueos de cumplimiento y reproducibilidad, plan recomendado y guion de cinco minutos.",
                      badge=("Estado · reunión de equipo", "green")),
    "32-reto-1-18-atomos-confiables": dict(num="32", title="Reto 1.18: confiar en los átomos", group="hack3",
                      desc="Reto principal elegido: auditoría raw/enhanced de columnas atómicas, ranking de fallo aprendido en validación sintética, resultados completos y límites de la transferencia experimental.",
                      badge=("Reto principal · 1.18", "green")),
}
ORDER = ["README",
         "00-conceptos-microscopia",
         "10-glosario-acronimos",
         "01-competicion", "02-ganadores-2024-2025", "03-analisis-proyectos",
         "04-patrones-y-estrategia", "05-recursos-y-preparacion",
         "06-questions-slack", "11-vanguardia-digital-twins-2026",
         "07-auditoria-sindy-rl-stem",
         "08-fase3-agentes", "09-plantilla-entrega",
         "12-el-problema-exacto", "13-lecciones-diagnostico",
         "14-comparativa-solucion-vs-competencia",
         "15-copiloto-conversacional",
         "16-del-microscopio-al-modelo",
         "18-tem-view-proyecto", "19-tem-view-python", "20-tem-view-realismo",
         "21-tem-view-telemetria", "22-reto-dosis-crio",
         "17-enlaces-de-interes",
         "23-sintesis-investigacion-llm", "24-retos-probables-sponsors",
         "25-edmore-analisis-retos", "26-reto-2.4-ingenieria-inversa-columna",
         "27-reto-sem-3d-surface", "28-investigacion-reto-sem-3d",
         "29-analisis-factibilidad-retos-oficiales-2026",
         "30-auditoria-reto-3-8-sem-3d-surface",
         "31-estado-solucion-sem-3d-surface",
         "32-reto-1-18-atomos-confiables"]

GROUPS = [
    ("Portada", ["README"]),
    ("Curso", ["00-conceptos-microscopia", "10-glosario-acronimos"]),
    ("Investigación", ["01-competicion", "02-ganadores-2024-2025",
                       "03-analisis-proyectos", "04-patrones-y-estrategia",
                       "05-recursos-y-preparacion", "06-questions-slack",
                       "11-vanguardia-digital-twins-2026",
                       "16-del-microscopio-al-modelo",
                       "17-enlaces-de-interes"]),
    ("RL_STEM++", ["07-auditoria-sindy-rl-stem", "08-fase3-agentes",
                   "09-plantilla-entrega", "12-el-problema-exacto",
                   "13-lecciones-diagnostico",
                   "14-comparativa-solucion-vs-competencia",
                   "15-copiloto-conversacional"]),
    ("TEM-view", ["18-tem-view-proyecto", "19-tem-view-python",
                  "20-tem-view-realismo", "21-tem-view-telemetria",
                  "22-reto-dosis-crio"]),
    ("Hackathon 3", ["32-reto-1-18-atomos-confiables",
                     "31-estado-solucion-sem-3d-surface",
                     "27-reto-sem-3d-surface",
                     "28-investigacion-reto-sem-3d",
                     "29-analisis-factibilidad-retos-oficiales-2026",
                     "30-auditoria-reto-3-8-sem-3d-surface",
                     "26-reto-2.4-ingenieria-inversa-columna",
                     "25-edmore-analisis-retos",
                     "24-retos-probables-sponsors",
                     "23-sintesis-investigacion-llm"]),
]

FAVICON = ("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' "
           "viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' "
           "fill='%230d9488'/%3E%3Ctext x='16' y='22' font-size='16' "
           "font-family='monospace' font-weight='bold' fill='white' "
           "text-anchor='middle'%3ER%2C%3C/text%3E%3C/svg%3E")


# ---------------------------------------------------------------- helpers
def slug_title(md_text: str) -> str:
    for line in md_text.splitlines():
        if line.startswith("# "):
            return line[2:].strip()
    return "Documentación"


def strip_md(md_text: str) -> str:
    """Texto plano aproximado para el índice de búsqueda."""
    t = re.sub(r"```.*?```", " ", md_text, flags=re.S)
    t = re.sub(r"`([^`]*)`", r"\1", t)
    t = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", t)
    t = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", t)
    t = re.sub(r"^[#>\-*]+ ", " ", t, flags=re.M)
    t = re.sub(r"[*_]{1,2}([^*_]+)[*_]{1,2}", r"\1", t)
    t = re.sub(r"\|", " ", t)
    t = re.sub(r"\s+", " ", t)
    return t.strip()


def rewrite_links(md_text: str) -> str:
    """Enlaces entre docs .md → .html (README.md → index.html)."""
    def rep(m):
        target = m.group(1)
        if target.endswith("README.md"):
            return "](index.html)"
        if target.endswith(".md"):
            return "](%s.html)" % target[:-3]
        return m.group(0)
    return re.sub(r"\]\(([^)\s]+\.md)(#[^)]*)?\)", rep, md_text)


def page_head(title: str, base: str, desc: str = "") -> str:
    d = f'<meta name="description" content="{html_mod.escape(desc)}">' if desc else ""
    return f"""<!DOCTYPE html>
<html lang="es" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html_mod.escape(title)}</title>
{d}
<link rel="icon" href="{FAVICON}">
<link rel="stylesheet" href="{base}assets/style.css?v={CSS_VER}">
<script>(function(){{try{{var t=localStorage.getItem('theme');if(!t)t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.setAttribute('data-theme',t);}}catch(e){{}}}})();</script>
</head>
<body>
<script>window.__BASE__={json.dumps(base)};</script>
"""


def topbar(base: str) -> str:
    # Sin atajo 🧬: «🎬 Demo interactiva» ya lleva a demo.html, que es donde
    # vive la sección #anatomia (un botón extra en cada página era redundante).
    return f"""<header class="topbar">
  <button class="icon-btn hamburger" id="hamburger" aria-label="Menú">☰</button>
  <a class="brand" href="{base}index.html">
    <span class="logo">R</span>
    <span>RL_STEM<span style="color:var(--accent)">++</span> <span class="sub">· documentación</span></span>
  </a>
  <span class="spacer"></span>
  <a class="icon-btn" href="{base}demo.html" title="Reproductor interactivo del episodio 15">🎬 <span class="label">Demo interactiva</span></a>
  <a class="icon-btn" href="{base}temview/" title="TEM-view: microscopio electrónico interactivo (ES/EN)">🔬 <span class="label">Microscopio TEM</span></a>
  <button class="icon-btn search-btn" id="search-button">
    🔍 <span class="label">Buscar en la documentación</span> <kbd>Ctrl K</kbd>
  </button>
  <button class="icon-btn" id="theme-toggle" aria-label="Cambiar tema">🌙</button>
</header>
<div class="sidebar-backdrop"></div>
"""


def sidebar(base: str, current: str) -> str:
    out = ['<nav class="sidebar">']
    for gname, keys in GROUPS:
        out.append(f'<div class="group">{gname}</div>')
        for k in keys:
            m = META[k]
            href = (base + "docs/index.html") if k == "README" \
                else (base + "docs/" + k + ".html")
            cls = ' class="active"' if current == k else ""
            num = m["num"] or "⌂"
            out.append(f'<a href="{href}"{cls}><span class="num">{num}</span>'
                       f'<span>{m["title"]}</span></a>')
    out.append("</nav>")
    return "\n".join(out)


def toc_html_for(body: str) -> str:
    heads = re.findall(r'<h([23]) id="([^"]+)">(.*?)</h\1>', body, flags=re.S)
    if not heads:
        return ""
    out = ['<aside class="toc"><div class="toc-title">En esta página</div>']
    for lvl, hid, text in heads:
        clean = re.sub(r"<[^>]+>", "", text)
        out.append(f'<a class="lvl{lvl}" href="#{hid}">{clean}</a>')
    out.append("</aside>")
    return "\n".join(out)


def pager(base: str, key: str) -> str:
    idx = ORDER.index(key)
    out = ['<nav class="pager">']
    if idx > 0:
        prev = ORDER[idx - 1]
        href = base + ("docs/index.html" if prev == "README" else f"docs/{prev}.html")
        out.append(f'<a href="{href}"><span class="dir">← Anterior</span><br>'
                   f'<span class="ttl">{META[prev]["title"]}</span></a>')
    else:
        out.append("<span></span>")
    if idx < len(ORDER) - 1:
        nxt = ORDER[idx + 1]
        out.append(f'<a class="next" href="{base}docs/{nxt}.html">'
                   f'<span class="dir">Siguiente →</span><br>'
                   f'<span class="ttl">{META[nxt]["title"]}</span></a>')
    out.append("</nav>")
    return "\n".join(out)


MOD = markdown.Markdown(extensions=["tables", "fenced_code", "toc", "sane_lists"])


def convert(md_text: str) -> tuple[str, str]:
    """md → (html, toc_extra) con ids de ancla y tablas con scroll horizontal."""
    MOD.reset()
    body = MOD.convert(rewrite_links(md_text))
    # tablas anchas (p. ej. la comparativa de 6 columnas de docs/14): en vez de
    # cortarlas contra el borde del contenedor, se envuelven para scroll horizontal
    body = re.sub(r"(<table>.*?</table>)",
                  r'<div class="table-wrap">\1</div>', body, flags=re.S)
    return body, ""


# ---------------------------------------------------------------- páginas
def build_doc_page(key: str, md_text: str, base: str) -> tuple[str, dict]:
    meta = META[key]
    title_h1 = slug_title(md_text)
    body, _ = convert(md_text)
    heads = [re.sub(r"<[^>]+>", "", h)
             for h in re.findall(r'<h[23] id="[^"]+">(.*?)</h[23]>', body, flags=re.S)]
    toc = toc_html_for(body)
    full_title = (f"{meta['num']} · {meta['title']} — RL_STEM++"
                  if meta["num"] else f"{meta['title']} — RL_STEM++")
    badge = meta.get("badge")
    badge_html = (f'<span class="badge {badge[1]}">{badge[0]}</span>' if badge else "")

    page = page_head(full_title, base, meta["desc"])
    page += topbar(base)
    page += '<div class="layout">\n'
    page += sidebar(base, key) + "\n"
    page += '<div class="main"><article class="prose">\n'
    page += (f'<div class="doc-meta">{badge_html}'
             f'<span>docs/{key}.md</span><span>·</span>'
             f'<span>ML for Microscopy Hackathon 3</span></div>\n')
    page += body + "\n"
    page += pager(base, key) + "\n"
    page += "</article>\n"
    if toc:
        page += toc + "\n"
    page += "</div></div>\n"
    page += search_modal()
    page += (f'<script src="{base}assets/glossary.js"></script>\n'
             f'<script src="{base}assets/app.js"></script>\n</body>\n</html>\n')
    return page, dict(url=("docs/index.html" if key == "README" else f"docs/{key}.html"),
                      title=title_h1, crumb=meta["title"],
                      heads=heads, body=strip_md(md_text)[:2500])


def search_modal() -> str:
    return """<div class="search-overlay" id="search-overlay">
  <div class="search-panel">
    <input id="search-input" type="search" placeholder="Buscar conceptos, resultados, comandos…" autocomplete="off">
    <div class="search-results" id="search-results"></div>
    <div class="search-hint"><span><kbd>↵</kbd> abrir</span><span><kbd>↑</kbd><kbd>↓</kbd> navegar</span><span><kbd>Esc</kbd> cerrar</span></div>
  </div>
</div>
"""


def build_index(entries_meta: list) -> str:
    """Portada: hero + estadísticas + tarjetas de los docs + banda de resultados."""
    base = ""
    cards = []
    for key in ORDER[1:]:
        m = META[key]
        badge = m.get("badge")
        badge_html = (f'<span class="badge {badge[1]}">{badge[0]}</span>' if badge else "")
        cards.append(f"""<a class="card" href="docs/{key}.html">
  {badge_html}
  <span class="num">{m['num']}</span>
  <h3>{m['title']}</h3>
  <p>{m['desc']}</p>
</a>""")

    page = page_head("RL_STEM++ · Documentación — ML for Microscopy Hackathon 3", base,
                     "Documentación en español del proyecto RL_STEM++: competición, "
                     "auditoría a RL_STEM y benchmark de agentes LLM/VLM.")
    page += topbar(base)
    page += '<div class="layout">\n'
    page += sidebar(base, "portada") + "\n"
    page += '<div style="flex:1;min-width:0">\n'

    page += """
<section class="hero">
  <span class="kicker">🔬 ML for Microscopy Hackathon 3 · 15-17 dic 2026</span>
  <h1>Entender y <span class="grad">superar a RL_STEM</span>,<br>un concepto a la vez</h1>
  <p class="sub">Documentación completa del proyecto de práctica: de las reglas de la
  competición y el análisis del podio 2025, a la auditoría técnica del ganador y el
  benchmark de nuestro sistema de agentes con observación física. Todo en español,
  todo open-source.</p>
</section>

<div class="scoreboard">
  <div class="stat"><div class="v bad">1%</div><div class="k">PPO de RL_STEM (5M pasos)</div><div class="n">éxito sobre 100 episodios</div></div>
  <div class="stat"><div class="v bad">0%</div><div class="k">LLM / VLM puros</div><div class="n">ni con interlock de seguridad</div></div>
  <div class="stat"><div class="v good">95%</div><div class="k">Híbrido VLM + twin</div><div class="n">con rónchigram como observación</div></div>
  <div class="stat"><div class="v">0.00e+00</div><div class="k">Twin digital validado</div><div class="n">error máximo vs env (bit a bit)</div></div>
</div>
"""
    page += """
<a href="demo.html" style="display:block;margin:20px 0 28px;padding:18px 22px;border:1px solid var(--border);border-left:4px solid var(--accent);border-radius:12px;text-decoration:none;background:var(--bg-soft,rgba(13,148,136,.06))">
  <div style="font-size:1.05rem;font-weight:700">🎬 Demo interactiva del pipeline · episodio 15</div>
  <div style="opacity:.85;margin-top:4px">El mismo dashboard del video, pero navegable paso a paso:
  rónchigram → orden del VLM → predicción del twin → vetos de las guardas → meta.
  Play/pausa, scrubbing, velocidad y salto directo a rescates, vetos y escapes S3↔C3.
  <strong>169 pasos de datos reales</strong>, sin simulación en el navegador.</div>
</a>
<a href="temview/" style="display:block;margin:20px 0 28px;padding:18px 22px;border:1px solid var(--border);border-left:4px solid var(--accent);border-radius:12px;text-decoration:none;background:var(--bg-soft,rgba(13,148,136,.06))">
  <div style="font-size:1.05rem;font-weight:700">🔬 Microscopio TEM interactivo · TEM-view</div>
  <div style="opacity:.85;margin-top:4px">Conduce un microscopio electrónico en el navegador:
  16 modos (TEM, STEM, 4D-STEM, difracción, EELS, EDS, Lorentz…), simulación física en vivo,
  narración en español y escenarios históricos (Ruska 1933, scanning 1938–2002).
  <strong>Todo estático</strong>: sin servidor, en español e inglés.</div>
"""
    n_docs = len(ORDER) - 1   # sin la portada
    page += f'<div class="section-title">Documentación · {n_docs} documentos</div>\n'
    page += '<div class="cards">\n' + "\n".join(cards) + "\n</div>\n"

    page += """
<div class="band"><div class="band-inner">
  <div>
    <h2>Resultados del benchmark</h2>
    <p>El baseline del ganador <strong>no resuelve la tarea con su propia
    configuración</strong> (0-1%). El LLM solo tampoco converge. Nuestro sistema
    híbrido — que <em>ve</em> el rónchigram real — alcanza <strong>95%</strong>
    sobre 20 episodios con semillas fijas (IC 95%: 76-99%).</p>
    <pre><code># baselines locales (9 segundos)
python evaluate_agents.py --agents random,expert,ppo1m,ppo5m --n 100

# agentes LLM/VLM (endpoint OpenAI-compatible)
python evaluate_agents.py --agents llm,vlm,hybrid,hybrid-vlm --n-llm 20</code></pre>
    <p style="margin-top:14px">→ Detalle y ablations en
    <a href="docs/08-fase3-agentes.html">08 · Benchmark de agentes</a></p>
  </div>
  <div>
    <img src="assets/figs/success_rates.png" alt="Tasa de éxito por agente con IC 95% de Wilson">
    <div class="cap">Tasa de éxito por agente · IC 95% de Wilson</div>
  </div>
</div></div>
"""

    page += f"""<footer class="site">
  <span>Generado desde <code>docs/</code> con <code>web/build.py</code> · sin dependencias de ejecución · <strong>Equipo Tiksi</strong> <span style="opacity:.75">(quechua: base, origen, fundamento)</span></span>
  <span>ML for Microscopy Hackathon 3 · diciembre 2026</span>
</footer>
</div></div>
"""
    page += search_modal()
    page += ('<script src="assets/glossary.js"></script>\n'
             '<script src="assets/app.js"></script>\n</body>\n</html>\n')
    return page


# ---------------------------------------------------------------- demo web
def sync_demo_assets() -> None:
    """Assets del reproductor interactivo (web/demo.html).

    Copia la traza real del episodio (beat_rl_stem/demo_episode.py) como un
    .js con `window.DEMO_TRACE` — así la página funciona también con file://,
    sin fetch ni servidor — y los rónchigrams de cada paso.
    """
    trace = DEMO_SRC / f"trace_ep{DEMO_EP}.json"
    frames = DEMO_SRC / f"frames_ep{DEMO_EP}"
    if not trace.exists() or not frames.exists():
        print(f"  (sin demo ep{DEMO_EP}: se omite assets/demo)")
        return
    dst = ASSETS / "demo"
    (dst / "frames").mkdir(parents=True, exist_ok=True)
    data = json.loads(trace.read_text(encoding="utf-8"))
    (dst / "trace.js").write_text(
        "window.DEMO_TRACE=" + json.dumps(data, ensure_ascii=False) + ";\n",
        encoding="utf-8")
    n = 0
    for png in sorted(frames.glob("t*.png")):
        shutil.copy2(png, dst / "frames" / png.name)
        n += 1
    print(f"  assets/demo/  (traza ep{DEMO_EP} + {n} rónchigrams)")


# ---------------------------------------------------------------- main
def main() -> None:
    ASSETS.mkdir(parents=True, exist_ok=True)
    (OUT / "docs").mkdir(exist_ok=True)

    # assets del reproductor interactivo de la demo
    sync_demo_assets()

    # figuras del benchmark
    figs_dst = ASSETS / "figs"
    figs_dst.mkdir(exist_ok=True)
    for name in ("success_rates.png", "final_max_deviation.png"):
        src = FIGS_SRC / name
        if src.exists():
            shutil.copy2(src, figs_dst / name)

    # PDFs sueltos de docs/ → web/docs/assets/pdf/ (descargas enlazadas desde md)
    pdfs_dst = OUT / "docs" / "assets" / "pdf"
    pdfs_dst.mkdir(parents=True, exist_ok=True)
    for pdf in sorted(DOCS.glob("*.pdf")):
        shutil.copy2(pdf, pdfs_dst / pdf.name)
        print(f"  docs/assets/pdf/{pdf.name} ({pdf.stat().st_size // 1024} KB)")

    # assets de los documentos (docs/assets → web/docs/assets, espejo para que
    # las rutas relativas "assets/..." funcionen igual en el repo y en el sitio)
    doc_assets = DOCS / "assets"
    if doc_assets.exists():
        shutil.copytree(doc_assets, OUT / "docs" / "assets", dirs_exist_ok=True)
        print("  docs/assets/ (espejo)")

    entries = []
    for key in ORDER:
        md_path = DOCS / (key + ".md")
        md_text = md_path.read_text(encoding="utf-8")
        base = "../"   # las páginas de docs viven en web/docs/
        page, entry = build_doc_page(key, md_text, base)
        out_name = "index.html" if key == "README" else key + ".html"
        (OUT / "docs" / out_name).write_text(page, encoding="utf-8")
        entries.append(entry)
        print(f"  docs/{out_name}  ({len(page)//1024} KB)  ← {md_path.name}")

    # portada
    (OUT / "index.html").write_text(build_index(entries), encoding="utf-8")
    print("  index.html")

    # índice de búsqueda
    idx = [dict(url=e["url"], title=e["title"], crumb=e["crumb"],
                heads=e["heads"], body=e["body"]) for e in entries]
    (ASSETS / "search-index.js").write_text(
        "window.__SEARCH_INDEX__=" + json.dumps(idx, ensure_ascii=False) + ";\n",
        encoding="utf-8")
    print(f"  assets/search-index.js ({(ASSETS / 'search-index.js').stat().st_size // 1024} KB)")
    print("Listo → web/index.html")


if __name__ == "__main__":
    main()
