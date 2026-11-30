"""Arca T: add Arca's new UI strings to the web catalogs without reordering them.

`gt generate` rewrites every catalog in its own order, so each upstream sync would conflict on
10 large files. This runs it, keeps only the keys it added, restores the catalogs, and appends
those keys at the end: Korean from scripts/arca/ko.json, English elsewhere (GT's fallback).
Run from the repo root after `gt generate` works: python3 scripts/arca/i18n-append.py
"""

import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CATALOGS = os.path.join(ROOT, "apps/web/src/i18n/translations")
GT = sys.argv[1] if len(sys.argv) > 1 else "gt"


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


before = {name: load(os.path.join(CATALOGS, name)) for name in os.listdir(CATALOGS)}
subprocess.run(GT.split() + ["generate"], cwd=os.path.join(ROOT, "apps/web"), check=True)
generated_en = load(os.path.join(CATALOGS, "en.json"))
new = {key: text for key, text in generated_en.items() if key not in before["en.json"]}
korean = load(os.path.join(ROOT, "scripts/arca/ko.json"))
missing = [text for text in new.values() if text not in korean]
for name, catalog in before.items():
    for key, text in new.items():
        catalog[key] = korean.get(text, text) if name == "ko.json" else text
    with open(os.path.join(CATALOGS, name), "w", encoding="utf-8") as f:
        json.dump(catalog, f, ensure_ascii=False, indent=2)
        f.write("\n")
print(f"added {len(new)} keys; {len(missing)} without Korean")
for text in missing:
    print("  no ko:", text)
