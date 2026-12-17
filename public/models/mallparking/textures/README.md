# gm_mallparking textures (original Source-engine set)

Built by `tools/mallparking-textures/build_textures.py` from `sources.json` (225 gltf material names).

- **45** original textures from the gm_mallparking texture pack (parking_lot, plaster, tile, decals, graffiti, props, billboards, signs...).
- **141** original stock Source textures (Half-Life 2 / CS:S / CS:GO) from the Garry's Mod content repository `IamMykytko/GarrysMod-Additional-Content` (concrete, metal doors/walls, wood, glass, tile, crates, storefront templates...).
- **22** materials that had no exact original file use the closest original texture (recorded in `manifest.json` as `via`).
- **17** prop materials with no public original use a generated texture (marked `procedural: true` in the manifest).

`manifest.json` maps every gltf material name to:

| field | meaning |
| --- | --- |
| `file` | texture filename in this folder, or `null` for hidden materials |
| `color` | average colour of the texture as `#rrggbb` (fallback / informational; textures are already coloured) |
| `roughness`, `metalness` | PBR factors (0..1); concrete/asphalt are matte, metal is only moderately metallic |
| `opacity` | 1 = opaque; < 1 = alpha blend (glass, decals, fences, cut-out signs) |
| `emissive` | `#rrggbb` or `null`; `emissiveIntensity` 0..1 |
| `hidden` | `true` for `toolsnodraw` / `toolsinvisible` (skip or hide those faces) |
| `source` / `via` | the original VTF file used (relative to `import/mallparking/textures/vtf/`) |

## How the GLB converter uses it

1. `manifest[key]` (key = full gltf material name, e.g. `materials/parking_lot/concretefloor_parking`).
2. `hidden` -> drop/hide the primitive.
3. Otherwise `file` is the baseColor texture (sRGB), material colour white, `roughness`/`metalness` from the manifest.
4. `.png` textures carry alpha. Fence/grate/rail/truss/gate/chain/mesh keys are alpha-tested (MASK 0.35); glass, storefront, decals, signs and any material with `opacity < 1` blend (BLEND). Glass uses `opacity` 0.42 (0.55 for reflective glass, 0.85 for broken glass).
5. `emissive` + `emissiveIntensity`: light tiles, fluorescent fixtures, lamps, exit signs, vending machines, billboards, security/server screens.

All 225 textures total **18.2 MB** (JPG quality 86, PNG for alpha). Hero surfaces (parking floors, pillar, ceiling light, billboards, storefronts) keep up to 1024 px; the rest are 512 px. The VTF sources are kept in `import/mallparking/textures/vtf/` so the build is reproducible offline.
