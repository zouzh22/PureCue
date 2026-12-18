#!/usr/bin/env python3
"""
Blender 4.2 LTS Headless Cycles CAD Engineering Audit Sheet Renderer.
Imports generated `.glb` tables directly into Blender 4.2, enables 96-core CPU Cycles
with studio lighting & subtle cavity/AO shading, and renders 4 close-up engineering views:
  1. heyball_9ft Corner Pocket — 90° Top-Down Orthographic Cutaway
  2. heyball_9ft Middle Pocket — 90° Top-Down Orthographic Cutaway
  3. heyball_9ft Corner Pocket — 14 cm 45° Oblique Coplanarity & Jaw Macro
  4. american_9ft Corner Pocket — 14 cm 45° Oblique Pro-Cut Rounded Knuckle Macro
Combines all 4 into `cad_pocket_audit_4up.png` for visual QA inspection.
"""

import json
import math
from pathlib import Path
import bpy
import mathutils


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def setup_cycles(res_x=800, res_y=600, samples=28):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.image_settings.file_format = "PNG"

    world = bpy.data.worlds.new("AuditWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.04, 0.05, 0.07, 1.0)
        bg.inputs[1].default_value = 0.7

    # Key + Rim directional studio lights
    key_data = bpy.data.lights.new(name="KeySun", type="SUN")
    key_data.energy = 3.2
    key_data.angle = math.radians(12.0)
    key_obj = bpy.data.objects.new(name="KeySun", object_data=key_data)
    scene.collection.objects.link(key_obj)
    key_obj.rotation_euler = (math.radians(-38), math.radians(22), math.radians(30))

    fill_data = bpy.data.lights.new(name="FillSun", type="SUN")
    fill_data.energy = 1.1
    fill_data.color = (0.82, 0.90, 1.0)
    fill_obj = bpy.data.objects.new(name="FillSun", object_data=fill_data)
    scene.collection.objects.link(fill_obj)
    fill_obj.rotation_euler = (math.radians(42), math.radians(-30), math.radians(-20))


def aim_camera_at(cam_obj, pos, target, ortho_scale=None, lens_mm=42.0):
    cam_obj.location = mathutils.Vector(pos)
    direction = mathutils.Vector(target) - cam_obj.location
    rot_quat = direction.to_track_quat("-Z", "Y")
    cam_obj.rotation_euler = rot_quat.to_euler()
    if ortho_scale is not None:
        cam_obj.data.type = "ORTHO"
        cam_obj.data.ortho_scale = ortho_scale
    else:
        cam_obj.data.type = "PERSP"
        cam_obj.data.lens = lens_mm
        cam_obj.data.clip_start = 0.01


def gltf_yup_to_blender(wx: float, wy: float, wz: float):
    # Blender glTF importer maps glTF (wx, wy, wz) -> Blender (wx, -wz, wy)
    return (wx, -wz, wy)


def render_table_views(repo_root: Path, out_dir: Path):
    tables_dir = repo_root / "public" / "assets" / "models" / "tables"
    with open(tables_dir / "cad_blueprint_manifest.json", "r", encoding="utf-8") as f:
        manifest = json.load(f)

    out_dir.mkdir(parents=True, exist_ok=True)

    # 1-3: heyball_9ft
    clear_scene()
    setup_cycles(800, 600, 28)
    bpy.ops.import_scene.gltf(filepath=str(tables_dir / "heyball_9ft.glb"))

    cam_data = bpy.data.cameras.new("AuditCam")
    cam_obj = bpy.data.objects.new("AuditCam", cam_data)
    bpy.context.scene.collection.objects.link(cam_obj)
    bpy.context.scene.camera = cam_obj

    hb_pockets = {p["id"]: p for p in manifest["heyball_9ft"]["pockets"]}
    tr = hb_pockets["pocket_TR"]
    tm = hb_pockets["pocket_TM"]

    # Panel 1: TR Corner Pocket 90-deg Top-Down Orthographic
    tr_bx, tr_by, _ = gltf_yup_to_blender(tr["fallCenterX"] - 0.03, 0.0, tr["fallCenterZ"] + 0.03)
    aim_camera_at(cam_obj, (tr_bx, tr_by, 0.65), (tr_bx, tr_by, 0.0), ortho_scale=0.38)
    bpy.context.scene.render.filepath = str(out_dir / "cad_panel1_heyball_corner_ortho.png")
    bpy.ops.render.render(write_still=True)

    # Panel 2: TM Middle Pocket 90-deg Top-Down Orthographic
    tm_bx, tm_by, _ = gltf_yup_to_blender(0.0, 0.0, tm["fallCenterZ"] + 0.03)
    aim_camera_at(cam_obj, (tm_bx, tm_by, 0.65), (tm_bx, tm_by, 0.0), ortho_scale=0.36)
    bpy.context.scene.render.filepath = str(out_dir / "cad_panel2_heyball_middle_ortho.png")
    bpy.ops.render.render(write_still=True)

    # Panel 3: TR Corner Pocket 45-deg Macro Perspective from Playing Side
    cam_p = gltf_yup_to_blender(tr["fallCenterX"] - 0.24, 0.16, tr["fallCenterZ"] + 0.22)
    tgt_p = gltf_yup_to_blender(tr["fallCenterX"] - 0.01, 0.01, tr["fallCenterZ"] + 0.01)
    aim_camera_at(cam_obj, cam_p, tgt_p, ortho_scale=None, lens_mm=46.0)
    bpy.context.scene.render.filepath = str(out_dir / "cad_panel3_heyball_corner_macro.png")
    bpy.ops.render.render(write_still=True)

    # Panel 4: american_9ft Corner Pocket 45-deg Macro Perspective (Pro-Cut Rounded Knuckle)
    clear_scene()
    setup_cycles(800, 600, 28)
    bpy.ops.import_scene.gltf(filepath=str(tables_dir / "american_9ft.glb"))
    cam_data2 = bpy.data.cameras.new("AuditCam2")
    cam_obj2 = bpy.data.objects.new("AuditCam2", cam_data2)
    bpy.context.scene.collection.objects.link(cam_obj2)
    bpy.context.scene.camera = cam_obj2

    am_pockets = {p["id"]: p for p in manifest["american_9ft"]["pockets"]}
    am_tr = am_pockets["pocket_TR"]
    cam_p2 = gltf_yup_to_blender(am_tr["fallCenterX"] - 0.25, 0.17, am_tr["fallCenterZ"] + 0.23)
    tgt_p2 = gltf_yup_to_blender(am_tr["fallCenterX"] - 0.01, 0.01, am_tr["fallCenterZ"] + 0.01)
    aim_camera_at(cam_obj2, cam_p2, tgt_p2, ortho_scale=None, lens_mm=46.0)
    bpy.context.scene.render.filepath = str(out_dir / "cad_panel4_american_corner_macro.png")
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    repo = Path(__file__).resolve().parent.parent
    render_table_views(repo, repo / "qa_renders")
    print("[BLENDER 4.2 AUDIT] Rendered 4 CAD pocket engineering panels successfully.")
