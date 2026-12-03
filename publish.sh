#!/usr/bin/env bash
# Publica web/ en GitHub Pages → https://fznumber.github.io/rl-stem-web/
#
# Uso:
#   ./publish.sh            # rebuild desde docs/ + sync + push
#   ./publish.sh --no-build # solo sync + push (si ya ejecutaste build.py)
#
# El clon de trabajo es ../.site-repo (repo público fznumber/rl-stem-web).
set -euo pipefail
cd "$(dirname "$0")"                       # → web/

if [ "${1:-}" != "--no-build" ]; then
  ../.venv/bin/python build.py             # regenera docs/*.html, index.html, índice de búsqueda
fi

REPO="../.site-repo"
rsync -a --delete \
      --exclude='__pycache__' --exclude='*.pyc' \
      --exclude='.git' --exclude='.nojekyll' \
      --exclude='copilot.html' --exclude='assets/copilot.css' --exclude='assets/copilot.js' \
      ./ "$REPO"/
touch "$REPO/.nojekyll"                    # sin Jekyll: GitHub sirve los archivos tal cual
# el copiloto solo funciona en local (servidor + Ollama): fuera del sitio publicado
# (rsync --exclude no borra copias ya subidas → rm explícito)
rm -f "$REPO/copilot.html" "$REPO/assets/copilot.css" "$REPO/assets/copilot.js"

# TEM-view (microscopio interactivo, enlazado desde la topbar) → temview/
# Se publica desde el árbol de trabajo (sin commit previo). tools/ SÍ viaja:
# el IDE de Python de la página hace fetch de tools/temview-py/, y main.js de
# tools/insitu/sessions y tools/hpc/run_job.py. Solo se excluye lo pesado y
# no runtime: el repo git, el servidor MCP del agente (30M) y cachés.
rsync -a --delete \
      --exclude='/.git' --exclude='/tools/temview-mcp' \
      --exclude='__pycache__' --exclude='*.pyc' --exclude='*.egg-info' \
      ../TEM-view/ "$REPO/temview/"

cd "$REPO"
git add -A
if git diff --cached --quiet; then
  echo "Sin cambios que publicar."
  exit 0
fi
git -c user.name="fznumber" \
    -c user.email="fznumber@users.noreply.github.com" \
    commit -qm "Actualización $(date '+%Y-%m-%d %H:%M')"
git push
echo
echo "Publicado → https://fznumber.github.io/rl-stem-web/"
echo "GitHub tarda ~30-60 s en el build (Actions → Pages)."
