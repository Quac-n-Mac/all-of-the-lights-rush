// Featured-map scene builder: original recreation of gm_mallparking plus THE CONSTRUCT,
// THE BACKROOMS, NIGHT BAZAAR and FREIGHT DEPOT. Kept separate from env.js and wired in
// through initFeatured(api) so it can reuse the shared modelling helpers/materials.
import { configureSunShadow } from './gmodLook.js';
import { makeFeaturedProps } from './featuredProps.js';
import { phModel } from './phAssets.js';
import { makePHMaterial, makePHFloorMaterial } from './phMaterials.js';
import { placePHModel, placePHFurniture } from './phProps.js';
import { addRoomDetails } from './roomDetails.js';

// Real photographic CC0 surfaces per floor kind. If a set is missing the builder
// falls back to the original procedural canvas texture.
const PH_FLOORS = {
  asphalt: { slug: 'asphalt_02', tile: 4.2, roughness: 0.7, metalness: 0.1, pom: 0.03, envMapIntensity: 1.05 },
  concrete: { slug: 'concrete_floor_02', tile: 4.0, roughness: 0.82, metalness: 0.04, pom: 0.03 },
  ballast: { slug: 'gravel_floor', tile: 3.0, roughness: 0.95, metalness: 0.02, color: 0x9a9a9a, pom: 0.04 },
  grass: { slug: 'grass_ground', tile: 4.2, roughness: 0.96, metalness: 0.0, pom: 0.02 },
  grassNight: { slug: 'grass_ground', tile: 4.2, roughness: 0.96, metalness: 0.0, color: 0x5a7a4a, pom: 0.02 },
  mallTile: { slug: 'floor_tiles_08', tile: 3.2, roughness: 0.3, metalness: 0.12, pom: 0.02, envMapIntensity: 1.15 },
  cinema: { slug: 'dirty_carpet', tile: 2.6, roughness: 0.96, metalness: 0.0, color: 0x7a2028, pom: 0.02 },
  carpetTeal: { slug: 'dirty_carpet', tile: 2.6, roughness: 0.96, metalness: 0.0, color: 0x2f7074, pom: 0.02 },
  carpetYellow: { slug: 'dirty_carpet', tile: 2.6, roughness: 0.96, metalness: 0.0, color: 0xb8a04a, pom: 0.02 },
  linoleum: { slug: 'blue_floor_tiles_01', tile: 3.0, roughness: 0.42, metalness: 0.08, color: 0xd8c890, pom: 0.02 },
  pool: { slug: 'blue_floor_tiles_01', tile: 3.0, roughness: 0.18, metalness: 0.22, color: 0x8fd8e8, pom: 0.02, envMapIntensity: 1.4 },
  cobble: { slug: 'cobblestone_floor_04', tile: 3.2, roughness: 0.8, metalness: 0.04, pom: 0.04 },
  plazaWarm: { slug: 'old_mosaic_floor', tile: 3.4, roughness: 0.7, metalness: 0.05, pom: 0.03 },
  stoneWarm: { slug: 'monastery_stone_floor', tile: 3.4, roughness: 0.75, metalness: 0.04, pom: 0.03 },
  frost: { slug: 'snow_floor', tile: 3.0, roughness: 0.5, metalness: 0.05, color: 0xd8f4ff, pom: 0.02 },
  platformTile: { slug: 'concrete_floor_02', tile: 3.2, roughness: 0.6, metalness: 0.15, color: 0xa8b0b8, pom: 0.02 },
  tile: { slug: 'dirty_tiles', tile: 2.4, roughness: 0.35, metalness: 0.1, color: 0xe8e4dc, pom: 0.02 },
  plate: { slug: 'metal_plate', tile: 3.2, roughness: 0.45, metalness: 0.5, pom: 0.02, envMapIntensity: 1.25 },
  wood: { slug: 'wood_floor_worn', tile: 2.8, roughness: 0.6, metalness: 0.04, pom: 0.02 },
};

// Primitive furniture types that get replaced by real CC0 glTF props at the same
// collision footprint. The primitive builder skips entries marked with f.real.
const REAL_FURNITURE = {
  mallparking: {
    planter: { slug: 'potted_plant_02', h: 1.55 },
    table: { slug: 'WoodenTable_01', h: 0.78 },
    sofa: { slug: 'Sofa_01', h: 0.9 },
    shelf: { slug: 'Shelf_01', h: 1.9 },
    bench: { slug: 'painted_wooden_bench', h: 0.95 },
    trashCan: { slug: 'metal_trash_can', h: 0.95 },
    generator: { slug: 'portable_generator', h: 0.9 },
    crateStack: { slug: 'wooden_crate_01', h: 0.6 },
    palletStack: { slug: 'old_military_crate', h: 0.5 },
    barrier: { slug: 'concrete_road_barrier', h: 0.9 },
    car: { slug: 'covered_car', h: 1.5 },
  },
  construct: {
    crateStack: { slug: 'wooden_crate_01', h: 0.6 },
    palletStack: { slug: 'old_military_crate', h: 0.5 },
    barrel: { slug: 'Barrel_01', h: 0.95 },
    table: { slug: 'WoodenTable_01', h: 0.78 },
    sofa: { slug: 'Sofa_01', h: 0.9 },
    barrier: { slug: 'concrete_road_barrier', h: 0.9 },
    car: { slug: 'covered_car', h: 1.5 },
    generator: { slug: 'portable_generator', h: 0.9 },
    rack: { slug: 'Shelf_01', h: 1.9 },
  },
  backrooms: {
    planter: { slug: 'potted_plant_04', h: 1.2 },
    table: { slug: 'WoodenTable_01', h: 0.78 },
    sofa: { slug: 'Sofa_01', h: 0.9 },
    bench: { slug: 'painted_wooden_bench', h: 0.95 },
    shelf: { slug: 'Shelf_01', h: 1.9 },
    trashCan: { slug: 'metal_trash_can', h: 0.95 },
    coffeeTable: { slug: 'CoffeeTable_01', h: 0.45 },
    cabinet: { slug: 'vintage_cabinet_01', h: 1.8 },
    crateStack: { slug: 'cardboard_box_01', h: 0.8 },
  },
  bazaar: {
    planter: { slug: 'planter_pot_clay', h: 1.1 },
    table: { slug: 'chinese_tea_table', h: 0.78 },
    bench: { slug: 'painted_wooden_bench', h: 0.95 },
    sofa: { slug: 'Sofa_01', h: 0.9 },
    shelf: { slug: 'Shelf_01', h: 1.9 },
    barrel: { slug: 'Barrel_02', h: 0.95 },
    crateStack: { slug: 'wooden_crate_01', h: 0.6 },
  },
  freight: {
    planter: { slug: 'potted_plant_04', h: 1.2 },
    crateStack: { slug: 'wooden_crate_01', h: 0.6 },
    palletStack: { slug: 'old_military_crate', h: 0.5 },
    barrel: { slug: 'Barrel_01', h: 0.95 },
    generator: { slug: 'portable_generator', h: 0.9 },
    shelf: { slug: 'Shelf_01', h: 1.9 },
    bench: { slug: 'painted_wooden_bench', h: 0.95 },
    trashCan: { slug: 'metal_trash_can', h: 0.95 },
    barrier: { slug: 'concrete_road_barrier', h: 0.9 },
    car: { slug: 'covered_car', h: 1.5 },
  },
};

// Additional real furniture swaps for the second photoreal pass.
const EXTRA_FURNITURE = {
  mallparking: {
    counter: { slug: 'painted_wooden_table', h: 0.95 },
    kiosk: { slug: 'CoffeeCart_01', h: 1.6 },
    displayCase: { slug: 'steel_frame_shelves_01', h: 1.8 },
    serverRack: { slug: 'steel_frame_shelves_01', h: 1.9 },
    wardrobe: { slug: 'vintage_cabinet_01', h: 1.8 },
    shutter: { slug: 'rollershutter_door', h: 2.8 },
  },
  construct: {
    deskPod: { slug: 'metal_office_desk', h: 0.79 },
    filing: { slug: 'drawer_cabinet', h: 1.88 },
    rack: { slug: 'steel_frame_shelves_01', h: 1.9 },
  },
  backrooms: {
    deskPod: { slug: 'metal_office_desk', h: 0.79 },
    filing: { slug: 'drawer_cabinet', h: 1.88 },
    serverRack: { slug: 'steel_frame_shelves_01', h: 1.9 },
    counter: { slug: 'painted_wooden_table', h: 0.95 },
    cabinet: { slug: 'vintage_cabinet_01', h: 1.8 },
  },
  bazaar: {
    counter: { slug: 'painted_wooden_table', h: 0.95 },
    sofa: { slug: 'chinese_sofa', h: 0.86 },
    displayCase: { slug: 'steel_frame_shelves_01', h: 1.8 },
  },
  freight: {
    rack: { slug: 'steel_frame_shelves_01', h: 1.9 },
    kiosk: { slug: 'CoffeeCart_01', h: 1.6 },
  },
};

// Scanned food, bowls, vases, frames, clocks, tools and clutter placed on the
// existing tables, counters, shelves and floors.
const EXTRA_PROPS = {
  mallparking: [
    { slug: 'wooden_bowl_01', x: -22.4, z: -13.6, y: 0.78, h: 0.09 },
    { slug: 'carrot_cake', x: -21.9, z: -13.3, y: 0.78, h: 0.1 },
    { slug: 'food_apple_01', x: -20.0, z: -9.8, y: 0.78, h: 0.09 },
    { slug: 'carved_wooden_plate', x: -19.6, z: -9.5, y: 0.78, h: 0.04 },
    { slug: 'hamburger_buns', x: -18.2, z: -14.2, y: 0.78, h: 0.06 },
    { slug: 'wine_bottles_01', x: -18.8, z: -8.0, y: 0.95, h: 0.33 },
    { slug: 'strawberry_chocolate_cake', x: -18.2, z: -8.0, y: 0.95, h: 0.08 },
    { slug: 'ceramic_vase_01', x: 12.6, z: -15.8, y: 1.0, h: 0.4 },
    { slug: 'brass_vase_01', x: 12.6, z: -9.2, y: 1.0, h: 0.69 },
    { slug: 'book_encyclopedia_set_01', x: 7.0, z: -16.5, y: 1.0, h: 0.24 },
    { slug: 'hanging_picture_frame_01', x: 9.0, z: -17.0, y: 2.15, h: 0.84, anchor: 'center' },
    { slug: 'wall_clock', x: 20.0, z: -17.0, y: 2.5, h: 0.32, anchor: 'center' },
    { slug: 'alarm_clock_01', x: 22.8, z: -13.6, y: 1.0, h: 0.13 },
    { slug: 'metal_jerrycan', x: -6.6, z: 17.4, y: 0, h: 0.46 },
    { slug: 'can_rusted', x: -5.4, z: 18.2, y: 0, h: 0.15 },
    { slug: 'metal_toolbox', x: 9.0, z: 25.0, y: 0, h: 0.17 },
    { slug: 'tool_cart', x: 12.6, z: 17.6, y: 0, h: 0.96 },
    { slug: 'ladder_sectioned_01', x: 25.0, z: 25.0, y: 0, h: 2.13, ry: -Math.PI / 2 },
    { slug: 'trashbag', x: 2.2, z: -24.4, y: 0, h: 0.57 },
    { slug: 'cement_bag', x: 13.0, z: 25.4, y: 0, h: 0.18 },
    { slug: 'power_box_01', x: -27.42, z: -15.2, y: 1.6, h: 0.5, anchor: 'center', ry: Math.PI / 2 },
    { slug: 'mounted_fluorescent_lights', x: 0, z: -23.2, y: 4.55, h: 0.05, anchor: 'center' },
    { slug: 'caged_hanging_light', x: -14.2, z: 12.4, y: 3.85, h: 0.75, anchor: 'center' },
    { slug: 'modular_pipes', x: -27.2, z: 20.0, y: 0, h: 2.27, ry: Math.PI / 2 },
  ],
  construct: [
    { slug: 'metal_office_desk', x: -22.2, z: -15.6, y: 0, h: 0.79 },
    { slug: 'drawer_cabinet', x: -25.0, z: -15.6, y: 0, h: 1.88 },
    { slug: 'dining_chair_02', x: -20.8, z: -14.2, y: 0, h: 0.97, ry: 0.4 },
    { slug: 'alarm_clock_01', x: -22.2, z: -15.6, y: 0.79, h: 0.13 },
    { slug: 'book_encyclopedia_set_01', x: -22.6, z: -15.6, y: 0.79, h: 0.24 },
    { slug: 'metal_jerrycan', x: -18.0, z: -2.0, y: 0, h: 0.46 },
    { slug: 'can_rusted', x: -17.4, z: -1.4, y: 0, h: 0.15 },
    { slug: 'metal_toolbox', x: -10.4, z: -2.0, y: 0.5, h: 0.17 },
    { slug: 'tool_cart', x: -24.0, z: 8.0, y: 0, h: 0.96 },
    { slug: 'ladder_sectioned_01', x: -25.0, z: -18.2, y: 0, h: 2.13, ry: Math.PI / 2 },
    { slug: 'trashbag', x: 2.0, z: -3.0, y: 0, h: 0.57 },
    { slug: 'power_box_01', x: -27.42, z: -8.0, y: 1.6, h: 0.5, anchor: 'center', ry: Math.PI / 2 },
    { slug: 'mounted_fluorescent_lights', x: -22.4, z: -15.6, y: 4.4, h: 0.05, anchor: 'center' },
    { slug: 'caged_hanging_light', x: 12.0, z: 8.0, y: 4.1, h: 0.75, anchor: 'center' },
    { slug: 'modular_pipes', x: 27.2, z: -18.0, y: 0, h: 2.27, ry: -Math.PI / 2 },
  ],
  backrooms: [
    { slug: 'alarm_clock_01', x: 8.2, z: -12.2, y: 0.79, h: 0.13 },
    { slug: 'book_encyclopedia_set_01', x: 7.8, z: -12.2, y: 0.79, h: 0.24 },
    { slug: 'wooden_bowl_02', x: 8.6, z: -12.2, y: 0.79, h: 0.07 },
    { slug: 'carved_wooden_plate', x: 8.9, z: -12.2, y: 0.79, h: 0.04 },
    { slug: 'trashbag', x: 2.2, z: -24.0, y: 0, h: 0.57 },
    { slug: 'can_rusted', x: 3.0, z: -23.4, y: 0, h: 0.15 },
    { slug: 'hanging_picture_frame_01', x: 9.0, z: -17.0, y: 2.0, h: 0.84, anchor: 'center' },
    { slug: 'wall_clock', x: 20.0, z: -17.0, y: 2.4, h: 0.32, anchor: 'center' },
    { slug: 'power_box_01', x: -27.42, z: -15.2, y: 1.6, h: 0.5, anchor: 'center', ry: Math.PI / 2 },
    { slug: 'mounted_fluorescent_lights', x: 0, z: -20.0, y: 3.02, h: 0.05, anchor: 'center' },
    { slug: 'caged_hanging_light', x: -9.0, z: -13.6, y: 2.9, h: 0.75, anchor: 'center' },
    { slug: 'modular_pipes', x: -27.2, z: 20.0, y: 0, h: 2.27, ry: Math.PI / 2 },
  ],
  bazaar: [
    { slug: 'wooden_bowl_01', x: -11.2, z: -16.2, y: 0.78, h: 0.09 },
    { slug: 'food_pomegranate_01', x: -10.8, z: -16.0, y: 0.78, h: 0.11 },
    { slug: 'food_pears_asian_01', x: -11.6, z: -16.0, y: 0.78, h: 0.09 },
    { slug: 'carved_wooden_plate', x: -11.2, z: -15.8, y: 0.78, h: 0.04 },
    { slug: 'brass_vase_01', x: -18.2, z: -8.4, y: 0.78, h: 0.69 },
    { slug: 'ceramic_vase_01', x: -18.8, z: -8.4, y: 0.78, h: 0.4 },
    { slug: 'wine_bottles_01', x: -17.6, z: -8.4, y: 0.78, h: 0.33 },
    { slug: 'chinese_console_table', x: -23.4, z: -23.0, y: 0, h: 0.66 },
    { slug: 'chinese_cabinet', x: 23.4, z: 23.0, y: 0, h: 1.8 },
    { slug: 'chinese_sofa', x: 22.2, z: -16.2, y: 0, h: 0.86 },
    { slug: 'vintage_day_bed', x: -11.2, z: 16.2, y: 0, h: 1.13 },
    { slug: 'hanging_picture_frame_02', x: 9.0, z: -17.0, y: 2.1, h: 0.5, anchor: 'center' },
    { slug: 'wall_clock', x: 20.0, z: -17.0, y: 2.4, h: 0.32, anchor: 'center' },
    { slug: 'caged_hanging_light', x: 0, z: 0, y: 3.4, h: 0.75, anchor: 'center' },
    { slug: 'modular_pipes', x: -27.2, z: 20.0, y: 0, h: 2.27, ry: Math.PI / 2 },
  ],
  freight: [
    { slug: 'metal_jerrycan', x: 9.0, z: 25.0, y: 0, h: 0.46 },
    { slug: 'can_rusted', x: 9.8, z: 25.4, y: 0, h: 0.15 },
    { slug: 'metal_toolbox', x: 12.6, z: 17.6, y: 0, h: 0.17 },
    { slug: 'tool_cart', x: 13.0, z: 25.4, y: 0, h: 0.96 },
    { slug: 'ladder_sectioned_01', x: 25.0, z: 25.0, y: 0, h: 2.13, ry: -Math.PI / 2 },
    { slug: 'trashbag', x: 2.0, z: 3.0, y: 0, h: 0.57 },
    { slug: 'cement_bag', x: 3.0, z: 3.6, y: 0, h: 0.18 },
    { slug: 'power_box_01', x: -27.42, z: -8.0, y: 1.6, h: 0.5, anchor: 'center', ry: Math.PI / 2 },
    { slug: 'mounted_fluorescent_lights', x: 0, z: 0, y: 5.0, h: 0.05, anchor: 'center' },
    { slug: 'caged_hanging_light', x: 19.0, z: 0, y: 4.4, h: 0.75, anchor: 'center' },
    { slug: 'modular_pipes', x: -27.2, z: 20.0, y: 0, h: 2.27, ry: Math.PI / 2 },
    { slug: 'wooden_bowl_01', x: 0, z: 0, y: 0.78, h: 0.09 },
    { slug: 'carrot_cake', x: 0.4, z: 0, y: 0.78, h: 0.1 },
  ],
};

// Small real props that hang on walls/ceilings or sit in corners. These are visual
// only; the larger furniture swaps above keep the existing collision footprints.
const CURATED_PROPS = {
  mallparking: [
    { slug: 'hanging_industrial_lamp', x: -18.2, z: -3.1, y: 4.12, h: 0.95, anchor: 'center' },
    { slug: 'hanging_industrial_lamp', x: 18.2, z: -3.1, y: 4.12, h: 0.95, anchor: 'center' },
    { slug: 'hanging_industrial_lamp', x: -14.2, z: 12.4, y: 4.12, h: 0.95, anchor: 'center' },
    { slug: 'hanging_industrial_lamp', x: 14.2, z: 12.4, y: 4.12, h: 0.95, anchor: 'center' },
    { slug: 'industrial_wall_lamp', x: -26.55, z: -11.8, y: 2.6, h: 0.55, anchor: 'center', ry: Math.PI / 2 },
    { slug: 'industrial_wall_lamp', x: 26.55, z: -11.8, y: 2.6, h: 0.55, anchor: 'center', ry: -Math.PI / 2 },
    { slug: 'industrial_wall_lamp', x: -26.55, z: 18.2, y: 2.6, h: 0.55, anchor: 'center', ry: Math.PI / 2 },
    { slug: 'industrial_wall_lamp', x: 26.55, z: 18.2, y: 2.6, h: 0.55, anchor: 'center', ry: -Math.PI / 2 },
    { slug: 'ceiling_fan', x: 9.0, z: -13.6, y: 4.28, h: 0.55, anchor: 'center' },
    { slug: 'ceiling_fan', x: -9.0, z: -13.6, y: 4.28, h: 0.55, anchor: 'center' },
    { slug: 'korean_fire_extinguisher_01', x: -26.4, z: -15.2, y: 0.9, h: 0.75, anchor: 'center', ry: Math.PI / 2 },
    { slug: 'WetFloorSign_01', x: -2.0, z: -20.2, y: 0, h: 0.72 },
    { slug: 'cardboard_box_01', x: 2.2, z: -24.4, y: 0, h: 0.62 },
    { slug: 'wooden_ladder', x: 25.4, z: 25.2, y: 0, h: 1.9, ry: -Math.PI / 2 },
  ],
  construct: [
    { slug: 'hanging_industrial_lamp', x: -22.4, z: -15.6, y: 4.35, h: 1.0, anchor: 'center' },
    { slug: 'hanging_industrial_lamp', x: 12.0, z: 8.0, y: 4.35, h: 1.0, anchor: 'center' },
    { slug: 'industrial_wall_lamp', x: -26.5, z: 2.0, y: 2.7, h: 0.55, anchor: 'center', ry: Math.PI / 2 },
    { slug: 'korean_fire_extinguisher_01', x: -26.4, z: -8.0, y: 0.9, h: 0.75, anchor: 'center', ry: Math.PI / 2 },
    { slug: 'wooden_ladder', x: -25.0, z: -18.2, y: 0, h: 2.2, ry: Math.PI / 2 },
    { slug: 'WetFloorSign_01', x: 2.0, z: -3.0, y: 0, h: 0.72 },
  ],
  backrooms: [
    { slug: 'ceiling_fan', x: -9.0, z: -13.6, y: 2.92, h: 0.5, anchor: 'center' },
    { slug: 'ceiling_fan', x: 9.0, z: 4.0, y: 2.92, h: 0.5, anchor: 'center' },
    { slug: 'WetFloorSign_01', x: -2.0, z: -20.0, y: 0, h: 0.72 },
    { slug: 'cardboard_box_01', x: 2.2, z: -24.0, y: 0, h: 0.62 },
    { slug: 'SchoolChair_01', x: 6.2, z: -13.8, y: 0, h: 0.9, ry: 0.4 },
    { slug: 'SchoolChair_01', x: 8.0, z: -13.8, y: 0, h: 0.9, ry: -0.3 },
    { slug: 'korean_fire_extinguisher_01', x: -26.4, z: -15.2, y: 0.9, h: 0.75, anchor: 'center', ry: Math.PI / 2 },
  ],
  bazaar: [
    { slug: 'Lantern_01', x: -21.0, z: -11.0, y: 3.2, h: 0.8, anchor: 'center' },
    { slug: 'Lantern_01', x: 21.0, z: -11.0, y: 3.2, h: 0.8, anchor: 'center' },
    { slug: 'Lantern_01', x: -21.0, z: 11.0, y: 3.2, h: 0.8, anchor: 'center' },
    { slug: 'Lantern_01', x: 21.0, z: 11.0, y: 3.2, h: 0.8, anchor: 'center' },
    { slug: 'brass_diya_lantern', x: -12.0, z: -9.0, y: 1.0, h: 0.5, anchor: 'center' },
    { slug: 'brass_diya_lantern', x: 12.0, z: 9.0, y: 1.0, h: 0.5, anchor: 'center' },
    { slug: 'wicker_basket_01', x: -23.4, z: -23.0, y: 0, h: 0.5 },
    { slug: 'wicker_basket_01', x: 23.4, z: 23.0, y: 0, h: 0.5 },
    { slug: 'brass_pot_01', x: -18.2, z: -8.4, y: 0.78, h: 0.45, anchor: 'center' },
    { slug: 'chinese_stool', x: -15.0, z: -8.4, y: 0, h: 0.5 },
  ],
  freight: [
    { slug: 'hanging_industrial_lamp', x: -19.0, z: 0, y: 4.55, h: 1.0, anchor: 'center' },
    { slug: 'hanging_industrial_lamp', x: 0, z: 0, y: 4.55, h: 1.0, anchor: 'center' },
    { slug: 'hanging_industrial_lamp', x: 19.0, z: 0, y: 4.55, h: 1.0, anchor: 'center' },
    { slug: 'industrial_wall_lamp', x: -26.5, z: -16.0, y: 2.7, h: 0.55, anchor: 'center', ry: Math.PI / 2 },
    { slug: 'industrial_wall_lamp', x: 26.5, z: 16.0, y: 2.7, h: 0.55, anchor: 'center', ry: -Math.PI / 2 },
    { slug: 'korean_fire_extinguisher_01', x: -26.4, z: -8.0, y: 0.9, h: 0.75, anchor: 'center', ry: Math.PI / 2 },
    { slug: 'wooden_ladder', x: 25.0, z: 25.0, y: 0, h: 2.2, ry: -Math.PI / 2 },
    { slug: 'WetFloorSign_01', x: 2.0, z: 3.0, y: 0, h: 0.72 },
  ],
};

export function initFeatured(api) {
  const { THREE, box, rbox, cyl, sph, plane, addMesh, compactGroup, canvasTex, speckle, cloudStains, mulberry32, makeSignTexture, setupSun, accentHex } = api;
  const { PI } = { PI: Math.PI };
  let B = null, MAT = null, TX = null;
  const sync = () => { const s = api.getState(); B = s.B; MAT = s.MAT; TX = s.TX; };
  const rnd = (a = 1, b) => api.rnd(a, b);
  const rint = (a, b) => api.rint(a, b);
  const stdMat = (key, color, rough = 0.62, metal = 0.18, extra = {}) => {
    if (!B) return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
    if (!B.pm) B.pm = new Map();
    let m = B.pm.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
      B.pm.set(key, m);
    }
    return m;
  };
  const propMat = (key, make) => {
    if (!B) return make();
    if (!B.pm) B.pm = new Map();
    let m = B.pm.get(key);
    if (!m) { m = make(); B.pm.set(key, m); }
    return m;
  };

  function makeFeaturedAssets() {
    const T = {};
    T.asphalt = canvasTex(512, 512, (ctx, k) => {
      ctx.fillStyle = '#1c1f22'; ctx.fillRect(0, 0, k, k);
      cloudStains(ctx, k, k, 22, true); cloudStains(ctx, k, k, 8, false);
      speckle(ctx, k, k, 5200, ['#3a3e42', '#0e1012', '#565b60', '#25292d', '#6a6e70'], 0.5, 2.2);
      ctx.strokeStyle = 'rgba(8,9,10,0.55)'; ctx.lineWidth = 2;
      for (let c = 0; c < 5; c++) {
        let x = rnd(k), y = rnd(k); ctx.beginPath(); ctx.moveTo(x, y);
        for (let i = 0; i < 7; i++) { x += rnd(-36, 36); y += rnd(14, 42); ctx.lineTo(x, y); }
        ctx.stroke();
      }
      for (let i = 0; i < 5; i++) {
        const x = rnd(k), y = rnd(k), r = rnd(22, 70);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(6,7,8,0.42)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
    });
    T.mallTile = canvasTex(512, 512, (ctx, k) => {
      const n = 4, cs = k / n;
      ctx.fillStyle = '#3a3832'; ctx.fillRect(0, 0, k, k);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const alt = (y * n + x) % 7 === 3;
        const l = alt ? 40 : 62 + rint(-5, 5);
        ctx.fillStyle = alt ? `hsl(38 24% ${l}%)` : `hsl(${40 + rint(-6, 6)} 16% ${l}%)`;
        ctx.fillRect(x * cs + 4, y * cs + 4, cs - 8, cs - 8);
        const g = ctx.createLinearGradient(x * cs, y * cs, (x + 1) * cs, (y + 1) * cs);
        g.addColorStop(0, 'rgba(255,246,224,0.22)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.16)');
        ctx.fillStyle = g; ctx.fillRect(x * cs + 4, y * cs + 4, cs - 8, cs - 8);
      }
      speckle(ctx, k, k, 700, ['#efe4cb', '#5a5246', '#8f7a5c'], 0.6, 2.4);
      cloudStains(ctx, k, k, 14, true);
    });
    T.cinema = canvasTex(256, 256, (ctx, k) => {
      ctx.fillStyle = '#4a1218'; ctx.fillRect(0, 0, k, k);
      speckle(ctx, k, k, 3600, ['#7a1e26', '#2a080c', '#b8903c', '#5c161d'], 0.6, 2.0);
      ctx.strokeStyle = 'rgba(216,178,92,0.35)'; ctx.lineWidth = 2;
      for (let i = 0; i < 8; i++) { ctx.beginPath(); ctx.moveTo(i * 32, 0); ctx.lineTo(i * 32 + 24, k); ctx.stroke(); }
    });
    T.carpetTeal = canvasTex(256, 256, (ctx, k) => {
      ctx.fillStyle = '#1e4c50'; ctx.fillRect(0, 0, k, k);
      speckle(ctx, k, k, 4200, ['#2f7074', '#123136', '#4e9a96', '#d8b25a'], 0.6, 2.0);
      cloudStains(ctx, k, k, 5, true);
    });
    T.carpetYellow = canvasTex(256, 256, (ctx, k) => {
      ctx.fillStyle = '#a48f3d'; ctx.fillRect(0, 0, k, k);
      speckle(ctx, k, k, 5200, ['#c2ad55', '#7d6a2a', '#d8c46a', '#6e5c22'], 0.6, 2.0);
      cloudStains(ctx, k, k, 5, true);
    });
    T.linoleum = canvasTex(256, 256, (ctx, k) => {
      const n = 4, cs = k / n;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        ctx.fillStyle = `hsl(${48 + rint(-4, 4)} ${20 + rint(-4, 6)}% ${60 + rint(-5, 5)}%)`;
        ctx.fillRect(x * cs, y * cs, cs, cs);
        ctx.strokeStyle = 'rgba(86,76,42,0.45)'; ctx.lineWidth = 2; ctx.strokeRect(x * cs + 1, y * cs + 1, cs - 2, cs - 2);
      }
      speckle(ctx, k, k, 600, ['#e9dfb4', '#7d7142'], 0.5, 1.8);
    });
    T.pool = canvasTex(512, 512, (ctx, k) => {
      const n = 6, cs = k / n;
      ctx.fillStyle = '#2b7c8a'; ctx.fillRect(0, 0, k, k);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        ctx.fillStyle = `hsl(${186 + rint(-6, 6)} ${42 + rint(-8, 8)}% ${58 + rint(-6, 8)}%)`;
        ctx.fillRect(x * cs + 3, y * cs + 3, cs - 6, cs - 6);
        const g = ctx.createLinearGradient(x * cs, y * cs, (x + 1) * cs, (y + 1) * cs);
        g.addColorStop(0, 'rgba(255,255,255,0.32)'); g.addColorStop(0.45, 'rgba(255,255,255,0.04)'); g.addColorStop(1, 'rgba(0,30,40,0.18)');
        ctx.fillStyle = g; ctx.fillRect(x * cs + 3, y * cs + 3, cs - 6, cs - 6);
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 3;
      for (let i = 0; i < 7; i++) {
        ctx.beginPath();
        for (let x = 0; x <= k; x += 16) { const y = i * 68 + Math.sin(x * 0.03 + i * 1.7) * 9; if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
        ctx.stroke();
      }
      speckle(ctx, k, k, 400, ['#eaffff', '#1c6a78'], 0.5, 2.2);
    });
    T.cobble = canvasTex(512, 512, (ctx, k) => {
      ctx.fillStyle = '#211c18'; ctx.fillRect(0, 0, k, k);
      const rows = 8, cs = k / rows;
      for (let r = 0; r < rows; r++) {
        const off = (r % 2) * cs * 0.5;
        for (let c = -1; c <= rows; c++) {
          const x = c * cs + off + rint(-4, 4), y = r * cs + rint(-3, 3);
          ctx.fillStyle = `hsl(${28 + rint(-8, 10)} ${14 + rint(-6, 8)}% ${32 + rint(-8, 12)}%)`;
          ctx.beginPath(); ctx.roundRect(x + 5, y + 5, cs - 10, cs - 10, 10); ctx.fill();
          ctx.fillStyle = 'rgba(255,230,190,0.08)'; ctx.beginPath(); ctx.roundRect(x + 9, y + 8, cs - 22, cs * 0.3, 6); ctx.fill();
        }
      }
      cloudStains(ctx, k, k, 14, true);
    });
    T.plazaWarm = canvasTex(512, 512, (ctx, k) => {
      ctx.fillStyle = '#2a1f17'; ctx.fillRect(0, 0, k, k);
      const cell = 64;
      for (let y = 0; y < k / cell; y++) for (let x = -1; x <= k / cell; x++) {
        const hx = x * cell + (y % 2) * cell * 0.5, hy = y * cell;
        ctx.fillStyle = `hsl(${24 + rint(-6, 10)} ${28 + rint(-8, 10)}% ${36 + rint(-7, 10)}%)`;
        ctx.fillRect(hx + 2, hy + 2, cell - 4, cell - 4);
      }
      speckle(ctx, k, k, 1400, ['#d8a26a', '#4a3020', '#8a5a3a'], 0.6, 2.4);
      cloudStains(ctx, k, k, 10, true);
    });
    T.stoneWarm = canvasTex(512, 512, (ctx, k) => {
      const n = 4, cs = k / n;
      ctx.fillStyle = '#3a2e22'; ctx.fillRect(0, 0, k, k);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        ctx.fillStyle = `hsl(${30 + rint(-6, 8)} ${20 + rint(-5, 8)}% ${46 + rint(-7, 8)}%)`;
        ctx.fillRect(x * cs + 3, y * cs + 3, cs - 6, cs - 6);
      }
      speckle(ctx, k, k, 1300, ['#e2c59c', '#4c3a28', '#9c7b56'], 0.6, 2.4);
      cloudStains(ctx, k, k, 12, true);
    });
    T.grass = canvasTex(512, 512, (ctx, k) => {
      ctx.fillStyle = '#4f6e34'; ctx.fillRect(0, 0, k, k);
      for (let i = 0; i < 9000; i++) {
        const x = rnd(k), y = rnd(k), h = rnd(4, 11);
        ctx.strokeStyle = ['#3d5a28', '#6f8f45', '#89a457', '#2f4a20', '#5c7c3a'][rint(0, 4)];
        ctx.lineWidth = rnd(0.8, 2.0); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + rnd(-3, 3), y - h); ctx.stroke();
      }
      cloudStains(ctx, k, k, 16, true);
    });
    T.grassNight = canvasTex(256, 256, (ctx, k) => {
      ctx.fillStyle = '#1c3a2a'; ctx.fillRect(0, 0, k, k);
      speckle(ctx, k, k, 5200, ['#2a5238', '#11261a', '#3a6a44', '#0c1a12'], 0.6, 2.2);
    });
    T.dirt = canvasTex(512, 512, (ctx, k) => {
      ctx.fillStyle = '#5c4a34'; ctx.fillRect(0, 0, k, k);
      speckle(ctx, k, k, 4200, ['#7a6344', '#3c2f20', '#9a825c', '#2a2118'], 0.6, 3.0);
      cloudStains(ctx, k, k, 16, true);
      for (let i = 0; i < 6; i++) {
        const x = rnd(k), y = rnd(k), r = rnd(18, 62);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(20,14,8,0.4)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
    });
    T.ballast = canvasTex(512, 512, (ctx, k) => {
      ctx.fillStyle = '#3a3b3d'; ctx.fillRect(0, 0, k, k);
      speckle(ctx, k, k, 9000, ['#6a6c70', '#222426', '#8a8c8e', '#4a4c50', '#18191b'], 1.2, 4.2);
      cloudStains(ctx, k, k, 12, true);
    });
    T.frost = canvasTex(256, 256, (ctx, k) => {
      const n = 4, cs = k / n;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        ctx.fillStyle = `hsl(${196 + rint(-6, 6)} ${22 + rint(-5, 8)}% ${70 + rint(-5, 6)}%)`;
        ctx.fillRect(x * cs + 2, y * cs + 2, cs - 4, cs - 4);
      }
      speckle(ctx, k, k, 700, ['#f4fbff', '#8fb4c4'], 0.5, 2.0);
      cloudStains(ctx, k, k, 6, true);
    });
    T.brick = canvasTex(512, 512, (ctx, k) => {
      ctx.fillStyle = '#3a3028'; ctx.fillRect(0, 0, k, k);
      const bh = 32, bw = 96;
      for (let r = 0; r < k / bh; r++) for (let c = -1; c <= k / bw; c++) {
        const x = c * bw + (r % 2) * bw * 0.5, y = r * bh;
        ctx.fillStyle = `hsl(${12 + rint(-5, 8)} ${28 + rint(-8, 10)}% ${30 + rint(-6, 8)}%)`;
        ctx.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      }
      speckle(ctx, k, k, 900, ['#b8825c', '#2a1c14'], 0.5, 2.2);
      cloudStains(ctx, k, k, 10, true);
    });
    T.corr = canvasTex(256, 256, (ctx, k) => {
      ctx.fillStyle = '#8a9096'; ctx.fillRect(0, 0, k, k);
      for (let x = 0; x < k; x += 16) {
        const g = ctx.createLinearGradient(x, 0, x + 16, 0);
        g.addColorStop(0, 'rgba(0,0,0,0.34)'); g.addColorStop(0.35, 'rgba(255,255,255,0.18)'); g.addColorStop(0.6, 'rgba(255,255,255,0.05)'); g.addColorStop(1, 'rgba(0,0,0,0.34)');
        ctx.fillStyle = g; ctx.fillRect(x, 0, 16, k);
      }
      speckle(ctx, k, k, 500, ['#c8ccd0', '#3a3e42'], 0.5, 2.0);
      cloudStains(ctx, k, k, 8, true);
    });
    T.wallpaper = canvasTex(512, 512, (ctx, k) => {
      ctx.fillStyle = '#c8b34e'; ctx.fillRect(0, 0, k, k);
      for (let x = 0; x < k; x += 32) {
        ctx.fillStyle = 'rgba(255,244,180,0.16)'; ctx.fillRect(x, 0, 12, k);
        ctx.fillStyle = 'rgba(110,92,26,0.16)'; ctx.fillRect(x + 12, 0, 3, k);
      }
      speckle(ctx, k, k, 900, ['#e0cc6a', '#a08c36', '#8a7a2e'], 0.6, 2.4);
      cloudStains(ctx, k, k, 18, true);
      ctx.fillStyle = 'rgba(92,78,26,0.14)'; ctx.fillRect(0, k - 46, k, 46);
    });
    T.ceilYellow = canvasTex(512, 512, (ctx, k) => {
      const n = 4, cs = k / n;
      ctx.fillStyle = '#6a6238'; ctx.fillRect(0, 0, k, k);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        ctx.fillStyle = `hsl(${52 + rint(-4, 4)} 38% ${70 + rint(-4, 4)}%)`;
        ctx.fillRect(x * cs + 5, y * cs + 5, cs - 10, cs - 10);
        for (let d = 0; d < 140; d++) { ctx.fillStyle = 'rgba(90,80,44,0.5)'; ctx.fillRect(x * cs + 10 + rnd(cs - 20), y * cs + 10 + rnd(cs - 20), 2, 2); }
      }
      cloudStains(ctx, k, k, 8, true);
    });
    T.wallConc = canvasTex(512, 512, (ctx, k) => {
      ctx.fillStyle = '#7e8489'; ctx.fillRect(0, 0, k, k);
      cloudStains(ctx, k, k, 24, true); cloudStains(ctx, k, k, 12, false);
      speckle(ctx, k, k, 2400, ['#a2a8ad', '#4c5257', '#8a9095', '#383d42'], 0.5, 2.8);
      ctx.strokeStyle = 'rgba(20,22,24,0.45)'; ctx.lineWidth = 3;
      for (let y = 0; y < k; y += 128) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(k, y); ctx.stroke(); }
      for (let y = 64; y < k; y += 128) for (let x = 64; x < k; x += 128) {
        const rg = ctx.createRadialGradient(x, y, 0, x, y, 7); rg.addColorStop(0, 'rgba(14,15,16,0.75)'); rg.addColorStop(1, 'rgba(14,15,16,0)');
        ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(x, y, 7, 0, PI * 2); ctx.fill();
      }
      for (let x = 0; x < k; x += 256) { ctx.fillStyle = 'rgba(16,18,20,0.45)'; ctx.fillRect(x, 0, 3, k); }
    });
    T.hazard = canvasTex(128, 128, (ctx, k) => {
      ctx.fillStyle = '#d8b02c'; ctx.fillRect(0, 0, k, k);
      ctx.fillStyle = '#17181a';
      for (let i = -k; i < k * 2; i += 48) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 24, 0); ctx.lineTo(i + 24 + k, k); ctx.lineTo(i + k, k); ctx.closePath(); ctx.fill();
      }
      speckle(ctx, k, k, 260, ['#2a2a2a', '#8a7a2a'], 0.6, 2.2);
    });

    const std = (color, rough = 0.65, metal = 0.15, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
    const emis = (hex, inten = 2.4) => new THREE.MeshStandardMaterial({ color: 0x101010, emissive: hex, emissiveIntensity: inten, roughness: 0.35, toneMapped: false });
    const M = {
      wallMain: std(0xffffff, 0.86, 0.04, { map: T.wallConc, bumpMap: T.wallConc, bumpScale: 0.035 }),
      wallDark: std(0x7a8086, 0.78, 0.08, { map: T.wallConc, bumpMap: T.wallConc, bumpScale: 0.03 }),
      wallPaint: std(0xc4bfae, 0.85, 0.03, { map: T.wallpaper }),
      wallBrick: std(0xffffff, 0.86, 0.04, { map: T.brick, bumpMap: T.brick, bumpScale: 0.04 }),
      wallCorr: std(0x9aa1a8, 0.5, 0.55, { map: T.corr, bumpMap: T.corr, bumpScale: 0.05 }),
      wallCorrDark: std(0x535b64, 0.52, 0.55, { map: T.corr, bumpMap: T.corr, bumpScale: 0.05 }),
      trim: MAT.foundryTrim, dark: MAT.foundryFrame, yellow: MAT.yellowPaint, concrete: std(0xb8bcc0, 0.82, 0.06, { map: T.wallConc }),
      hazard: std(0xffffff, 0.6, 0.15, { map: T.hazard }),
      steel: MAT.steel, rubber: MAT.rubber, glass: MAT.glassDark, chrome: MAT.metalLight, black: MAT.blackMetal,
      glowCool: emis(0xd8f2ff, 3.6), glowWarm: emis(0xffe2ac, 3.2), glowYellow: emis(0xfff0a0, 3.4), glowRed: emis(0xff3b2a, 3.0), glowGreen: emis(0x6cf08a, 2.6),
      lanternOrange: emis(0xffa23c, 3.0), lanternRed: emis(0xff5238, 2.8), lanternGold: emis(0xffd36a, 3.2), lanternTeal: emis(0x64e8d8, 2.6),
      plinth: std(0x2a2d31, 0.7, 0.25), whiteLine: std(0xd8d6cc, 0.72, 0.05, { transparent: true, opacity: 0.8 }),
      trimYellow: std(0xd8b248, 0.62, 0.15, { transparent: true, opacity: 0.85 }),
      rope: std(0x1c1a17, 0.9, 0.05),
      corrTint: (color) => propMat('corr:' + color, () => std(color, 0.58, 0.45, { map: T.corr, bumpMap: T.corr, bumpScale: 0.05 })),
    };
    const phWall = (slug, opts) => makePHMaterial(slug, { repeat: [1, 1], ...opts });
    const phOverrides = {
      wallMain: phWall('concrete_wall_006', { color: 0xc8ccd0, roughness: 0.86, metalness: 0.03, pom: 0.02, tile: 2.4 }),
      wallDark: phWall('concrete_wall_004', { color: 0xbfc4cb, roughness: 0.82, metalness: 0.04, pom: 0.02, tile: 2.6 }),
      wallPaint: phWall('decrepit_wallpaper', { color: 0xd8c878, roughness: 0.9, metalness: 0.02, pom: 0.015, tile: 2.2 }),
      wallBrick: phWall('brick_wall_10', { color: 0xffffff, roughness: 0.86, metalness: 0.03, pom: 0.025, tile: 2.2 }),
      wallCorr: phWall('corrugated_iron', { color: 0xb8c0c8, roughness: 0.5, metalness: 0.55, pom: 0.02, tile: 2.0 }),
      wallCorrDark: phWall('corrugated_iron', { color: 0x74808c, roughness: 0.55, metalness: 0.5, pom: 0.02, tile: 2.0 }),
      concrete: phWall('concrete_wall_006', { color: 0xb8bcc0, roughness: 0.84, metalness: 0.03, pom: 0.02, tile: 2.4 }),
      plinth: phWall('metal_plate', { color: 0x2a2d31, roughness: 0.6, metalness: 0.4, pom: 0.015, tile: 1.6 }),
      trim: phWall('metal_plate', { color: 0x6a7078, roughness: 0.5, metalness: 0.55, pom: 0.012, tile: 1.4 }),
    };
    for (const [key, mat] of Object.entries(phOverrides)) if (mat) M[key] = mat;
    const oldCorrTint = M.corrTint;
    M.corrTint = (color) => propMat('phCorr:' + color, () => makePHMaterial('container_side', {
      repeat: [2, 1], color, roughness: 0.55, metalness: 0.45, pom: 0.02, tile: 2.2,
    }) || oldCorrTint(color));
    return { T, M };
  }

  function featuredFloorMat(kind, room, w, d, fm) {
    const T = fm.T;
    const phSpec = PH_FLOORS[kind];
    if (phSpec) {
      const phMat = makePHFloorMaterial(phSpec.slug, w, d, phSpec);
      if (phMat) return phMat;
    }
    const pick = {
      asphalt: [T.asphalt, 3.6, 0xffffff, 0.78, 0.05, 0.04],
      concrete: [T.wallConc, 4.2, 0xc8c8c8, 0.76, 0.08, 0.035],
      dirt: [T.dirt, 4.4, 0xffffff, 0.96, 0.0, 0.04],
      grass: [T.grass, 4.6, 0xffffff, 0.97, 0.0, 0.02],
      grassNight: [T.grassNight, 3.4, 0xffffff, 0.97, 0.0, 0.02],
      sand: [T.dirt, 4.0, 0xd8c4a0, 0.95, 0.0, 0.04],
      ballast: [T.ballast, 2.8, 0xffffff, 0.95, 0.02, 0.05],
      mallTile: [T.mallTile, 3.2, 0xf2ead8, 0.3, 0.12, 0.02],
      cinema: [T.cinema, 3.0, 0xffffff, 0.95, 0.0, 0.02],
      carpetTeal: [T.carpetTeal, 2.8, 0xffffff, 0.96, 0.0, 0.02],
      carpetYellow: [T.carpetYellow, 2.6, 0xffffff, 0.97, 0.0, 0.02],
      linoleum: [T.linoleum, 3.2, 0xffffff, 0.36, 0.1, 0.02],
      pool: [T.pool, 3.6, 0xffffff, 0.18, 0.22, 0.02],
      cobble: [T.cobble, 3.0, 0xffffff, 0.82, 0.06, 0.045],
      plazaWarm: [T.plazaWarm, 3.6, 0xffffff, 0.72, 0.08, 0.035],
      stoneWarm: [T.stoneWarm, 3.4, 0xffffff, 0.7, 0.1, 0.035],
      frost: [T.frost, 3.0, 0xf2fbff, 0.3, 0.15, 0.02],
      platformTile: [T.stoneWarm, 3.4, 0xa8b0b8, 0.55, 0.2, 0.035],
      tile: [T.frost, 3.2, 0xe8e4dc, 0.38, 0.12, 0.02],
      plate: [T.asphalt, 4.0, 0x9aa4ae, 0.5, 0.45, 0.035],
      wood: [T.plazaWarm, 2.8, 0xc89a64, 0.62, 0.06, 0.03],
    };
    const cfg = pick[kind] || pick.concrete;
    const map = cfg[0].clone();
    map.needsUpdate = true;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(Math.max(1, w / cfg[1]), Math.max(1, d / cfg[1]));
    return new THREE.MeshStandardMaterial({ color: cfg[2], map, bumpMap: map, bumpScale: cfg[5], roughness: cfg[3], metalness: cfg[4] });
  }

  function scaleBoxUV(geo, w, h, d, tile) {
    const pos = geo.attributes.position;
    const nor = geo.attributes.normal;
    const uv = geo.attributes.uv;
    if (!pos || !nor || !uv) return;
    const t = Math.max(0.25, tile || 2.6);
    for (let i = 0; i < pos.count; i++) {
      const nx = Math.abs(nor.getX(i));
      const ny = Math.abs(nor.getY(i));
      let su, sv;
      if (ny > 0.5) { su = w; sv = d; }
      else if (nx > 0.5) { su = d; sv = h; }
      else { su = w; sv = h; }
      uv.setXY(i, uv.getX(i) * su / t, uv.getY(i) * sv / t);
    }
    uv.needsUpdate = true;
  }


// Third clutter pass: paint cans, spray bottles, boards, tools, pipes, debris and puddles.
const CLUTTER_PROPS = {
  mallparking: [
    { slug: 'spray_paint_bottles', x: -24.4, z: -13.6, y: 0, h: 0.24, ry: 0.4 },
    { slug: 'spray_paint_bottles_02', x: -23.7, z: -14.2, y: 0, h: 0.24, ry: 0.9 },
    { slug: 'small_oil_can_01', x: -23.0, z: -14.4, y: 0, h: 0.3, ry: 0.2 },
    { slug: 'russian_food_cans_01', x: -21.0, z: -9.4, y: 0.78, h: 0.12 },
    { slug: 'lubricant_spray', x: 12.6, z: 17.8, y: 0, h: 0.22, ry: 0.3 },
    { slug: 'hand_truck', x: -15.0, z: 20.0, y: 0, h: 1.2, ry: 0.3 },
    { slug: 'standing_chalkboard_01', x: -22.2, z: -8.0, y: 0, h: 1.1, ry: 0.4 },
    { slug: 'bark_debris_01', x: 20.0, z: 24.0, y: 0, h: 0.3, ry: 0.7 },
    { slug: 'wooden_cutting_board', x: -19.2, z: -8.4, y: 0.95, h: 0.04 },
    { slug: 'clipboard', x: 8.6, z: -13.0, y: 1.0, h: 0.25, ry: 0.5 },
    { slug: 'water_manhole_cover', x: 0, z: -6.0, y: 0, h: 0.06 },
    { slug: 'sledgehammer_01', x: 9.0, z: 25.4, y: 0, h: 0.85, ry: 0.5 },
    { slug: 'concrete_road_barrier_02', x: 20.0, z: 18.0, y: 0, h: 0.85, ry: 0.2 },
    { slug: 'modular_industrial_pipes_01', x: -27.0, z: -5.0, y: 0, h: 2.0, ry: Math.PI / 2 },
    { slug: 'modular_pipes_plastic_01', x: 27.0, z: 5.0, y: 0, h: 1.4, ry: -Math.PI / 2 },
    { slug: 'pipe_wrench', x: 8.8, z: 25.0, y: 0.17, h: 0.3, ry: 0.6 },
    { slug: 'handsaw_wood', x: -19.2, z: -8.0, y: 0.95, h: 0.5, ry: 1.2 },
  ],
  construct: [
    { slug: 'bark_debris_01', x: -10.0, z: 2.0, y: 0, h: 0.25, ry: 0.4 },
    { slug: 'bark_debris_01', x: 14.0, z: -4.0, y: 0, h: 0.3, ry: 1.1 },
    { slug: 'spray_paint_bottles_02', x: -22.2, z: -15.6, y: 0.79, h: 0.24, ry: 0.5 },
    { slug: 'small_oil_can_01', x: -24.6, z: -15.6, y: 0, h: 0.3, ry: 0.2 },
    { slug: 'standing_chalkboard_01', x: -20.0, z: -20.0, y: 0, h: 1.1, ry: 0.3 },
    { slug: 'hand_truck', x: -12.0, z: -18.0, y: 0, h: 1.2, ry: 0.5 },
    { slug: 'concrete_road_barrier_02', x: 4.0, z: -2.0, y: 0, h: 0.85, ry: 0.2 },
    { slug: 'sledgehammer_01', x: -10.0, z: -2.0, y: 0, h: 0.85, ry: 0.4 },
    { slug: 'modular_industrial_pipes_01', x: 27.0, z: -8.0, y: 0, h: 2.0, ry: -Math.PI / 2 },
    { slug: 'modular_pipes_plastic_01', x: -27.0, z: 8.0, y: 0, h: 1.4, ry: Math.PI / 2 },
    { slug: 'handsaw_wood', x: -22.6, z: -15.2, y: 0.79, h: 0.5, ry: 0.9 },
    { slug: 'hand_plane_no4', x: -22.0, z: -15.2, y: 0.79, h: 0.2, ry: 0.4 },
  ],
  backrooms: [
    { slug: 'spray_paint_bottles', x: 8.6, z: -12.2, y: 0.79, h: 0.24, ry: 0.5 },
    { slug: 'small_oil_can_01', x: 9.4, z: -12.2, y: 0.79, h: 0.3, ry: 0.2 },
    { slug: 'lubricant_spray', x: 2.2, z: -24.0, y: 0, h: 0.22, ry: 0.7 },
    { slug: 'standing_chalkboard_01', x: 0.0, z: -20.5, y: 0, h: 1.1, ry: 0.3 },
    { slug: 'hand_truck', x: 12.0, z: 4.0, y: 0, h: 1.2, ry: 0.5 },
    { slug: 'clipboard', x: 8.0, z: -11.9, y: 0.79, h: 0.25, ry: 0.8 },
    { slug: 'modular_industrial_pipes_01', x: -27.0, z: -5.0, y: 0, h: 2.0, ry: Math.PI / 2 },
    { slug: 'sledgehammer_01', x: 3.0, z: -23.4, y: 0, h: 0.85, ry: 0.6 },
    { slug: 'bark_debris_01', x: -14.0, z: 4.0, y: 0, h: 0.22, ry: 0.9 },
  ],
  bazaar: [
    { slug: 'spray_paint_bottles_02', x: -11.2, z: -16.2, y: 0.78, h: 0.24, ry: 0.7 },
    { slug: 'small_oil_can_01', x: -11.6, z: -16.4, y: 0, h: 0.3, ry: 0.4 },
    { slug: 'russian_food_cans_01', x: -11.2, z: -15.8, y: 0.78, h: 0.12 },
    { slug: 'wooden_cutting_board', x: -11.4, z: -16.4, y: 0.78, h: 0.04 },
    { slug: 'hand_truck', x: 12.0, z: 15.0, y: 0, h: 1.2, ry: 0.4 },
    { slug: 'standing_chalkboard_01', x: 0.0, z: 8.0, y: 0, h: 1.1, ry: 0.2 },
    { slug: 'clipboard', x: -18.2, z: -8.0, y: 0.78, h: 0.25, ry: 0.6 },
    { slug: 'modular_industrial_pipes_01', x: 27.0, z: 5.0, y: 0, h: 2.0, ry: -Math.PI / 2 },
    { slug: 'pipe_wrench', x: -10.8, z: -16.0, y: 0.78, h: 0.3, ry: 0.3 },
    { slug: 'handsaw_wood', x: 12.4, z: 15.2, y: 0, h: 0.5, ry: 0.8 },
  ],
  freight: [
    { slug: 'spray_paint_bottles', x: 9.0, z: -2.0, y: 0, h: 0.24, ry: 0.2 },
    { slug: 'small_oil_can_01', x: 9.6, z: -1.4, y: 0, h: 0.3, ry: 0.6 },
    { slug: 'lubricant_spray', x: 12.6, z: 17.6, y: 0, h: 0.22, ry: 0.9 },
    { slug: 'hand_truck', x: -14.0, z: 10.0, y: 0, h: 1.2, ry: 0.3 },
    { slug: 'standing_chalkboard_01', x: 2.0, z: 8.0, y: 0, h: 1.1, ry: 0.2 },
    { slug: 'concrete_road_barrier_02', x: -10.0, z: 20.0, y: 0, h: 0.85, ry: 0.2 },
    { slug: 'bark_debris_01', x: 20.0, z: 20.0, y: 0, h: 0.25, ry: 0.5 },
    { slug: 'sledgehammer_01', x: 10.0, z: 4.0, y: 0, h: 0.85, ry: 0.6 },
    { slug: 'modular_industrial_pipes_01', x: 27.0, z: 10.0, y: 0, h: 2.0, ry: -Math.PI / 2 },
    { slug: 'modular_pipes_plastic_01', x: -27.0, z: 10.0, y: 0, h: 1.4, ry: Math.PI / 2 },
    { slug: 'hand_plane_no4', x: 12.6, z: 17.4, y: 0, h: 0.2, ry: 0.4 },
    { slug: 'adjustable_wrench', x: 9.2, z: 25.0, y: 0, h: 0.25, ry: 0.3 },
  ],
};

  // Restored core layout builder. The photoreal pass layers real PBR walls/floors,
  // CC0 furniture, room details and props on top of this original geometry.
  function buildFeaturedSceneLegacy(Q, ce, fe) {
    const e = THREE, g = PI, x = B;
    const M = sync, L = makeFeaturedAssets, R = featuredFloorMat;
    const T = stdMat, A = propMat, d = makeSignTexture, h = mulberry32;
    const t = box, s = cyl, r = sph;
    const i = api;
    M();
    const U = x.cfg.featured,
      _ = L();
    (x.fm = _), (x.fextra = Object.values(_.T));
    const I = _.T,
      V = _.M,
      se = x.map;
    se.decor;
    const $ = new e.Group();
    ($.name = "featured-" + U),
      Q.add($),
      U === "construct"
        ? ((fe.background = new e.Color(8826064)),
          (fe.fog = new e.Fog(12899288, 44, 112)))
        : U === "bazaar"
          ? ((fe.background = new e.Color(461598)),
            (fe.fog = new e.Fog(1184816, 28, 82)))
          : U === "mallparking"
            ? ((fe.background = new e.Color(329738)),
              (fe.fog = new e.Fog(593168, 24, 72)))
            : U === "freight"
              ? ((fe.background = new e.Color(330002)),
                (fe.fog = new e.Fog(791328, 26, 80)))
              : ((fe.background = new e.Color(1577994)),
                (fe.fog = new e.Fog(2827277, 20, 58)));
    const D = (F, J, z, oe, ne, ue, Re) => {
        const We = J - F,
          ze = oe - z,
          k = new e.Mesh(new e.PlaneGeometry(We, ze), R(ne, ue, We, ze, _));
        (k.rotation.x = -g / 2),
          k.position.set((F + J) / 2, 0.004 + Re, (z + oe) / 2),
          (k.receiveShadow = !0),
          $.add(k);
      },
      ye = se.corridorFloor || "concrete";
    x.corridor.forEach((F, J) => D(F.x1, F.x2, F.z1, F.z2, ye, null, J * 7e-4)),
      x.rooms.forEach((F, J) =>
        D(
          F.x1,
          F.x2,
          F.z1,
          F.z2,
          F.floor,
          F,
          (x.corridor.length + J) * 7e-4 + 3e-4,
        ),
      );
    const H = new e.Mesh(
      new e.PlaneGeometry(60, 60),
      new e.MeshStandardMaterial({ color: 526603, roughness: 1 }),
    );
    (H.rotation.x = -g / 2), (H.position.y = -0.03), $.add(H);
    const W = (F, J, z, oe, ne, ue = 0, Re = 0.035) => {
      const We = new e.Mesh(new e.PlaneGeometry(F, J), z);
      return (
        (We.rotation.x = -g / 2),
        (We.rotation.z = ue),
        We.position.set(oe, Re, ne),
        (We.receiveShadow = !0),
        $.add(We),
        We
      );
    };
    if (U === "mallparking") {
      const F = x.rooms.filter((J) => J.floor === "asphalt");
      for (const J of F) {
        const z = J.z2 - J.z1,
          oe = J.z1 < 0,
          ne = V.whiteLine,
          ue = V.trimYellow,
          Re = J.x1 + 1.2,
          We = J.x2 - 1.2,
          ze = Math.min(4.4, z * 0.46),
          k = oe ? J.z1 + 0.6 + ze / 2 : J.z2 - 0.6 - ze / 2;
        for (let pe = Re; pe <= We + 0.01; pe += 2.72)
          W(0.1, ze, ne, Math.min(pe, We), k, 0, 0.034);
        W(
          0.22,
          1.5,
          ue,
          (J.x1 + J.x2) / 2 + 3.4,
          oe ? J.z2 - 2 : J.z1 + 2,
          0,
          0.034,
        );
        const P = new e.Mesh(new e.CircleGeometry(0.42, 3), ue);
        (P.rotation.x = -g / 2),
          (P.rotation.z = oe ? 0 : g),
          P.position.set(
            (J.x1 + J.x2) / 2 + 3.4,
            0.035,
            oe ? J.z2 - 2.75 : J.z1 + 2.75,
          ),
          $.add(P);
      }
      for (let J = -25; J <= 25; J += 4.2)
        W(2.2, 0.12, V.trimYellow, J, -3.1, 0, 0.034),
          W(2.2, 0.12, V.trimYellow, J, 12.5, 0, 0.034);
      for (let J = 0.6; J <= 26; J += 4.2)
        W(0.12, 2.2, V.trimYellow, 0, J, 0, 0.034);
      for (const [J, z, oe] of [
        [-12.4, 3.6, 1.4],
        [8.8, 3, 1.1],
        [-9.2, 22.2, 1.5],
        [14.6, 24, 1.2],
        [-20.4, 22.8, 1.3],
        [12.2, 8.4, 1],
      ]) {
        const ne = new e.Mesh(
          new e.CircleGeometry(oe, 18),
          A(
            "oilPuddle",
            () =>
              new e.MeshStandardMaterial({
                color: 526602,
                roughness: 0.18,
                metalness: 0.2,
                transparent: !0,
                opacity: 0.55,
              }),
          ),
        );
        (ne.rotation.x = -g / 2), ne.position.set(J, 0.038, z), $.add(ne);
      }
      for (const [J, z] of [
        [-8.4, 4.6],
        [8.8, 4.6],
        [-8.8, 21.2],
        [8.8, 21.2],
      ]) {
        t($, 0.9, 0.02, 0.5, V.plinth, J, 0.03, z, { cast: !1 });
        for (let oe = -3; oe <= 3; oe++)
          t($, 0.05, 0.035, 0.46, V.dark, J + oe * 0.11, 0.035, z, {
            cast: !1,
          });
      }
      t($, 6.4, 0.24, 1.5, V.concrete, 0, 4.16, -23.2, { cast: !0 }),
        t($, 6.2, 0.08, 1.3, V.glowCool, 0, 4.02, -23.2, { cast: !1 });
    } else if (U === "construct") {
      for (let F = -25; F <= 25; F += 3.6)
        W(1.8, 0.14, V.trimYellow, F, -2.5, 0, 0.035);
      for (let F = -25; F <= 25; F += 3.6)
        W(0.14, 1.8, V.trimYellow, 0, F, 0, 0.035);
      for (let F = -25; F <= 25; F += 4.4)
        W(2.4, 0.14, V.whiteLine, F, 13.75, 0, 0.035);
    } else if (U === "freight") {
      const F = T("railSteel", 10134444, 0.3, 0.9),
        J = T("sleeper", 3812384, 0.9, 0.05);
      for (const z of [-21.6, 21.6]) {
        for (const oe of [-0.78, 0.78])
          t($, 0.1, 0.1, 19.2, F, z + oe, 0.06, 17.2, { cast: !1 });
        for (let oe = 7.7; oe <= 26.7; oe += 0.86)
          t($, 2, 0.06, 0.22, J, z, 0.025, oe, { cast: !1 });
      }
      for (let z = -26; z <= 26; z += 3.4)
        W(2, 0.16, V.trimYellow, z, -5.55, 0, 0.023),
          W(2, 0.16, V.trimYellow, z, 5.55, 0, 0.023);
      for (const z of [-10, 10]) W(0.18, 10.4, V.whiteLine, z, 0, 0, 0.035);
      for (const [z, oe, ne] of [
        [-18.6, 0, "1"],
        [0.4, 0, "2"],
        [18.6, 0, "3"],
      ]) {
        const ue = d(ne, "TRACK", "#ffcf5a", {
            w: 256,
            h: 256,
            dark: "#12161c",
            align: "center",
          }),
          Re = new e.Mesh(
            new e.PlaneGeometry(1.8, 1.8),
            new e.MeshStandardMaterial({
              map: ue,
              transparent: !0,
              roughness: 0.7,
              polygonOffset: !0,
              polygonOffsetFactor: -2,
              polygonOffsetUnits: -2,
            }),
          );
        (Re.rotation.x = -g / 2),
          (Re.rotation.z = z < 0 ? g / 2 : z > 0 ? -g / 2 : 0),
          Re.position.set(z, 0.03, oe),
          $.add(Re);
      }
    } else if (U === "bazaar") {
      const F = T("mosaicRing", 14197324, 0.42, 0.45),
        J = new e.Mesh(new e.RingGeometry(3.25, 3.55, 56), F);
      (J.rotation.x = -g / 2), J.position.set(0, 0.025, 0), $.add(J);
      const z = new e.Mesh(
        new e.RingGeometry(1.95, 2.08, 48),
        T("mosaicRing2", 5552296, 0.42, 0.4),
      );
      (z.rotation.x = -g / 2), z.position.set(0, 0.038, 0), $.add(z);
      const oe = A(
        "warmPool",
        () =>
          new e.MeshBasicMaterial({
            map: i.getState().TX.lightPool,
            color: 16757860,
            transparent: !0,
            opacity: 0.16,
            blending: e.AdditiveBlending,
            depthWrite: !1,
            toneMapped: !1,
          }),
      );
      for (const [ne, ue, Re] of [
        [0, 0, 5.2],
        [0, -15, 4],
        [0, 15, 4],
        [-15, 0, 4.2],
        [15, 0, 4.2],
        [-10, 0, 3],
        [10, 0, 3],
      ])
        W(Re * 2, Re * 2, oe, ne, ue, 0, 0.028);
    } else if (U === "backrooms") {
      const F = A(
        "dampStain",
        () =>
          new e.MeshBasicMaterial({
            color: 7035426,
            transparent: !0,
            opacity: 0.22,
            depthWrite: !1,
          }),
      );
      for (const [J, z, oe, ne] of [
        [-14, -14.5, 3.2, 1.8],
        [12, 4, 2.6, 2.2],
        [-18, 4.6, 2, 3],
        [8, 20, 3, 2],
        [19, -7.4, 2.2, 1.4],
      ])
        W(oe, ne, F, J, z, 0.3, 0.04);
    }
    const ae = new Map(),
      ie = (F, J, z, oe, ne, ue, Re, We = !0) => {
        let ze = ae.get(F);
        ze || ((ze = []), ae.set(F, ze));
        const k = new e.BoxGeometry(J, z, oe).toNonIndexed();
        k.clearGroups(), k.translate(ne, ue, Re), ze.push(k);
      },
      Ne =
        U === "mallparking"
          ? {
              main: V.wallDark,
              base: V.plinth,
              trim: V.steel,
              accent: T("mallStripe", 13279818, 0.5, 0.35),
            }
          : U === "construct"
            ? {
                main: V.wallMain,
                base: V.concrete,
                trim: V.dark,
                accent: V.yellow,
              }
            : U === "backrooms"
              ? {
                  main: V.wallPaint,
                  base: T("backBase", 8022581, 0.8, 0.05),
                  trim: T("backTrim", 14733962, 0.7, 0.05),
                  accent: V.dark,
                }
              : U === "bazaar"
                ? {
                    main: V.wallBrick,
                    base: V.wallDark,
                    trim: i.getState().MAT.woodDark,
                    accent: T("bazaarTrim", 14197836, 0.45, 0.35),
                  }
                : {
                    main: V.wallCorrDark,
                    base: V.wallDark,
                    trim: V.dark,
                    accent: V.yellow,
                  },
      Be = U === "backrooms" ? 3.1 : U === "freight" ? 5.2 : 4.7,
      ve =
        U === "backrooms"
          ? T("doorLeafY", 12100694, 0.7, 0.08)
          : T("doorLeafMetal", 5002848, 0.5, 0.55);
    for (const F of x.wallPieces) {
      const J = F.axis === "x",
        z = F.to - F.from + 0.02,
        oe = (F.from + F.to) / 2,
        ne = J ? oe : F.at,
        ue = J ? F.at : oe;
      if (U === "construct" && F.outer) {
        ie(V.concrete, J ? z : 0.8, 1.15, J ? 0.8 : z, ne, 0.575, ue);
        for (const Ee of [1.35, 2.1, 2.85])
          ie(V.dark, J ? z : 0.045, 0.055, J ? 0.045 : z, ne, Ee, ue, !1);
        const De = Math.max(2, Math.round(z / 4.2));
        for (let Ee = 0; Ee <= De; Ee++) {
          const st = F.from + (z * Ee) / De;
          ie(
            V.steel,
            0.075,
            3.3,
            0.075,
            J ? st : F.at,
            1.65,
            J ? F.at : st,
            !1,
          );
        }
        continue;
      }
      const Re = !!F.lintel,
        We = Re ? F.y2 - F.y1 : Math.min(F.y2 - F.y1, Be),
        ze = Re ? (F.y1 + F.y2) / 2 : We / 2,
        k = F.t;
      if ((ie(Ne.main, J ? z : k, We, J ? k : z, ne, ze, ue), Re)) {
        ie(
          Ne.trim,
          J ? z : k + 0.1,
          0.16,
          J ? k + 0.1 : z,
          ne,
          F.y1 + 0.08,
          ue,
          !1,
        );
        continue;
      }
      U === "construct" &&
        ne < -9 &&
        ue < -6 &&
        ue > -14 &&
        ie(
          V.wallCorrDark,
          J ? z : k + 0.04,
          Math.min(1.2, We * 0.3),
          J ? k + 0.04 : z,
          ne,
          2.1,
          ue,
          !1,
        );
      const P = F.outer ? (F.at < 0 ? 1 : -1) : 0,
        pe = F.outer ? [P] : [1, -1],
        Ae = U === "backrooms" ? 0.7 : 0.85;
      for (const De of pe)
        J
          ? (ie(Ne.base, z, Ae, 0.07, ne, Ae / 2, ue + De * (k / 2 + 0.03), !1),
            ie(
              Ne.trim,
              z,
              0.09,
              0.1,
              ne,
              Ae + 0.04,
              ue + De * (k / 2 + 0.05),
              !1,
            ),
            (U === "mallparking" || U === "freight") &&
              ie(
                Ne.accent,
                z,
                0.1,
                0.035,
                ne,
                2.55,
                ue + De * (k / 2 + 0.035),
                !1,
              ),
            U === "bazaar" &&
              ie(
                Ne.trim,
                z,
                0.14,
                0.12,
                ne,
                Be - 0.22,
                ue + De * (k / 2 + 0.04),
                !1,
              ))
          : (ie(Ne.base, 0.07, Ae, z, ne + De * (k / 2 + 0.03), Ae / 2, ue, !1),
            ie(
              Ne.trim,
              0.1,
              0.09,
              z,
              ne + De * (k / 2 + 0.05),
              Ae + 0.04,
              ue,
              !1,
            ),
            (U === "mallparking" || U === "freight") &&
              ie(
                Ne.accent,
                0.035,
                0.1,
                z,
                ne + De * (k / 2 + 0.035),
                2.55,
                ue,
                !1,
              ),
            U === "bazaar" &&
              ie(
                Ne.trim,
                0.12,
                0.14,
                z,
                ne + De * (k / 2 + 0.04),
                Be - 0.22,
                ue,
                !1,
              ));
      !F.outer &&
        U !== "construct" &&
        ie(
          Ne.trim,
          J ? z : k + 0.08,
          0.12,
          J ? k + 0.08 : z,
          ne,
          Math.min(F.y2, Be) - 0.06,
          ue,
          !1,
        );
    }
    for (const F of x.doorFrames) {
      const J = F.axis === "x",
        z =
          U === "backrooms"
            ? Ne.trim
            : U === "bazaar"
              ? V.trim
              : U === "mallparking"
                ? V.steel
                : V.dark,
        oe = F.t + 0.14,
        ne = 0.15,
        ue = Math.min(F.height, Be - 0.1),
        Re = F.from,
        We = F.to;
      if (
        (J
          ? (ie(z, ne, ue, oe, Re - ne / 2 + 0.02, ue / 2, F.at),
            ie(z, ne, ue, oe, We + ne / 2 - 0.02, ue / 2, F.at),
            ie(
              z,
              We - Re + ne * 2,
              0.2,
              oe + 0.05,
              (Re + We) / 2,
              ue + 0.1,
              F.at,
            ))
          : (ie(z, oe, ue, ne, F.at, ue / 2, Re - ne / 2 + 0.02),
            ie(z, oe, ue, ne, F.at, ue / 2, We + ne / 2 - 0.02),
            ie(
              z,
              oe + 0.05,
              0.2,
              We - Re + ne * 2,
              F.at,
              ue + 0.1,
              (Re + We) / 2,
            )),
        U === "mallparking" || U === "freight" || U === "backrooms")
      ) {
        const k = ue - 0.15,
          P = 1.1;
        J
          ? ie(
              ve,
              0.08,
              k,
              P,
              Re + 0.06,
              k / 2,
              F.at + (oe / 2 + P / 2 - 0.1),
              !1,
            )
          : ie(
              ve,
              P,
              k,
              0.08,
              F.at + (oe / 2 + P / 2 - 0.1),
              k / 2,
              Re + 0.06,
              !1,
            );
      }
    }
    for (const [F, J] of ae) {
      if (!J.length) continue;
      const z = i.mergeGeometries(J, !1);
      if (!z) continue;
      const oe = new e.Mesh(z, F);
      (oe.castShadow = !0), (oe.receiveShadow = !0), $.add(oe);
      for (const ne of J) ne.dispose();
    }
    if (U === "construct") {
      const F = T("skyline", 7108224, 0.9, 0.1),
        J = T("skyline2", 8489875, 0.9, 0.1),
        z = h(12648430);
      for (let ne = 0; ne < 26; ne++) {
        const ue = (ne / 26) * Math.PI * 2,
          Re = 39 + z() * 12,
          We = 4 + z() * 6,
          ze = 5 + z() * 12;
        t(
          $,
          We,
          ze,
          4 + z() * 3,
          ne % 2 ? F : J,
          Math.cos(ue) * Re,
          ze / 2 - 0.4,
          Math.sin(ue) * Re,
          { cast: !1, receive: !1 },
        );
      }
      const oe = T("hills", 6257244, 1, 0);
      for (let ne = 0; ne < 14; ne++) {
        const ue = (ne / 14) * Math.PI * 2 + 0.2,
          Re = 58 + z() * 14,
          We = new e.Mesh(
            new e.ConeGeometry(16 + z() * 10, 7 + z() * 6, 8),
            oe,
          );
        We.position.set(Math.cos(ue) * Re, 2.6, Math.sin(ue) * Re), $.add(We);
      }
    }
    const be = Be;
    if (U === "mallparking") {
      const F = I.asphalt.clone();
      (F.needsUpdate = !0),
        (F.wrapS = F.wrapT = e.RepeatWrapping),
        F.repeat.set(9, 9);
      const J = new e.MeshStandardMaterial({
          map: F,
          color: 9080724,
          roughness: 0.92,
          metalness: 0.02,
        }),
        z = new e.Mesh(new e.PlaneGeometry(58, 58), J);
      (z.rotation.x = g / 2), (z.position.y = be - 0.08), $.add(z);
      const oe = T("concBeam", 7172984, 0.86, 0.06);
      for (let ze = -25.2; ze <= 25.3; ze += 5.6)
        t($, 0.42, 0.38, 57, oe, ze, be - 0.2, 0, { cast: !1 });
      for (let ze = -25.2; ze <= 25.3; ze += 7.2)
        t($, 57, 0.34, 0.36, oe, 0, be - 0.42, ze, { cast: !1 });
      const ne = V.glowCool,
        ue = V.dark,
        Re = [];
      for (let ze = -22; ze <= 22; ze += 8.8) Re.push([ze, -22.2], [ze, 12.5]);
      for (let ze = -0.5; ze <= 22; ze += 7.4) Re.push([-14.5, ze], [14.5, ze]);
      Re.push(
        [-9.5, -13.8],
        [9, -13.6],
        [-20, -11.5],
        [21, -13.8],
        [9, -8.4],
        [0, -9.4],
        [0, 2.8],
        [0, 20],
      );
      for (const [ze, k] of Re)
        t($, 2.5, 0.09, 0.2, ue, ze, be - 0.56, k, { cast: !1 }),
          t($, 2.32, 0.045, 0.12, ne, ze, be - 0.61, k, {
            cast: !1,
            receive: !1,
          });
      for (const [ze, k] of [
        [-18, -18.5],
        [16, 12.5],
        [-15, 12.5],
        [18, -1.8],
      ])
        t($, 0.5, 0.24, 0.5, V.dark, ze, be - 0.62, k, { cast: !1 }),
          t($, 0.34, 0.14, 0.34, V.glowRed, ze, be - 0.78, k, {
            cast: !1,
            receive: !1,
          });
      const We = T("mallPipe", 8019780, 0.5, 0.65);
      for (const ze of [-9, -7.2, 16.4])
        t($, 55, 0.14, 0.14, We, 0, be - 0.68, ze, { cast: !1 });
      for (const ze of [-11.2, 11.2])
        t($, 0.16, 0.16, 40, We, ze, be - 0.72, 6, { cast: !1 });
    } else if (U === "construct") {
      const F = V.dark;
      for (const [J, z] of [
        [-25, 2.6],
        [-9, 2.6],
        [9, 2.6],
        [25, 2.6],
      ])
        t($, 0.16, 5.6, 0.16, F, J, 2.8, z, { cast: !0 }),
          t($, 1.6, 0.1, 0.12, F, J, 5.3, z, { cast: !1 });
      for (const J of [-17, 0, 17])
        t($, 17, 0.025, 0.025, V.rope, J, 4.55, 2.6, { cast: !1 });
    } else if (U === "backrooms") {
      const F = I.ceilYellow.clone();
      (F.needsUpdate = !0),
        (F.wrapS = F.wrapT = e.RepeatWrapping),
        F.repeat.set(10, 10);
      const J = new e.MeshStandardMaterial({
          map: F,
          color: 15260042,
          roughness: 0.9,
          metalness: 0.02,
        }),
        z = new e.Mesh(new e.PlaneGeometry(58, 58), J);
      (z.rotation.x = g / 2), (z.position.y = be), $.add(z);
      const oe = T("backGrid", 10259528, 0.8, 0.05);
      for (let ue = -25.2; ue <= 25.3; ue += 5.6)
        t($, 0.16, 0.2, 57, oe, ue, be - 0.1, 0, { cast: !1 });
      for (let ue = -25.2; ue <= 25.3; ue += 5.6)
        t($, 57, 0.2, 0.16, oe, 0, be - 0.1, ue, { cast: !1 });
      const ne = [];
      for (const ue of x.rooms)
        ne.push([(ue.x1 + ue.x2) / 2, (ue.z1 + ue.z2) / 2]);
      for (let ue = -21; ue <= 21; ue += 10.5) ne.push([ue, -24.6]);
      for (let ue = -17; ue <= 24; ue += 10.4) ne.push([0, ue]);
      for (const [ue, Re] of ne) {
        t($, 2.2, 0.07, 1.1, V.dark, ue, be - 0.14, Re, { cast: !1 });
        const We = new e.Mesh(new e.PlaneGeometry(1.95, 0.86), V.glowYellow);
        (We.rotation.x = g / 2), We.position.set(ue, be - 0.185, Re), $.add(We);
      }
      ce.push((ue) => {
        V.glowYellow.emissiveIntensity =
          3.2 + Math.sin(ue * 43) * 0.22 + Math.sin(ue * 7.3) * 0.18;
      });
    } else if (U === "bazaar") {
      const F = [V.lanternOrange, V.lanternRed, V.lanternGold, V.lanternTeal],
        J = [
          [-5.2, -22.5, 5.2, -22.5, 3.7, 7],
          [-5.2, -16, 5.2, -16, 3.7, 7],
          [-5.2, -10, 5.2, -10, 3.7, 7],
          [-5.2, 9.8, 5.2, 9.8, 3.7, 7],
          [-5.2, 15.5, 5.2, 15.5, 3.7, 7],
          [-5.2, 21.5, 5.2, 21.5, 3.7, 7],
          [-22.5, -5.2, -22.5, 5.2, 3.7, 7],
          [-15.5, -5.2, -15.5, 5.2, 3.7, 7],
          [-9.8, -5.2, -9.8, 5.2, 3.7, 7],
          [9.8, -5.2, 9.8, 5.2, 3.7, 7],
          [15.5, -5.2, 15.5, 5.2, 3.7, 7],
          [22.5, -5.2, 22.5, 5.2, 3.7, 7],
          [-5.4, -5.4, 5.4, 5.4, 4.05, 9],
          [5.4, -5.4, -5.4, 5.4, 4.05, 9],
          [-20, -14, -10, -18, 3.2, 6],
          [10, 12, 19, 18, 3.2, 6],
          [-22, 16, -14, 22, 3.2, 6],
          [10, -14, 20, -20, 3.2, 6],
        ];
      for (const [oe, ne, ue, Re, We, ze] of J) {
        const k = ue - oe,
          P = Re - ne,
          pe = Math.hypot(k, P),
          Ae = Math.atan2(k, P),
          De = t(
            $,
            0.025,
            0.025,
            pe,
            V.rope,
            (oe + ue) / 2,
            We + 0.08,
            (ne + Re) / 2,
            { cast: !1 },
          );
        De.rotation.y = Ae;
        for (let Ee = 1; Ee < ze; Ee++) {
          const st = Ee / ze,
            N = Math.sin(st * g) * 0.35,
            Z = oe + k * st,
            Le = ne + P * st,
            ge = We + 0.08 - N,
            Oe = F[(Ee + Math.round(oe + ne) + 400) % F.length];
          r($, 0.15, Oe, Z, ge - 0.22, Le, {
            seg: 10,
            cast: !1,
            receive: !1,
          }).scale.set(1, 1.18, 1),
            t($, 0.09, 0.035, 0.09, V.dark, Z, ge - 0.07, Le, { cast: !1 }),
            s($, 0.05, 0.055, 0.07, V.dark, Z, ge - 0.39, Le, {
              seg: 8,
              cast: !1,
            });
        }
      }
      const z = i.getState().MAT.woodDark;
      t($, 0.3, 4.3, 0.3, z, -3.4, 2.15, -26.6, {}),
        t($, 0.3, 4.3, 0.3, z, 3.4, 2.15, -26.6, {}),
        t($, 7.8, 0.34, 0.4, z, 0, 4.1, -26.6, {});
      for (let oe = 0; oe < 6; oe++)
        r($, 0.11, F[oe % 4], -2.8 + oe * 1.12, 3.78, -26.45, {
          seg: 8,
          cast: !1,
          receive: !1,
        }).scale.set(1, 1.2, 1);
    } else if (U === "freight") {
      const F = T("freightRoof", 1909548, 0.72, 0.35),
        J = new e.Mesh(new e.PlaneGeometry(58, 58), F);
      (J.rotation.x = g / 2), (J.position.y = be), $.add(J);
      const z = T("truss", 3818318, 0.5, 0.65);
      for (let oe = -25.2; oe <= 25.3; oe += 6.3) {
        t($, 0.24, 0.3, 57, z, oe, be - 0.28, 0, { cast: !1 }),
          t($, 0.12, 0.12, 57, z, oe, be - 0.62, 0, { cast: !1 });
        for (let ne = -24; ne <= 24; ne += 4) {
          const ue = t($, 0.09, 0.09, 1.55, z, oe, be - 0.46, ne, { cast: !1 });
          ue.rotation.x = 0.62;
        }
      }
      for (let oe = -25; oe <= 25; oe += 8.4)
        t($, 57, 0.18, 0.2, z, 0, be - 0.16, oe, { cast: !1 });
      for (const [oe, ne] of [
        [-19, 0],
        [0, 0],
        [19, 0],
        [-19, -16],
        [0, -16],
        [19, -16],
        [-19, 17],
        [0, 17],
        [19, 17],
      ])
        t($, 0.04, be - 4.35, 0.04, V.dark, oe, (be + 4.35) / 2, ne, {
          cast: !1,
        }),
          s($, 0.34, 0.52, 0.34, V.dark, oe, 4.34, ne, { seg: 14, cast: !1 }),
          s($, 0.42, 0.4, 0.08, V.glowCool, oe, 4.15, ne, {
            seg: 14,
            cast: !1,
            receive: !1,
          });
    }
    if (U === "mallparking") {
      for (const [J, z, oe] of [
        [-15.2, -20.4, 1.1],
        [7.8, -24.2, 0.8],
        [19.2, -19.8, 1.2],
      ]) {
        const ne = new e.Mesh(
          new e.CircleGeometry(oe, 20),
          A(
            "wetPuddle",
            () =>
              new e.MeshStandardMaterial({
                color: 1054235,
                roughness: 0.05,
                metalness: 0.5,
                transparent: !0,
                opacity: 0.55,
              }),
          ),
        );
        ne.scale.set(1.5, 0.7, 1),
          (ne.rotation.x = -g / 2),
          ne.position.set(J, 0.03, z),
          $.add(ne);
      }
      const F = T("shutterSide", 4870746, 0.5, 0.55);
      t($, 1, 1.35, 0.08, F, 25.2, 1.5, 17.6, { cast: !1 }),
        t($, 1, 1.35, 0.08, F, -25.4, 1.5, 24.8, { cast: !1 }),
        t($, 5, 0.34, 0.5, V.dark, 0, 3.25, 27.1, { cast: !1 });
    } else if (U === "construct") {
      const F = T("scaffSteel", 9080726, 0.45, 0.75);
      for (const z of [-25.6, -19.2])
        for (const oe of [-19.2, -12])
          t($, 0.16, 4.6, 0.16, F, z, 2.3, oe, { cast: !0 });
      for (const z of [1.6, 3.2, 4.5])
        t($, 6.5, 0.12, 0.12, F, -22.4, z, -19.2, { cast: !0 }),
          t($, 6.5, 0.12, 0.12, F, -22.4, z, -12, { cast: !0 }),
          t($, 0.12, 0.12, 7.3, F, -25.6, z, -15.6, { cast: !0 }),
          t($, 0.12, 0.12, 7.3, F, -19.2, z, -15.6, { cast: !0 });
      const J = i.getState().MAT.woodLight;
      for (let z = 0; z < 4; z++)
        t($, 6.4, 0.08, 0.32, J, -22.4, 4.62, -18.6 + z * 2, { cast: !0 });
      t($, 4.4, 0.5, 2.6, V.concrete, -10.4, 0.25, -2, { cast: !0 }),
        t($, 4, 0.25, 2.2, V.concrete, -10.4, 0.62, -2, { cast: !0 });
    } else if (U === "freight") {
      const F = T("colSteel", 4937056, 0.45, 0.65);
      for (const J of [-24.5, -12.25, 0, 12.25, 24.5])
        for (const z of [-5.4, 5.4])
          t($, 0.3, 4.4, 0.3, F, J, 2.2, z, { cast: !0 }),
            t($, 0.46, 0.14, 0.46, V.hazard, J, 0.09, z, { cast: !1 });
    } else if (U === "backrooms") {
      const F = [
        [-18.5, -14.2, 0.24, 3],
        [-8.6, -18.6, 2.8, 0.24],
        [9.2, -15.4, 0.24, 2.8],
        [21.4, -16.8, 2.6, 0.24],
        [-9.2, -5.4, 0.24, 2.8],
        [10.4, 4.6, 0.24, 3],
        [-14.6, 21.4, 0.24, 2.8],
        [19.4, 17.6, 2.8, 0.24],
      ];
      for (const [J, z, oe, ne] of F)
        t($, oe, 3.06, ne, Ne.main, J, 1.53, z, { cast: !0 }),
          t($, oe + 0.06, 0.1, ne + 0.06, Ne.trim, J, 3.01, z, { cast: !1 });
    }
    return $;
  }

  // Merge the static featured layer by material. This keeps the scanned props,
  // fittings and trim while cutting hundreds of draw calls.
  function mergeStaticLayer(root) {
    root.updateMatrixWorld(true);
    const buckets = new Map();
    const remove = [];
    root.traverse((o) => {
      if (!o.isMesh || o.isSkinnedMesh || (o.userData && o.userData.noMerge)) return;
      let p = o;
      while (p && p !== root) { if (p.userData && p.userData.noMerge) return; p = p.parent; }
      const mat = o.material;
      if (!mat || Array.isArray(mat) || mat.isShaderMaterial || mat.isSpriteMaterial) return;
      if (mat.transparent) return;
      const g = o.geometry;
      if (!g || !g.attributes || !g.attributes.position) return;
      if (g.morphAttributes && Object.keys(g.morphAttributes).length) return;
      if (mat.vertexColors || g.attributes.color || g.attributes.skinIndex || g.attributes.skinWeight) return;
      const allowed = ['position', 'normal', 'uv'];
      for (const k of Object.keys(g.attributes)) if (!allowed.includes(k)) return;
      let ng = g.clone();
      if (ng.index) ng = ng.toNonIndexed();
      if (!ng.attributes.normal) ng.computeVertexNormals();
      if (!ng.attributes.uv) ng.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(ng.attributes.position.count * 2), 2));
      ng.applyMatrix4(o.matrixWorld);
      let b = buckets.get(mat.uuid);
      if (!b) { b = { mat, geos: [] }; buckets.set(mat.uuid, b); }
      b.geos.push(ng);
      remove.push(o);
    });
    for (const o of remove) if (o.parent) o.parent.remove(o);
    for (const b of buckets.values()) {
      if (!b.geos.length) continue;
      const geo = b.geos.length === 1 ? b.geos[0] : api.mergeGeometries(b.geos, false);
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, b.mat);
      mesh.castShadow = true;
      mesh.receiveShadow = !(b.mat.userData && b.mat.userData.phShared);
      mesh.frustumCulled = false;
      root.add(mesh);
    }
  }

  function buildFeaturedScene(parent, anim, scene) {
    sync();
    const look = B.cfg.featured;
    const layer = buildFeaturedSceneLegacy(parent, anim, scene);
    if (!layer) return;
    const FM = B.fm ? B.fm.M : {};

    // Real CC0 glTF furniture at the same collision footprint. Marking f.real
    // makes env.js skip its primitive builder for that entry.
    const realMap = { ...(REAL_FURNITURE[look] || {}), ...(EXTRA_FURNITURE[look] || {}) };
    for (const f of B.furniture || []) {
      const spec = realMap[f.t];
      if (spec && placePHFurniture(layer, f, spec)) f.real = true;
    }

    // Skirting, sockets, switches, vents, pipes, scuffs, papers, cables and rugs.
    // Collect the boxes per material and merge them into a few draw calls.
    const detailGroups = new Map();
    const putWall = (mat, w, h, d, x, y, z) => {
      let list = detailGroups.get(mat);
      if (!list) { list = []; detailGroups.set(mat, list); }
      const geo = new THREE.BoxGeometry(w, h, d).toNonIndexed();
      geo.clearGroups();
      geo.translate(x, y, z);
      list.push(geo);
    };
    addRoomDetails({
      THREE, parent: layer, B, look, MAT, FM, box, rbox, cyl, plane, putWall,
      canvasTex, rng: rnd, stdMat, propMat, makePHMaterial,
    });
    for (const [mat, list] of detailGroups) {
      if (!list.length) continue;
      const geo = api.mergeGeometries(list, false);
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = false; mesh.receiveShadow = true;
      layer.add(mesh);
      for (const q of list) q.dispose();
    }

    // Curated scans: food, bowls, vases, frames, clocks, tools, clutter.
    for (const p of [...(CURATED_PROPS[look] || []), ...(EXTRA_PROPS[look] || []), ...(CLUTTER_PROPS[look] || [])]) {
      placePHModel(layer, p.slug, p);
    }
    mergeStaticLayer(layer);
  }

  function addFeaturedLights(scene, lights) {
    sync();
    const look = B.cfg.featured;
    const add = (l) => { scene.add(l); lights.push(l); return l; };
    // Point lights are the most expensive per-pixel cost in the arenas, so cap them at 5 by default (?lights=N overrides).
    const lmax = Number(new URLSearchParams(location.search).get('lights')) || 5;
    let ptCount = 0;
    const addPt = (x, y, z, color, intensity, dist) => {
      if (ptCount >= lmax) return null;
      ptCount++;
      const pl = add(new THREE.PointLight(color, intensity * 0.86, dist, 1.8));
      pl.position.set(x, y, z);
      return pl;
    };
    if (look === 'construct') {
      add(new THREE.HemisphereLight(0xc4dcff, 0x5c6a4c, 1.42));
      add(new THREE.AmbientLight(0xfff0dc, 0.46));
      const sun = add(setupSun(new THREE.DirectionalLight(0xfff1d8, 2.35)));
      sun.position.set(22, 34, 14);
      add(sun.target);
      addPt(-18, 4.2, -16, 0xffe2b0, 16, 20);
      addPt(12, 4.0, -9, 0xd8e8ff, 18, 22);
      addPt(-8, 3.6, 6, 0xffc48a, 16, 18);
      addPt(14, 4.2, 7, 0xffd8a0, 18, 20);
      addPt(-16, 4.0, 21, 0xffcf9a, 14, 18);
      addPt(10, 4.2, 21, 0xffe0b8, 16, 20);
      return;
    }
    if (look === 'mallparking') {
      add(new THREE.HemisphereLight(0xc2d4e6, 0x343a40, 1.24));
      add(new THREE.AmbientLight(0xa8b4c2, 0.58));
      const moon = add(new THREE.DirectionalLight(0xc8d8ec, 0.78));
      moon.position.set(10, 30, 8);
      // GMOD LOOK: real moon shadow so walls/roofs block the sky light (no sun glints through walls).
      configureSunShadow(moon, 40, { mapSize: 2048, far: 170, normalBias: 0.05 });
      add(moon.target);
      addPt(0, 5.2, -17, 0xffe6bf, 46, 44);
      addPt(0, 5.0, 3, 0xffd8b0, 44, 40);
      addPt(0, 4.6, 21, 0xffe0b8, 44, 40);
      addPt(-19, 4.4, 12, 0xbcd2e4, 36, 34);
      addPt(19, 4.4, 12, 0xbcd2e4, 36, 34);
      return;
    }
    if (look === 'backrooms') {
      add(new THREE.HemisphereLight(0xfff2b0, 0x6a5a2a, 1.24));
      add(new THREE.AmbientLight(0xffe58a, 0.58));
      for (const r of B.rooms.slice(0, 7)) addPt((r.x1 + r.x2) / 2, 2.75, (r.z1 + r.z2) / 2, 0xffe693, 20, 20);
      addPt(0, 2.8, -24.4, 0xffe693, 18, 22);
      addPt(0, 2.8, 12, 0xffe693, 18, 22);
      return;
    }
    if (look === 'bazaar') {
      add(new THREE.HemisphereLight(0xb4c2ff, 0x4e3724, 1.16));
      add(new THREE.AmbientLight(0xa89ab8, 0.52));
      const moon = add(new THREE.DirectionalLight(0xa8bcff, 0.82));
      moon.position.set(-14, 28, -10);
      configureSunShadow(moon, 40, { mapSize: 2048, far: 170, normalBias: 0.05 });
      add(moon.target);
      addPt(0, 3.5, 0, 0xffc070, 38, 28);
      addPt(0, 3.4, -21.4, 0xff9a48, 28, 22);
      addPt(0, 3.4, 21.4, 0xff9a48, 28, 22);
      addPt(-21.4, 3.4, 0, 0xff8a4a, 28, 22);
      addPt(21.4, 3.4, 0, 0xff8a4a, 28, 22);
      addPt(-11.2, 3.1, -16.4, 0xffb45a, 22, 18);
      addPt(11.4, 3.1, -16.4, 0xffc06a, 22, 18);
      addPt(-11.2, 3.1, 16.4, 0xffb45a, 22, 18);
      addPt(11.4, 3.1, 16.4, 0xffc06a, 22, 18);
      addPt(22.2, 3.1, 16.4, 0xff7a9a, 20, 18);
      return;
    }
    add(new THREE.HemisphereLight(0xb4c8f0, 0x2a3040, 1.2));
    add(new THREE.AmbientLight(0x9aa8c0, 0.54));
    const moon = add(new THREE.DirectionalLight(0xb4caf4, 0.96));
    moon.position.set(-16, 30, -12);
    configureSunShadow(moon, 40, { mapSize: 2048, far: 170, normalBias: 0.05 });
    add(moon.target);
    addPt(-19.2, 4.3, 0, 0xffd6a0, 32, 26);
    addPt(0.2, 4.3, 0, 0xffd6a0, 34, 26);
    addPt(19.2, 4.3, 0, 0xffd6a0, 32, 26);
    addPt(-18.6, 4.4, -16.4, 0xd8e6ff, 28, 24);
    addPt(18.8, 4.0, -16.4, 0xa8dcff, 30, 24);
    addPt(0.4, 4.4, 17.2, 0xffd8a4, 30, 24);
    addPt(-18.8, 4.3, 17.2, 0xffc890, 28, 24);
    addPt(18.6, 4.3, 17.2, 0xffb48a, 28, 24);
    addPt(26.2, 3.0, 12.6, 0xff4030, 10, 12);
    addPt(-26.4, 3.0, 12.2, 0x6cf08a, 9, 11);
  }

  const props = makeFeaturedProps({
    THREE, box, rbox, cyl, sph, addMesh, canvasTex, makeSignTexture, MAT: () => MAT, TX: () => TX, B: () => B,
    propMat, stdMat, fpStd: stdMat, sync, rnd,
  });

  return { buildFeaturedScene, addFeaturedLights, props };
}
