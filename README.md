# ALL OF THE LIGHTS — RUSH

A Garry's Mod-style Nextbot chase in the browser. Collect 30 light cores before a Nextbot catches you. Get caught and you respawn as a Nextbot.

## Play

- **GitHub Pages (public, static):** https://quac-n-mac.github.io/all-of-the-lights-rush/
  Static build. Without the Worker API the game opens a local solo room (the room pill shows SOLO · LOCAL ROOM).
- **Freebuff Sites (shared room + live API):** https://all-of-the-lights-rush-hmjdr7.freebuff.site
  Hosts the Worker (`worker.js`) with realtime rooms, the image proxy and the Spotify preview lookup.
- **Low-end mode:** Chromebook-class devices (weak or mobile GPU, 4 GB RAM or less, 2 cores or less) start lighter: no 3D arena behind the start screen, Poly Haven textures are loaded only when a featured arena needs them and are resized to 512 px, no MSAA/bloom/shadows, 0.7x render scale and about 30 fps. Add `?lite` to the URL to force it, or `?hq` to turn it off.

## What is in the game

- **62 arenas:** 9 featured and 53 mini arenas.
- **Imported Garry's Mod maps:**
  - `gm_construct` (daylight yard, lake, tower, cloud sky cubemap from the map's 3D skybox)
  - `gm_mallparking` (lit Source mall + parking decks at night, 225 original Source textures, 1.75x scale)
  - `gm_flatgrass` (bonus map: field, sand shore, building with curved halls, baked cloud sky dome)
- **Source movement:** run 8.13 m/s, SHIFT walk 3.81 m/s, jump 4.06 m/s, gravity 15.24 m/s^2, bunny hop, step height 0.55 m.
- **GMod look pipeline:** linear tone mapping, sRGB output, PCF shadows, custom Source-style surface shading and material response (`src/gmodLook.js`), bloom and film grain.
- **Roster:** Half-Life / GMod playable characters and 21 Nextbots with synthesized proximity voices.
- **Modes:** humans recover cores, Nextbots tag humans. Lockers hide humans. Nextbots get lunge, slam and frenzy.

## Controls

| Key | Action |
| --- | --- |
| WASD | Move |
| Mouse | Look |
| SHIFT | Walk (human) / Lunge (Nextbot) |
| SPACE | Jump / bunny hop |
| E | Enter or leave locker |
| F / Left Click | Crowbar swing (human) / Slam (Nextbot) |
| Q | Frenzy (Nextbot) |
| V | Arena select |
| K | Control room: character, Nextbot, custom image, Spotify music |
| M | Mute |

## Run locally

```bash
npm install
npm run dev        # http://127.0.0.1:5173
npm run build      # writes dist/
npm run preview    # serves dist/ at http://localhost:4173
npm run local      # wrangler dev with the Worker API and local realtime room
```

`npm run dev` and `npm run preview` serve a static site only. Use `npm run local` (port 8787) to test the shared room, the image proxy and the Spotify lookup.

## Tests

```bash
node tests/solo-net-test.mjs
node tests/gmmallparking-import-test.mjs
node tests/gmconstruct-import-test.mjs
node tests/gmflatgrass-import-test.mjs
node tests/builders-smoke-test.mjs
node tests/map-test.mjs
node tests/sim-maps-test.mjs
```

## Repository layout

| Path | Purpose |
| --- | --- |
| `index.html`, `src/` | Game client (three.js, not a framework build) |
| `src/maps/` | Arena definitions and generated collision data |
| `src/gmodLook.js` | Shared GMod lighting and shading pipeline |
| `src/gmConstruct.js`, `src/mallParking.js`, `src/gmFlatgrass.js` | Imported map builders |
| `public/models/` | Imported map models, Source textures and the gm_construct sky cubemap |
| `public/ph/` | Poly Haven props and textures for featured arenas |
| `public/characters/`, `public/sfx/`, `public/song/` | Character meshes, sound effects and soundtrack |
| `worker.js`, `freebuff-realtime/` | Optional Worker API: realtime room tickets, image proxy, Spotify previews |
| `tests/`, `tools/`, `scripts/` | Node tests and asset conversion tools |
| `site-manifest.json`, `wrangler.jsonc` | Freebuff Sites deploy manifest and local Wrangler config |
| `.github/workflows/deploy-pages.yml` | Builds `dist/` and deploys it to GitHub Pages |

## Deploy

- **GitHub Pages:** push to `main`, or run the "Deploy to GitHub Pages" workflow by hand. It runs `npm ci`, `npm run build`, then deploys `dist/`.
- **Freebuff Sites:** deploy with `site-manifest.json` (entrypoint `worker.js`, assets `dist/`, `spa: true`, `realtime: true`).

## Credits and licenses

- three.js (MIT).
- `gm_construct` and `gm_mallparking`: Garry's Mod maps by Facepunch Studios / Valve. Models and Source textures come from community rips for non-commercial fan use.
- `gm_flatgrass`: BeamNG.Drive mod "gm_flatgrass 1.0" by The Shotty, a port of the Garry's Mod map by Facepunch / Garry. CC Attribution. Source: BeamNG.Drive resource "gm_flatgrass".
- Poly Haven textures and models: CC0. See `public/ph/LICENSE.txt` and `public/ph/manifest.json`.
- Half-Life / Garry's Mod character roster and Nextbot images: Valve / community memes, used as fan content.
