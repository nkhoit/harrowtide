import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const BASE = import.meta.env.BASE_URL;
export type ClipMeta = Record<string, { dur: number; loop?: boolean; hit?: number; speed?: number; end?: number; swing?: [number, number]; blade?: 'R' | 'L' | 'B'; draw?: [number, number] }>;
export interface PropMeta { height?: number; hx?: number; hz?: number; top?: number; bottom?: number }

export const ENEMY_MODELS = ['en_shambler', 'en_skeleton', 'en_ghoul', 'en_cultist', 'en_brute', 'en_bloater', 'en_knight', 'en_wraith', 'en_hound', 'en_crawler', 'ally_wolf', 'boss_warden', 'boss_brine', 'boss_king'];
const HEROES = ['hero_warrior', 'hero_wizard', 'hero_monk', 'hero_hunter', 'hero_thief'];
// The axe is thrown by Gyre Axe; the rest are held.
const WEAPON_MODELS = ['sword', 'staff', 'claw', 'bow', 'dagger', 'axe'].map((w) => 'wp_' + w);
const PROPS = ['tree_a', 'tree_b', 'gibbet', 'banner', 'grave_a', 'grave_b', 'urn', 'statue', 'pillar', 'arch', 'wall', 'crypt', 'chest', 'shrine', 'brazier', 'bell', 'boat', 'ribs', 'rock_a', 'spikes', 'ballista'].map((p) => 'pr_' + p);

/** Camera-space position of the player, so props in front of them can be cut away. */
export const reveal = { value: new THREE.Vector4(0, 0, -20, 1) };
function cutaway(m: THREE.Material) {
  m.onBeforeCompile = (s) => {
    s.uniforms.uReveal = reveal;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uReveal;').replace('#include <map_fragment>', `#include <map_fragment>
      vec3 rv = -vViewPosition; float ahead = rv.z - uReveal.z;
      if (ahead > .8 && uReveal.w > 0.) {
        vec2 rd = rv.xy / -rv.z * -uReveal.z - uReveal.xy; float keep = smoothstep(1.3, 2.7, length(rd * vec2(1., .85)));
        if (keep < fract(dot(floor(gl_FragCoord.xy), vec2(.7548777, .5698403)))) discard;
      }`);
  };
}

/** What shiny surfaces reflect: a cold sky with the moon behind, and the lantern's warmth low in front. One small map, shared by every character. */
export function nightSky(renderer: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene(), pm = new THREE.PMREMGenerator(renderer);
  s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 vP; void main(){ vec3 d = normalize(vP); float up = d.y * .5 + .5;
      vec3 c = mix(vec3(.05, .042, .035), vec3(.16, .23, .28), smoothstep(.35, .95, up));
      c += vec3(2.6, 3.5, 4.2) * smoothstep(.82, .97, dot(d, normalize(vec3(-.45, .75, -.6)))) + vec3(1.0, 1.35, 1.6) * smoothstep(.75, .98, dot(d, normalize(vec3(.8, .45, -.4))));
      c += vec3(3.4, 1.9, .9) * smoothstep(.78, .98, dot(d, normalize(vec3(.15, .55, .85)))); gl_FragColor = vec4(c, 1.); }` })));
  const t = pm.fromScene(s, 0.02).texture;
  pm.dispose();
  return t;
}
/** Lit material for a character: its own maps when it was baked with them, otherwise one flat roughness. */
export function bodyMaterial(old: THREE.MeshStandardMaterial, env: THREE.Texture | null, flat: THREE.MeshStandardMaterialParameters = {}) {
  const orm = old.roughnessMap;
  return new THREE.MeshStandardMaterial({ map: old.map, normalMap: old.normalMap, ...(orm ? { roughnessMap: orm, metalnessMap: orm, aoMap: orm, roughness: 1, metalness: 1 } : { roughness: 0.72, metalness: 0.05, ...flat }), envMap: env, envMapIntensity: 1 });
}

/** Hands a texture's pixels back once they are on the GPU. They would otherwise stay in memory a second time. */
function freeOnUpload(t: THREE.Texture) {
  t.onUpdate = () => { const s = t.source, img = s.data as ImageBitmap; s.data = { width: img.width, height: img.height, complete: false }; img.close?.(); t.onUpdate = null; };
}

export class Assets {
  env: THREE.Texture | null = null;
  models: Record<string, GLTF> = {};
  tex: Record<string, THREE.Texture> = {};
  clips: Record<string, { height: number; clips: ClipMeta }> = {};
  props: Record<string, PropMeta> = {};

  /** `light` loads the smaller copies that tools/phone.mjs makes. */
  constructor(private light = false) {}

  async load(onProgress: (f: number) => void) {
    const from = BASE + (this.light ? 'phone/' : '');
    const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), tl = new THREE.TextureLoader();
    let done = 0;
    const jobs: Promise<unknown>[] = [];
    const total = () => jobs.length;
    const step = <T>(p: Promise<T>) => { const q = p.then((v) => { onProgress(++done / total()); return v; }); jobs.push(q); return q; };
    const json = (u: string) => fetch(BASE + u).then((r) => { if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); });
    step(json('models/clips.json').then((j) => (this.clips = j)));
    step(json('models/props.json').then((j) => (this.props = j)));
    for (const id of [...ENEMY_MODELS, ...HEROES, ...WEAPON_MODELS, ...PROPS]) step(gl.loadAsync(`${from}models/${id}.glb`).then((g) => {
      this.models[id] = g;
      if (this.light) g.scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; for (const t of [m?.map, m?.normalMap, m?.roughnessMap]) if (t) freeOnUpload(t); });
    }));
    const tex = (key: string, file: string, srgb: boolean, repeat: boolean) => step(tl.loadAsync(`${from}tex/${file}.webp`).then((t) => {
      // The ground shader linearises colour itself, so every texture here is sampled raw.
      t.colorSpace = THREE.NoColorSpace;
      if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = srgb ? 8 : 4;
      this.tex[key] = t;
    }));
    for (const k of ['mud', 'grass', 'stone']) { tex(k, 'tx_' + k, true, true); tex(k + 'H', `tx_${k}_h`, false, true); }
    tex('vfx', 'vfx', false, false);
    tex('decals', 'decals', false, false);
    tex('loot', 'loot', true, false);
    await Promise.all(jobs);
    for (const id of [...PROPS, ...WEAPON_MODELS]) {
      const m = this.propMesh(id).material as THREE.MeshStandardMaterial;
      m.roughness = 0.8;
      if (/^pr_(tree|wall|arch|crypt|gibbet|pillar|statue|boat|ribs|rock|bell|grave_b)/.test(id)) cutaway(m);
      if (m.map) m.map.anisotropy = 4;
    }
  }

  /** Rough size of the loaded textures on the GPU, with their mipmaps. */
  get megabytes() {
    const all = new Set<THREE.Texture>(Object.values(this.tex));
    for (const id in this.models) this.models[id].scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; for (const t of [m?.map, m?.normalMap, m?.roughnessMap]) if (t) all.add(t); });
    let n = 0;
    for (const t of all) { const i = t.image as { width: number; height: number }; n += (i.width * i.height * 16) / 3; }
    return n / 1048576;
  }

  propMesh(id: string): THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
    let m!: THREE.Mesh;
    this.models[id].scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) m = o as THREE.Mesh; });
    return m as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  }
  prop(id: string): THREE.Mesh {
    const s = this.propMesh(id), m = new THREE.Mesh(s.geometry, s.material);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}
