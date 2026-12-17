#!/usr/bin/env python3
"""
Downloads 100% CC0 Public-Domain 2K/4K Photographic HDRIs and PBR Material Maps
(Diffuse/Albedo, OpenGL Normal, and glTF ARM [AO+Roughness+Metalness]) from PolyHaven
for PureCue's native desktop and WebGL2 PBR engine.
"""

import concurrent.futures
import json
import os
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HDRI_DIR = os.path.join(ROOT, "public", "assets", "hdri")
PBR_DIR = os.path.join(ROOT, "public", "assets", "pbr")

HEADERS = {"User-Agent": "PureCue-Simulator-CC0-AssetPipeline/2.0"}

HDRIS = {
    "arena": ("music_hall_01", "2k"),
    "club": ("brown_photostudio_02", "2k"),
    "studio": ("studio_small_09", "2k"),
}

# Candidate slugs per material slot (first valid slug on PolyHaven wins)
TEXTURE_SLOTS = {
    "rail_rosewood": ["dark_wood", "wood_cabinet_worn_long"],
    "rail_walnut": ["wood_table_001", "walnut_veneer", "wood_cabinet_worn_long"],
    "floor_parquet": ["wood_floor_deck", "laminate_floor_02"],
    "pocket_leather": ["leather_red_02", "brown_leather"],
    "baize_fabric": ["fabric_pattern_07", "velour_velvet", "denim_fabric"],
    "wall_plaster": ["plastered_wall", "concrete_wall_008"],
    "wall_brick": ["red_brick", "brick_wall_001"],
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


def pick_channel_url(manifest: dict, keys: list[str], res: str = "4k") -> str | None:
    for k in keys:
        if k not in manifest:
            continue
        res_block = manifest[k].get(res) or manifest[k].get("2k") or manifest[k].get("1k")
        if not res_block:
            continue
        for fmt in ["jpg", "png"]:
            if fmt in res_block and "url" in res_block[fmt]:
                return res_block[fmt]["url"]
    return None


def main() -> None:
    tasks: list[tuple[str, str, str]] = []

    # 1. Resolve HDRIs
    for name, (slug, res) in HDRIS.items():
        manifest = get_json(f"https://api.polyhaven.com/files/{slug}")
        hdr_url = manifest["hdri"][res]["hdr"]["url"]
        tasks.append((f"HDRI:{name} ({slug})", hdr_url, os.path.join(HDRI_DIR, f"{name}_{res}.hdr")))

    # 2. Resolve PBR texture maps (4K resolution for crisp macro close-ups)
    for slot, candidates in TEXTURE_SLOTS.items():
        resolved = False
        for slug in candidates:
            try:
                manifest = get_json(f"https://api.polyhaven.com/files/{slug}")
            except Exception:
                continue
            diff_url = pick_channel_url(manifest, ["Diffuse", "col_1", "coll1", "Color"], "4k")
            nor_url = pick_channel_url(manifest, ["nor_gl"], "4k")
            arm_url = pick_channel_url(manifest, ["arm", "Rough"], "4k")
            if diff_url and nor_url:
                slot_dir = os.path.join(PBR_DIR, slot)
                tasks.append((f"{slot}/diff ({slug})", diff_url, os.path.join(slot_dir, "diff.jpg")))
                tasks.append((f"{slot}/nor_gl ({slug})", nor_url, os.path.join(slot_dir, "nor_gl.jpg")))
                if arm_url:
                    tasks.append((f"{slot}/arm ({slug})", arm_url, os.path.join(slot_dir, "arm.jpg")))
                resolved = True
                break
        if not resolved:
            print(f"WARNING: Could not resolve slot {slot}")

    print(f"Downloading {len(tasks)} high-resolution 4K PBR & 32-bit HDRI maps in parallel...")
    total_bytes = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        future_map = {pool.submit(download_file, url, dst): label for (label, url, dst) in tasks}
        for fut in concurrent.futures.as_completed(future_map):
            lbl = future_map[fut]
            sz = fut.result()
            total_bytes += sz
            print(f"  [OK] {lbl:<34} -> {sz / (1024 * 1024):.2f} MB")

    print(f"Total CC0 HDRI + PBR asset payload downloaded: {total_bytes / (1024 * 1024):.2f} MB")


if __name__ == "__main__":
    main()
