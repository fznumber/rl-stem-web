# web/ — sitio estático de la documentación

Página web **HTML/CSS/JS a medida** (sin frameworks, sin dependencias de ejecución)
que presenta los documentos `docs/00..14` y su índice con:

- portada con métricas clave del benchmark y tarjetas de cada documento
- menú lateral agrupado + índice de anclas por página (scrollspy)
- buscador universal **Ctrl+K** (índice generado en `assets/search-index.js`)
- tema claro/oscuro con persistencia (`localStorage`, respeta `prefers-color-scheme`)
- navegación previo/siguiente, tablas responsivas sin desbordamiento, botón "copiar" en código
- responsive (menú hamburguesa ≤980 px) e impresión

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

## Reconstruir tras editar `docs/*.md`

```bash
cd web
../.venv/bin/python build.py     # regenera docs/*.html, index.html y el índice de búsqueda
```

| Archivo | Rol |
|---|---|
| `build.py` | conversor md → HTML con la plantilla propia (sidebar, TOC, pager, buscador) |
| `assets/style.css` | diseño completo (variables de tema, landing, docs, modal) |
| `assets/app.js` | tema, menú móvil, scrollspy, buscador, copiar código |
| `assets/search-index.js` | generado: entradas {url, title, crumb, heads, body} |
| `assets/figs/` | figuras del benchmark copiadas de `beat_rl_stem/figures/` |
| `demo.html` | reproductor puro de la traza grabada (ep15), sin chat; al pie, **Anatomía de un paso** (`#anatomia`: las 8 fases de cada uno de los 169) |
| `copilot.html` | demo + panel COPILOTO (requiere `copilot_server.py`); comparte la sección `#anatomia` |
| `assets/demo.css` · `assets/demo.js` | motor compartido (estilos, gráficos, `loadTrace`) |
| `assets/copilot.css` · `assets/copilot.js` | estilos y lógica del chat (sólo `copilot.html`) |
| `assets/demo/` | traza ep15 (`trace.js`) + frames, sincronizados por `build.py` |

Todo el contenido sale de `docs/`; el sitio no tiene copias de texto: edita el
markdown y reconstruye.
