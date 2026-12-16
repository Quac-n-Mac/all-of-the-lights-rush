# gm_mallparking texture pipeline

`build_textures.py` builds the 225-texture set for the imported gm_mallparking map from
original Source-engine VTFs:

- `sources.json` - one entry per gltf material: the original VTF to decode (`vtf`, relative to
  `import/mallparking/textures/vtf/`) or a procedural preset (`proc`). `via` marks a substitute
  where no exact original exists.
- `import/mallparking/textures/vtf/gm_mallparking/...` - the map's own textures (parking_lot,
  plaster, tile, decals, graffiti, stickers, props, billboards, storefront signs...) extracted
  from the gm_mallparking texture pack (`gm_mallparking.7z`, mirrors the Workshop addon).
- `import/mallparking/textures/vtf/source/<top>/materials/...` - stock Half-Life 2 / CS:S /
  CS:GO materials (hl2e, css, csgo) from the Garry's Mod content repository
  `IamMykytko/GarrysMod-Additional-Content` on GitHub (raw.githubusercontent.com).
- `vtf2png.py` - VTF (DXT1/DXT5) decoder using Pillow's DDS reader.
- `build_textures.py` - decodes, resizes (1024 px for hero surfaces, 512 px for the rest),
  detects real alpha (DXT5 glass/decals/fences/cut-outs), writes `manifest.json`, `README.md`
  and `contact_sheet.jpg` into `public/models/mallparking/textures/` and mirrors them into
  `import/mallparking/textures/`.
- `gen_textures.py` - the old procedural generator, kept for reference only; do not run it, it
  overwrites the manifest with the low-detail procedural set.

Rebuild: `python3 tools/mallparking-textures/gen_textures.py` is replaced by
`python3 tools/mallparking-textures/build_textures.py` (about 4 s, 19 MB output).
After rebuilding, mp-asset must re-run `node tools/mallparking/convert.mjs` to embed the new
manifest/textures into `public/models/mallparking.glb`.
