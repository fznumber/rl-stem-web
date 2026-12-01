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
