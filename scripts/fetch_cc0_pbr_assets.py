#!/usr/bin/env python3
"""
Downloads 100% CC0 Public-Domain 2K 32-bit Radiance `.hdr` Environments from PolyHaven
for PureCue's native desktop and WebGL2 PMREM image-based lighting pipeline.
(Note: Cloth worsted-wool twill weave and cabinetmaker longitudinal hardwood micro-normals
are generated analytically in `ProceduralTextureFactory` on metric `UV1`, avoiding ~198 MB
of redundant static JPG wallpaper textures.)
"""

import concurrent.futures
import json
import os
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HDRI_DIR = os.path.join(ROOT, "public", "assets", "hdri")

HEADERS = {"User-Agent": "PureCue-Simulator-CC0-AssetPipeline/6.4"}

HDRIS = {
    "arena": ("music_hall_01", "2k"),
    "club": ("brown_photostudio_02", "2k"),
    "studio": ("studio_small_09", "2k"),
}


def get_json(url: str) -> dict:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))


def download_file(url: str, dest: str) -> int:
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if os.path.exists(dest) and os.path.getsize(dest) > 4096:
        return os.path.getsize(dest)
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=45) as resp:
        data = resp.read()
    with open(dest, "wb") as f:
        f.write(data)
    return len(data)


def main() -> None:
    tasks: list[tuple[str, str, str]] = []
    for name, (slug, res) in HDRIS.items():
        manifest = get_json(f"https://api.polyhaven.com/files/{slug}")
        hdr_url = manifest["hdri"][res]["hdr"]["url"]
        tasks.append((f"HDRI:{name} ({slug})", hdr_url, os.path.join(HDRI_DIR, f"{name}_{res}.hdr")))

    print(f"Downloading {len(tasks)} 32-bit CC0 HDRI studio/venue environments in parallel...")
    total_bytes = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        future_map = {pool.submit(download_file, url, dst): label for (label, url, dst) in tasks}
        for fut in concurrent.futures.as_completed(future_map):
            lbl = future_map[fut]
            sz = fut.result()
            total_bytes += sz
            print(f"  [OK] {lbl:<34} -> {sz / (1024 * 1024):.2f} MB")

    print(f"Total CC0 32-bit HDRI payload ready: {total_bytes / (1024 * 1024):.2f} MB")


if __name__ == "__main__":
    main()
