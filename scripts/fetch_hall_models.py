#!/usr/bin/env python3
"""
Fetches real artist-modeled CC0 3D furniture & architectural fixtures from PolyHaven
and packs each asset (geometry + 1K PBR textures) via Blender 4.2 LTS into a single
self-contained, metric-aligned binary `.glb` in `public/assets/models/hall/`.
"""

from __future__ import annotations

import json
import subprocess
import tempfile
import urllib.request
from pathlib import Path
from typing import Dict

USER_AGENT = "PureCue/1.0 (MIT Open-Source Billiards Simulator)"

# Map local semantic filename -> (PolyHaven CC0 asset ID, mount_mode)
# mount_mode: "floor" -> center X/Z, bottom Y=0; "wall" -> center X/Y, back Z=0
HALL_ASSETS: Dict[str, tuple[str, str]] = {
    "armchair": ("mid_century_lounge_chair", "floor"),
    "barstool": ("bar_chair_round_01", "floor"),
    "side_table": ("coffee_table_round_01", "floor"),
    "credenza": ("drawer_cabinet", "floor"),
    "wall_sconce": ("industrial_wall_sconce", "wall"),
    "picture_frame": ("fancy_picture_frame_01", "wall"),
}


def http_get_bytes(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


def download_polyhaven_gltf(asset_id: str, dest_dir: Path, res: str = "1k") -> Path:
    meta = json.loads(http_get_bytes(f"https://api.polyhaven.com/files/{asset_id}").decode("utf-8"))
    gltf_block = meta["gltf"].get(res) or next(iter(meta["gltf"].values()))
    main_info = gltf_block["gltf"]
    gltf_path = dest_dir / f"{asset_id}.gltf"
    gltf_path.write_bytes(http_get_bytes(main_info["url"]))

    for rel_path, file_meta in main_info.get("include", {}).items():
        inc_dest = dest_dir / rel_path
        inc_dest.parent.mkdir(parents=True, exist_ok=True)
        inc_dest.write_bytes(http_get_bytes(file_meta["url"]))

    return gltf_path


BLENDER_PACK_SCRIPT = """
import sys, math
import bpy, mathutils

argv = sys.argv[sys.argv.index("--") + 1:]
in_gltf, out_glb, mount_mode = argv[0], argv[1], argv[2]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=in_gltf)

meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
if not meshes:
    raise RuntimeError("No meshes imported from " + in_gltf)

# Compute world-space bounding box in Blender Z-up coordinates:
# Remember glTF Y-up (wx, wy, wz) <-> Blender (bx=wx, by=-wz, bz=wy)
min_v = mathutils.Vector((1e9, 1e9, 1e9))
max_v = mathutils.Vector((-1e9, -1e9, -1e9))
for obj in meshes:
    for corner in obj.bound_box:
        wc = obj.matrix_world @ mathutils.Vector(corner)
        for i in range(3):
            min_v[i] = min(min_v[i], wc[i])
            max_v[i] = max(max_v[i], wc[i])

cx = 0.5 * (min_v.x + max_v.x)
cy = 0.5 * (min_v.y + max_v.y)
cz = 0.5 * (min_v.z + max_v.z)

if mount_mode == "floor":
    # Center X/Y in Blender, place bottom cleanly at Z=0 (glTF Y=0 floor!)
    shift = mathutils.Vector((-cx, -cy, -min_v.z))
else:
    # Wall prop: center X and Z, place back face at Blender Y=0 (glTF Z=0) facing +Z in glTF (-Y in Blender)
    shift = mathutils.Vector((-cx, -max_v.y, -cz))

roots = [o for o in bpy.context.scene.objects if o.parent is None]
for r in roots:
    r.location += shift

bpy.ops.export_scene.gltf(
    filepath=out_glb,
    export_format="GLB",
    export_yup=True,
    export_apply=True,
    export_image_format="JPEG",
    export_jpeg_quality=86,
)
print(f"[PACKED] {out_glb} size=({max_v.x-min_v.x:.2f}, {max_v.y-min_v.y:.2f}, {max_v.z-min_v.z:.2f})m")
"""


def main() -> None:
    repo_root = Path(__file__).resolve().parent.parent
    out_dir = repo_root / "public" / "assets" / "models" / "hall"
    out_dir.mkdir(parents=True, exist_ok=True)
    blender_bin = repo_root / ".tools" / "blender" / "blender"

    with tempfile.TemporaryDirectory() as tmp_root:
        tmp_path = Path(tmp_root)
        pack_py = tmp_path / "pack_glb.py"
        pack_py.write_text(BLENDER_PACK_SCRIPT, encoding="utf-8")

        for local_name, (ph_id, mode) in HALL_ASSETS.items():
            out_glb = out_dir / f"{local_name}.glb"
            if out_glb.exists() and out_glb.stat().st_size > 20_000:
                print(f"[SKIP] {out_glb.name} already exists ({out_glb.stat().st_size // 1024} KB)")
                continue

            print(f"[FETCH] Downloading CC0 3D model '{ph_id}' -> {local_name}.glb ...")
            work_sub = tmp_path / local_name
            work_sub.mkdir(parents=True, exist_ok=True)
            gltf_file = download_polyhaven_gltf(ph_id, work_sub, res="1k")

            subprocess.run(
                [
                    str(blender_bin),
                    "--background",
                    "--python",
                    str(pack_py),
                    "--",
                    str(gltf_file),
                    str(out_glb),
                    mode,
                ],
                check=True,
            )


if __name__ == "__main__":
    main()
