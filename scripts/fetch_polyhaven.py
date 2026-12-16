#!/usr/bin/env python3
"""Download a curated CC0 Poly Haven asset set for the featured arenas.

Textures are converted to WebP PBR sets (diffuse / normal / roughness / AO / height).
Models are downloaded as glTF, their textures converted to WebP, and the glTF image
URIs rewritten so the browser loads the compact versions.

Run: /tmp/venv/bin/python scripts/fetch_polyhaven.py
"""
import io
import json
import os
import sys
import urllib.request
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "ph"
API = "https://api.polyhaven.com/files/"

TEXTURES = {
    "asphalt_02": "2k",
    "concrete_floor_02": "2k",
    "concrete_wall_006": "2k",
    "painted_plaster_wall": "2k",
    "floor_tiles_08": "2k",
    "dirty_tiles": "1k",
    "ceiling_interior": "1k",
    "dirty_carpet": "1k",
    "decrepit_wallpaper": "2k",
    "painted_metal_shutter": "1k",
    "corrugated_iron": "2k",
    "brick_wall_10": "1k",
    "cobblestone_floor_04": "2k",
    "monastery_stone_floor": "1k",
    "wood_floor_worn": "1k",
    "metal_plate": "1k",
    "gravel_floor": "1k",
    "snow_floor": "1k",
    "container_side": "1k",
    "blue_floor_tiles_01": "1k",
    "worn_plaster_wall": "1k",
    "old_mosaic_floor": "1k",
    "rusted_shutter": "1k",
    "grass_ground": "1k",
    "fabric_pattern_05": "1k",
    "fabric_pattern_07": "1k",
    "wool_boucle": "1k",
    "damaged_plaster": "1k",
    "chipped_concrete": "1k",
}

MODELS = [
    "potted_plant_02", "potted_plant_04", "planter_pot_clay", "WetFloorSign_01",
    "metal_trash_can", "cardboard_box_01", "wooden_crate_01", "plastic_crate_01",
    "Barrel_01", "Barrel_02", "WoodenTable_02", "SchoolChair_01", "Sofa_01",
    "CoffeeTable_01", "Shelf_01", "Television_01", "hanging_industrial_lamp",
    "industrial_wall_lamp", "concrete_road_barrier", "portable_generator",
    "wooden_ladder", "Lantern_01", "brass_diya_lantern", "chinese_tea_table",
    "brass_pot_01", "wicker_basket_01", "chinese_stool", "vintage_cabinet_01",
    "metal_tool_chest", "old_military_crate", "bench_vice_01",
    "mid_century_lounge_chair", "ceiling_fan", "korean_fire_extinguisher_01",
    "covered_car", "modular_chainlink_fence", "dining_table", "painted_wooden_bench",
    "food_apple_01", "food_pears_asian_01", "food_pomegranate_01", "food_avocado_01",
    "carrot_cake", "strawberry_chocolate_cake", "hamburger_buns", "wine_bottles_01",
    "wooden_bowl_01", "wooden_bowl_02", "carved_wooden_plate", "ceramic_vase_01",
    "brass_vase_01", "hanging_picture_frame_01", "hanging_picture_frame_02", "wall_clock",
    "alarm_clock_01", "book_encyclopedia_set_01", "metal_office_desk", "drawer_cabinet",
    "steel_frame_shelves_01", "wooden_bookshelf_worn", "dining_chair_02", "modern_arm_chair_01",
    "sofa_02", "painted_wooden_table", "metal_jerrycan", "can_rusted", "metal_toolbox",
    "tool_cart", "ladder_sectioned_01", "mounted_fluorescent_lights", "caged_hanging_light",
    "modular_pipes", "chinese_console_table", "chinese_cabinet", "chinese_sofa",
    "vintage_day_bed", "trashbag", "cement_bag", "power_box_01", "rollershutter_door",
    "crowbar_01", "garden_gloves_01", "spray_paint_bottles", "spray_paint_bottles_02",
    "small_oil_can_01", "russian_food_cans_01", "lubricant_spray", "leather_cleaner_can",
    "modular_industrial_pipes_01", "modular_pipes_plastic_01", "concrete_road_barrier_02",
    "bark_debris_01", "hand_truck", "sledgehammer_01", "pipe_wrench", "adjustable_wrench",
    "handsaw_wood", "hand_plane_no4", "clipboard", "standing_chalkboard_01",
    "wooden_cutting_board", "water_manhole_cover",
]

MODEL_TEX_SIZE = {
    "food_apple_01": 512, "food_pears_asian_01": 512, "food_pomegranate_01": 512,
    "food_avocado_01": 512, "carrot_cake": 512, "strawberry_chocolate_cake": 512,
    "hamburger_buns": 512, "wine_bottles_01": 512, "wooden_bowl_01": 512,
    "wooden_bowl_02": 512, "carved_wooden_plate": 512, "ceramic_vase_01": 512,
    "brass_vase_01": 512, "hanging_picture_frame_01": 512, "hanging_picture_frame_02": 512,
    "wall_clock": 512, "alarm_clock_01": 512, "book_encyclopedia_set_01": 512,
    "metal_jerrycan": 512, "can_rusted": 512, "metal_toolbox": 512, "trashbag": 512,
    "cement_bag": 512, "power_box_01": 512, "modular_pipes": 512,
    "mounted_fluorescent_lights": 512, "caged_hanging_light": 512,
    "crowbar_01": 512, "garden_gloves_01": 512, "spray_paint_bottles": 256,
    "spray_paint_bottles_02": 256, "small_oil_can_01": 256, "russian_food_cans_01": 256,
    "lubricant_spray": 256, "leather_cleaner_can": 256, "modular_industrial_pipes_01": 512,
    "modular_pipes_plastic_01": 512, "concrete_road_barrier_02": 512, "bark_debris_01": 256,
    "hand_truck": 512, "sledgehammer_01": 512, "pipe_wrench": 256, "adjustable_wrench": 256,
    "handsaw_wood": 256, "hand_plane_no4": 256, "clipboard": 256, "standing_chalkboard_01": 512,
    "wooden_cutting_board": 256, "water_manhole_cover": 512,
}

CHANNELS = {
    "diff": ("Diffuse", 82),
    "nor": ("nor_gl", 90),
    "rough": ("Rough", 86),
    "ao": ("AO", 84),
    "disp": ("Displacement", 84),
}


HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; AOTL asset fetcher)"}


def fetch_json(url):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=40) as r:
        return json.loads(r.read().decode("utf-8"))


def fetch_bytes(url):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=90) as r:
        return r.read()


def save_webp(data, dest, max_size, quality):
    im = Image.open(io.BytesIO(data)).convert("RGB")
    if max(im.size) > max_size:
        im.thumbnail((max_size, max_size), Image.LANCZOS)
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.save(dest, "WEBP", quality=quality, method=6)


def pick_file(entry, res):
    """Pick the requested resolution, falling back to the nearest available."""
    if not entry:
        return None
    for key in (res, "2k", "1k", "4k", "8k"):
        if key in entry:
            fmt = entry[key].get("jpg") or entry[key].get("png")
            if fmt:
                return fmt
    return None


def download_textures(manifest):
    for slug, res in TEXTURES.items():
        print(f"[tex] {slug} ({res})", flush=True)
        files = fetch_json(API + slug)
        outdir = OUT / "textures" / slug
        outdir.mkdir(parents=True, exist_ok=True)
        meta = {"slug": slug, "source": f"https://polyhaven.com/a/{slug}", "channels": {}}
        existing = {name: outdir / f"{name}.webp" for name in CHANNELS if (outdir / f"{name}.webp").exists()}
        if existing:
            for name, path in existing.items():
                meta["channels"][name] = {"file": f"{name}.webp", "bytes": path.stat().st_size}
            manifest["textures"][slug] = meta
            continue
        for name, (channel, quality) in CHANNELS.items():
            entry = files.get(channel)
            fmt = pick_file(entry, res)
            if not fmt:
                continue
            data = fetch_bytes(fmt["url"])
            max_size = 2048 if res == "2k" else 1024
            dest = outdir / f"{name}.webp"
            save_webp(data, dest, max_size, quality)
            meta["channels"][name] = {"file": f"{name}.webp", "bytes": dest.stat().st_size}
        manifest["textures"][slug] = meta


def download_models(manifest):
    for slug in MODELS:
        print(f"[model] {slug}", flush=True)
        files = fetch_json(API + slug)
        gltf_root = files.get("gltf") or {}
        res = gltf_root.get("1k") or gltf_root.get("2k") or next(iter(gltf_root.values()), None)
        if not res or "gltf" not in res:
            print(f"  !! no gltf for {slug}")
            continue
        entry = res["gltf"]
        outdir = OUT / "models" / slug
        outdir.mkdir(parents=True, exist_ok=True)
        existing_gltf = outdir / f"{slug}.gltf"
        if existing_gltf.exists():
            manifest["models"][slug] = {
                "file": f"{slug}.gltf",
                "source": f"https://polyhaven.com/a/{slug}",
                "bytes": sum(p.stat().st_size for p in outdir.rglob("*") if p.is_file()),
            }
            continue
        gltf_data = fetch_bytes(entry["url"])
        gltf = json.loads(gltf_data.decode("utf-8"))
        # Download buffers and textures listed in include.
        for rel, info in (entry.get("include") or {}).items():
            dest = outdir / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            data = fetch_bytes(info["url"])
            if rel.lower().endswith((".jpg", ".jpeg", ".png")):
                webp_rel = str(Path(rel).with_suffix(".webp"))
                save_webp(data, outdir / webp_rel, MODEL_TEX_SIZE.get(slug, 1024), 88)
            else:
                dest.write_bytes(data)
        # Rewrite image URIs to the WebP copies.
        for image in gltf.get("images", []):
            uri = image.get("uri")
            if not uri:
                continue
            if uri.lower().endswith((".jpg", ".jpeg", ".png")):
                image["uri"] = str(Path(uri).with_suffix(".webp"))
                image["mimeType"] = "image/webp"
        gltf_path = outdir / f"{slug}.gltf"
        gltf_path.write_text(json.dumps(gltf, separators=(",", ":")), encoding="utf-8")
        manifest["models"][slug] = {
            "file": f"{slug}.gltf",
            "source": f"https://polyhaven.com/a/{slug}",
            "bytes": sum(p.stat().st_size for p in outdir.rglob("*") if p.is_file()),
        }


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = {"license": "CC0", "source": "https://polyhaven.com", "textures": {}, "models": {}}
    download_textures(manifest)
    download_models(manifest)
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8")
    (OUT / "LICENSE.txt").write_text(
        "Poly Haven assets — CC0 (public domain).\n"
        "Source: https://polyhaven.com\n"
        "Textures and models are converted to WebP for web delivery.\n"
        "No attribution is required; this file records the source as good practice.\n",
        encoding="utf-8",
    )
    total = sum(p.stat().st_size for p in OUT.rglob("*") if p.is_file())
    print(f"done: {total / 1048576:.1f} MB in {OUT}")


if __name__ == "__main__":
    sys.exit(main())
