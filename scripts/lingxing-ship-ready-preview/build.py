"""Build the Tampermonkey script and the unpacked Chromium extension archive."""

import argparse
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

SCRIPT_DIR = Path(__file__).resolve().parent
SLUG = SCRIPT_DIR.name
ROOT = SCRIPT_DIR.parents[1]
EXTENSION = ROOT / "extensions" / SLUG
RAW = f"https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/{SLUG}"
EXTENSION_FILES = ("manifest.json", "preview.js", "preview.css", "README.md")


def build(check):
    manifest = json.loads((EXTENSION / "manifest.json").read_text(encoding="utf-8"))
    version = manifest["version"]
    settings = manifest["content_scripts"][0]
    if settings["world"] != "MAIN" or len(manifest["content_scripts"]) != 1:
        raise ValueError("Check the userscript execution context against the manifest.")
    metadata = f"""// ==UserScript==
// @name         {manifest['name']}
// @namespace    crossborder-userscripts/{SLUG}
// @version      {version}
// @description  {manifest['description']}
// @match        {settings['matches'][0]}
// @run-at       document-idle
// @noframes
// @sandbox      raw
// @grant        none
// @updateURL    {RAW}/{SLUG}.meta.js
// @downloadURL  {RAW}/{SLUG}.user.js
// ==/UserScript==
"""
    css = (EXTENSION / "preview.css").read_text(encoding="utf-8")
    script = (EXTENSION / "preview.js").read_text(encoding="utf-8")
    style = f"""
(() => {{
  const style = document.createElement("style");
  style.textContent = {json.dumps(css, ensure_ascii=False)};
  document.head.append(style);
}})();
"""
    outputs = {
        SCRIPT_DIR / f"{SLUG}.meta.js": metadata,
        SCRIPT_DIR / f"{SLUG}.user.js": metadata + style + script,
    }
    for path, content in outputs.items():
        data = content.encode("utf-8")
        if check:
            if not path.is_file() or path.read_bytes() != data:
                raise SystemExit(f"Generated file is missing or stale: {path.name}")
        else:
            path.write_bytes(data)
    if check:
        return

    directory = ROOT / "dist" / SLUG
    directory.mkdir(parents=True, exist_ok=True)
    archive = directory / f"{SLUG}-v{version}-chrome.zip"
    with ZipFile(archive, "w") as package:
        for name in EXTENSION_FILES:
            info = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            package.writestr(info, (EXTENSION / name).read_bytes(), compress_type=ZIP_DEFLATED)
    print(archive.relative_to(ROOT))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Check committed userscript files without writing")
    build(parser.parse_args().check)
