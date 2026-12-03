#!/usr/bin/env python3
# Generates the Spanish narration clips (edge-tts, es-MX) into audio/narration-es/
# + manifest-es.json, mirroring the layout of audio/narration/ (EN).
# Needs: pip install edge-tts   ·   node (to dump the scripts from js/narration-es.js)
# Re-runnable: existing clips (>1 KB) are kept; only missing ones are synthesized.
import asyncio
import json
import re
import subprocess
import sys
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "audio" / "narration-es"
VOICES = {"female": "es-MX-DaliaNeural", "male": "es-MX-JorgeNeural"}
SEM = asyncio.Semaphore(6)


def dump_scripts():
    code = (
        "import('./js/narration-es.js')"
        ".then((m) => console.log(JSON.stringify({ general: m.GENERAL_ES, physics: m.PHYSICS_ES })))"
    )
    raw = subprocess.run(["node", "-e", code], cwd=ROOT, capture_output=True, text=True, check=True)
    return json.loads(raw.stdout)


async def gen(gender, level, sid, text, manifest, stats):
    # same convention as tools/narrate.mjs: raw id as manifest key, slug(id) as filename
    slug = re.sub(r"[^a-z0-9]+", "-", sid.lower()).strip("-")
    rel = f"{gender}/{level}/{slug}.mp3"
    path = OUT / gender / level / f"{slug}.mp3"
    manifest[f"{gender}/{level}/{sid}"] = rel
    if path.exists() and path.stat().st_size > 1000:
        stats["skip"] += 1
        return
    for attempt in (1, 2, 3):
        try:
            async with SEM:
                path.parent.mkdir(parents=True, exist_ok=True)
                await edge_tts.Communicate(text, VOICES[gender]).save(str(path))
            if path.stat().st_size > 1000:
                stats["ok"] += 1
                return
        except Exception as e:  # noqa: BLE001
            if attempt == 3:
                stats["fail"].append(f"{rel}: {e}")
                return
            await asyncio.sleep(2 * attempt)


async def main():
    scripts = dump_scripts()
    for gender in VOICES:
        for level in scripts:
            (OUT / gender / level).mkdir(parents=True, exist_ok=True)
    for level, d in scripts.items():
        for sid, text in d.items():
            if "<" in text and ">" in text:
                print(f"aviso: {level}/{sid} parece tener HTML")
    manifest, stats = {}, {"ok": 0, "skip": 0, "fail": []}
    tasks = [
        gen(gender, level, sid, text, manifest, stats)
        for level, d in scripts.items()
        for sid, text in d.items()
        for gender in VOICES
    ]
    await asyncio.gather(*tasks)
    (OUT / "manifest-es.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")
    print(f"{stats['ok']} generados · {stats['skip']} ya existían · {len(stats['fail'])} fallos")
    for f in stats["fail"]:
        print("FALLO", f)
    sys.exit(1 if stats["fail"] else 0)


if __name__ == "__main__":
    asyncio.run(main())
