# Harrowtide

A horde-survival action RPG for the browser. Twelve minutes on a drowned shore: pick a class, fill seven skill slots and seven gear slots with what the dead drop, and kill the Harrow King when he rises.

Three.js, TypeScript and Vite. No server, no accounts; the build is a folder of static files.

## Run it

Needs Node 20 or newer.

```
npm install
npm run dev        # development, http://localhost:5173
npm run build      # type-checks, then writes dist/
npm run preview    # serves dist/ at http://localhost:4180
npm test           # logic tests
```

`dist/` can be hosted from any static host and any subfolder. It must be served over HTTP; opening `index.html` from disk will not work.

## Deployment

Pushes to `main` run the [deployment workflow](.github/workflows/deploy.yml) on Node 24. It runs the logic tests, builds and starts a run in headless Chrome, then uploads only `dist/` to Azure Static Web Apps. Class select shows the short commit; `/build.txt` serves the full revision. Refresh to load the latest version.

The workflow uses the `HARROWTIDE_URL` repository variable and the `AZURE_STATIC_WEB_APPS_API_TOKEN` Actions secret for this app. To retry, run the workflow on `main`. To roll back a change, revert it on `main` and let the same checks deploy the revert.

After the live revision check, a separate job requests a [fresh arcade build](https://github.com/nkhoit/games.khoit.dev/actions/workflows/deploy.yml). It needs the `ARCADE_DISPATCH_TOKEN` Actions secret (fine-grained GitHub token, only `nkhoit/games.khoit.dev`, Actions: read and write). If unset, the job warns and the standalone game stays live. The arcade still checks periodically; you can also run **Publish arcade** on `main` manually. The arcade selects the deployed revision itself and reruns its own checks before publishing.

## Controls

| Input | Action |
|---|---|
| W A S D | Move |
| Mouse | Aim |
| Left click | Weapon attack |
| Right click, middle click, Q, E, R, T, F | Skills |
| Space | Dodge (two charges, brief invulnerability) |
| G, or click an item's name | Swap with the item on the ground |
| 1 2 3 / 4 / 5 | Choose, reroll or banish at level-up |
| Esc | Pause: gear, skills, totals, relics, settings, restart |
| Backquote | Frame-rate readout |

Hold any key to repeat it; hold several and each fires as it comes off cooldown. A new skill binds to the next free slot. Drag skills on the hotbar or the pause screen to rearrange them.

## Phones and tablets

Open the same link in Safari on an iPhone or iPad, or in Chrome on Android, and hold the device sideways. On an iPhone, Share, then Add to Home Screen, gives the game the whole screen. Written for iOS 16.4 and later; sound needs iOS 18.4, and older versions play silently.

| Touch | Action |
|---|---|
| Left thumb, anywhere on the left half | Move |
| Tap a skill | Cast it at a good target |
| Drag from a skill, then let go | Aim it; the ground shows where it will go |
| Hold a skill | Repeat it. Channelled skills last as long as the finger |
| Dodge button | Roll where you are heading, or away from danger when standing still |
| Tap the comparison card or an item's name | Swap |
| Pause button | Skills, gear, totals, options, restart |

The weapon attacks by itself when something is in reach, except that a melee weapon rests while you run away. Skills can also cast by themselves: they sit in the row at the bottom instead of under the thumb. Companions, orbiting skills, banners and brands start that way, and so does anything learned once four skills have buttons, unless it moves the hero. Switch any skill under Pause, Skills; the choice is kept for later runs. Drag a skill's picture there to change its place.

Touch devices load smaller models and textures from `public/phone`, and have their own meaning of High, Medium and Low graphics in `src/engine/view.ts`.

**Diagnostics.** Add `?diag` to the address, or tick Show diagnostics under Pause, Options. The panel shows the device, build, resolution, frame rate, estimated graphics memory, sound, the last error, and whether the last visit ended unexpectedly during a run. iOS closes pages that use too much memory without an error, so that line is the only trace. The home screen app and Safari keep separate records. `?touch` shows the touch layout on a computer.

## How a run works

- Each level offers three choices. While a slot is free these can be new skills. Once all seven are full, only upgrades appear. Skills go to level 7, with bigger changes at 4 and 7. A winning run usually masters three or four of the seven, so choices count to the end. `xpForLevel` in `src/game/levelup.ts` sets the pace.
- Each class keeps one weapon type: sword, staff, claws, bow or daggers. The weapon is the left-click attack, and its damage feeds every skill. Some weapons carry a twist that changes the left click, such as a staff that throws ice darts or a bow that looses a close spread.
- Six more slots fill from drops. Each rolls its own kind of bonus: helmets skills and cooldowns, body armour life and armour, gloves speed and critical hits, boots movement and dodging, amulets elements and rare magic, rings critical hits and life from killing.
- Rarities run common, magic, rare, legendary. There is no backpack: a swap leaves the old piece on the ground. An empty slot takes the first piece you walk over.
- Walking up to an item compares it with what you wear, without pausing. The verdict comes first: upgrade, downgrade or trade-off, with the change in damage and survival. Labels carry the same mark from a distance, and items that are plainly worse shrink to a dot.
- Damage and survival are estimates from your whole build. Damage covers the left click and every damaging skill you own; survival covers life, armour, healing and movement. They do not count legendary powers, which are listed separately.
- Legendaries change how one skill works. If you have not learned that skill, it is offered more often. Each class has four, in four different slots, so a lucky run can wear them all.
- Relics come from chests, champions and bosses. They stack.
- Shrines give 30-second blessings, or summon champions. The minimap shows chests (gold and purple), shrines (diamonds), drops, champions and bosses.
- Bosses rise at 4:00, 8:00 and 12:00. Killing the last one ends the run.

## Layout

| Path | Contents |
|---|---|
| `src/data` | Classes, skills, weapons and their twists, gear slots, affixes, legendaries, relics, enemies, spawn timeline. Most balance changes happen here |
| `src/game` | Rules and simulation. `damage`, `loot`, `build` and `levelup` are pure and tested: `build` turns gear, relics and skills into stats, and compares items; `casts.ts` has one function per skill; `target.ts` and `pilot.ts` choose targets and cast automatic skills on touch devices |
| `src/engine` | Rendering, instanced crowds, effects, input, audio. `touch.ts` turns fingers into key presses |
| `src/ui` | HUD, item comparison, level-up cards, pause screen, styles |
| `public` | Runtime assets, all generated by `tools/` and committed |
| `art` | Source images, game-resolution meshes, and the manifests that describe them |

## Regenerating assets

Nothing here is needed to play or build. The outputs are committed.

**2D art.** `art/manifest.json` holds every prompt. Images come from the [Codex CLI](https://github.com/openai/codex) and its built-in image tool, on a ChatGPT login.

```
python tools/gen_images.py --only icons_monk --force    # one sheet; omit --only for everything missing
python tools/pack_art.py                                # icons, UI, textures and atlases into public/
```

**3D models.** Concept image, then sculpt, then Blender.

```
python tools/gen_meshes.py                                  # art/concepts -> art/sculpts
uv run --with numpy,scipy,scikit-image,trimesh,pillow python tools/solidify.py     # fills hollow sculpts, transfers colour
uv run --with numpy,scipy,opencv-python,pillow python tools/repaint.py             # paints characters from their concept art
blender -b --python tools/blender/lowpoly.py                # retopology and baking -> art/meshes
blender -b --python tools/blender/props.py                  # scale, origin, collision size -> public/models
blender -b --python tools/blender/character.py              # rig, skin, animate -> public/models
node tools/compress.mjs                                     # meshopt, smaller vertex formats
node tools/phone.mjs                                        # light copies for touch devices; always last, also after pack_art.py
```

`gen_meshes.py` needs a [ComfyUI](https://github.com/comfyanonymous/ComfyUI) with the MIT-licensed [TRELLIS.2](https://huggingface.co/Comfy-Org/TRELLIS.2) and [BiRefNet](https://huggingface.co/Comfy-Org/BiRefNet) weights and about 16 GB of VRAM. The dense sculpts are too large to commit, so `lowpoly.py` needs the first three steps run again. `props.py` and `character.py` start from the committed `art/meshes`, so rigs, animations and props can be rebuilt with Blender 5.1 and Node alone.

Characters have three extra images beside the concept, made by `gen_images.py` from the `views` in the manifest: the rear view, and a map of each view that marks what is metal, leather, cloth, skin, fur or bone. `repaint.py` projects them onto the sculpt, which gives sharp colour and lets steel shine while fur does not. Triangle and texture budgets are at the top of `lowpoly.py`.

**Animation.** Every clip is a function in `tools/blender/clips.py`. Runs, walks, rolls, falls and the Warrior's sword work start from a motion library, retimed, with the feet, hips or weapon hand adjusted on top. The rest are keyed by hand: the other classes' attacks and skills, most enemy attacks, and the beasts. `art/characters.json` holds skeleton proportions and each enemy's clips.

- `art/motion/library.npz` holds only the library clips in use. To add one, download the packs listed in [THIRD_PARTY.md](THIRD_PARTY.md), add its name to `KEEP` in `tools/motion.py`, and run `python tools/motion.py <folder>`.
- An attack records when the blow lands, when the blade is cutting and when the next attack may start. The game speeds the clip up or down to fit attack speed. The streak follows the blade, and enemies are hit as it reaches them.
- On the move, a hero's legs keep running while the hips and torso perform the attack. That layering, and the blending between moves, is in `src/game/hero.ts`.

To judge a change, film it at the game camera. Blender cannot open compressed models, so run `preview.py` before `compress.mjs`.

```
node tools/animtest.mjs --class warrior --move "1,0.2" --aim "1,0.5" --out shots/run     # attack while running, frame by frame
node tools/animtest.mjs --class monk --use tempest --foes 12 --video --out shots/kick    # a skill into a crowd, with an mp4
node tools/animtest.mjs --enemy knight --use attack --out shots/knight                   # walk, attack, hit or death
blender -b --python tools/blender/preview.py -- out.png public/models/hero_monk.glb --anim run_one:0.2,kick:0.45
```

**Music.** `python tools/gen_audio.py` synthesises the four music stems. Needs NumPy, SciPy and ffmpeg.

**Sound effects.** Generated with ElevenLabs from the prompts in `art/sfx.json`, one to six takes each, so frequent sounds do not repeat. The chosen takes are committed in `art/sfx/raw`, and `python tools/gen_sfx.py --export` trims, levels and encodes them into `public/audio` without spending anything. Each entry's `level` is its loudness in the game. An entry with a `mix`, such as the level-up sound, is layered from takes of other entries. Needs NumPy and ffmpeg.

Making new takes needs an `ELEVENLABS_API_KEY` and spends credits (about 10 per second of audio). Existing takes are never requested again, and `--budget` caps each run:

```
python tools/gen_sfx.py --only slam --spare 3     # request three candidates beyond the ones kept
python tools/gen_sfx.py --pick "slam:1,4,5"       # keep these, set the rest aside, rebuild public/audio
```

## Playtesting tools

With `npm run dev` running and Chrome installed:

```
node tools/playtest.mjs --class thief --seconds 60 --shots "20,40"    # a bot plays with real key and mouse events
node tools/playtest.mjs --class monk --seconds 260 --speed 5          # a full run, faster
node tools/playtest.mjs --class wizard --at 480 --video               # jump to 8:00 and record
node tools/playtest.mjs --class thief --seconds 800 --trace run.json  # level, experience and boss health through a run
node tools/playtest.mjs --touch --class hunter --seconds 60           # the same bot with two thumbs on an emulated phone
node tools/uitest.mjs                                                 # every input and menu
node tools/touchtest.mjs                                              # every class by touch, at phone and tablet sizes
node tools/skilltest.mjs                                              # every skill, legendary power and weapon twist
node tools/lineup.mjs lineup.png                                      # every enemy, posed
node tools/fxsheet.mjs fx.png                                         # effects on a contact sheet
```

## Credits

Fonts: [Cinzel](https://github.com/NDISCOVER/Cinzel) and [Alegreya Sans](https://github.com/huertatipografica/Alegreya-Sans), both SIL Open Font License. Animation builds on the Universal Animation Library by [Quaternius](https://quaternius.com), CC0. Sources and licences are in [THIRD_PARTY.md](THIRD_PARTY.md). All other art, models and audio were generated for this project by the scripts above.
