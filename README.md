# web/ — sitio estático de la documentación

Página web **HTML/CSS/JS a medida** (sin frameworks, sin dependencias de ejecución)
que presenta los 33 documentos `docs/00..32` y su índice con:

- portada con métricas clave del benchmark y tarjetas de cada documento
- menú lateral agrupado + índice de anclas por página (scrollspy)
- buscador universal **Ctrl+K** (índice generado en `assets/search-index.js`)
- tema claro/oscuro con persistencia (`localStorage`, respeta `prefers-color-scheme`)
- navegación previo/siguiente, tablas responsivas sin desbordamiento, botón "copiar" en código
- presentación navegable **🧠 ¿Qué es un LLM?** (`slides.html`, 14 diapositivas, ←/→, pantalla completa)
- responsive (menú hamburguesa ≤980 px) e impresión
- entrega descargable del reto 1.18: PDF de 2 páginas, MP4 de 110,8 s y SRT
  enlazados desde el documento 32

**Publicado en:** <https://fznumber.github.io/rl-stem-web/> — ver
[§ Publicar](#publicar) (`./publish.sh`).

## Uso

```bash
# abrir directamente (file:// funciona: el índice se carga como <script>)
xdg-open web/index.html

# o servirlo en local
cd web && python3 -m http.server 8765   # → http://127.0.0.1:8765/

# copiloto conversacional (panel COPILOTO de copilot.html) — ver docs/15
cd beat_rl_stem
OPENAI_BASE_URL=http://localhost:11434/v1 OPENAI_API_KEY=ollama \
  ../.venv/bin/python copilot_server.py --port 8766   # → http://127.0.0.1:8766/copilot.html
```

El servidor del copiloto sirve `web/` **y** expone `/api/chat`, `/api/action` y
`/api/state`, así que en vez de `http.server` basta con él. Sin servidor,
`demo.html` (reproductor puro) y `copilot.html` (con el chat) funcionan igual en
modo *traza grabada* (ep15).

> **El copiloto no se publica**: `copilot.html` necesita el servidor local +
> Ollama, así que `publish.sh` lo excluye del sitio (devuelve **404** online).
> En la web solo queda su documentación en `docs/15`.

## Reconstruir tras editar `docs/*.md`

```bash
cd web
../.venv/bin/python build.py     # regenera docs/*.html, index.html y el índice de búsqueda
```

| Archivo | Rol |
|---|---|
| `build.py` | conversor md → HTML con la plantilla propia (sidebar, TOC, pager, buscador); copia también `docs/assets/` (espejo) y los PDFs → `docs/assets/pdf/` |
| `publish.sh` | publica en GitHub Pages: build + rsync a `../.site-repo` + commit + push (ver § Publicar) |
| `assets/style.css` | diseño completo (variables de tema, landing, docs, modal) |
| `assets/app.js` | tema, menú móvil, scrollspy, buscador, copiar código |
| `assets/search-index.js` | generado: entradas {url, title, crumb, heads, body} |
| `assets/figs/` | figuras del benchmark copiadas de `beat_rl_stem/figures/` |
| `demo.html` | reproductor puro de la traza grabada (ep15), sin chat; al pie, **Anatomía de un paso** (`#anatomia`: las 8 fases de cada uno de los 169). Se llega desde **🎬 Demo interactiva** en la barra superior (el atajo 🧬 se retiró por redundante) |
| `slides.html` | presentación **🧠 ¿Qué es un LLM? — origen y funcionamiento** (14 diapositivas, ~12 min): teclado ←/→/espacio, puntos para saltar, `F` fullscreen, tema claro/oscuro, swipe táctil, imprimible. Enlace en la barra superior y banner en la portada |
| `assets/slides.css` · `assets/slides.js` | estilos (paleta del sitio) y motor de navegación del deck |
| `copilot.html` | demo + panel COPILOTO (requiere `copilot_server.py`); comparte la sección `#anatomia`. **No se publica** (excluido por `publish.sh`) |
| `assets/demo.css` · `assets/demo.js` | motor compartido (estilos, gráficos, `loadTrace`) |
| `assets/copilot.css` · `assets/copilot.js` | estilos y lógica del chat (sólo `copilot.html`, no publicados) |
| `assets/demo/` | traza ep15 (`trace.js`) + frames, sincronizados por `build.py` |

## Publicar

```bash
cd web
./publish.sh            # build + sync + commit + push
./publish.sh --no-build # solo sync + push (si ya corriste build.py)
```

- **Destino**: repo público [`fznumber/rl-stem-web`](https://github.com/fznumber/rl-stem-web)
  → sitio **<https://fznumber.github.io/rl-stem-web/>**; GitHub Actions tarda ~30–60 s.
- **Fuente de verdad**: `docs/*.md` → `build.py` → HTML. El clon de trabajo es
  `../.site-repo/` (ignorado por `.gitignore`): allí vive el git del sitio; el repo
  publicado no contiene copias de texto, solo el HTML generado.
- **Assets**: `build.py` espeja `docs/assets/` y copia los PDFs sueltos de `docs/`
  a `docs/assets/pdf/`. Las figuras extraídas del PDF del doc 16 están en
  `docs/assets/pdf/figs/` (16 PNG · 5,4 MB, insertadas con `loading="lazy"`).
- **Exclusiones**: `copilot.html` + `assets/copilot.{css,js}` (404 online, sólo local)
  y `__pycache__`/`.git`.

Todo el contenido sale de `docs/`; el sitio no tiene copias de texto: edita el
markdown y reconstruye.
