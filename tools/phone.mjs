/**
 * Builds the light copies of public/models and public/tex that touch devices load, in public/phone. iOS ends a page that uses too
 * much memory without saying so, and a texture costs its full size on the GPU however small the file is.
 * Run it after compress.mjs or pack_art.py. node tools/phone.mjs [id ...]
 */
import { NodeIO, VertexLayout } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRONOS_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, listTextureSlots, prune, quantize, reorder, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { mkdirSync, readdirSync, statSync } from 'node:fs';

/** Longest texture side for colour, surface normals and roughness, and the share of triangles kept. A hero is about 100 pixels tall on a phone. */
const BUDGET = [
  [/^(hero|boss)_/, { color: 512, normal: 512, rough: 256, keep: 0.4 }],
  [/^(en|ally)_/, { color: 512, normal: 256, rough: 256, keep: 0.4 }],
  [/^pr_(arch|boat|crypt|gibbet|ribs|statue|tree_a|tree_b|wall)$/, { color: 512, normal: 256, rough: 256, keep: 0.35 }],
  [/./, { color: 256, normal: 256, rough: 128, keep: 0.35 }],
];
const TEX = { decals: 0.5, loot: 1, vfx: 1, tx_mud: 0.5, tx_grass: 0.5, tx_stone: 0.5, tx_mud_h: 0.5, tx_grass_h: 0.5, tx_stone_h: 0.5 };

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP]).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder }).setVertexLayout(VertexLayout.SEPARATE);
const only = process.argv.slice(2), from = 'public/', to = 'public/phone/', wanted = (id) => !only.length || only.includes(id);
for (const d of ['models', 'tex']) mkdirSync(to + d, { recursive: true });
let before = 0, after = 0, gpu = 0;
const count = (f) => { before += statSync(from + f).size; after += statSync(to + f).size; };
const onGpu = (w, h) => (gpu += (w * h * 4 * 4) / 3 / 1048576);

for (const f of readdirSync(from + 'models').filter((n) => n.endsWith('.glb') && wanted(n.slice(0, -4)))) {
  const doc = await io.read(`${from}models/${f}`), b = BUDGET.find(([re]) => re.test(f.slice(0, -4)))[1];
  for (const t of doc.getRoot().listTextures()) {
    const slot = listTextureSlots(t).join(), max = /normal/.test(slot) ? b.normal : /baseColor/.test(slot) ? b.color : b.rough;
    const { data, info } = await sharp(t.getImage()).resize(max, max, { fit: 'inside', withoutEnlargement: true, kernel: 'lanczos3' }).webp({ quality: 84, effort: 6 }).toBuffer({ resolveWithObject: true });
    t.setImage(data).setMimeType('image/webp'); onGpu(info.width, info.height);
  }
  await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: b.keep, error: 0.02 }), dedup(), prune({ keepAttributes: false }), reorder({ encoder: MeshoptEncoder, target: 'size' }), quantize({ pattern: /^(NORMAL|TEXCOORD_\d|JOINTS_\d|WEIGHTS_\d)$/, quantizeNormal: 10, quantizeTexcoord: 14 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(`${to}models/${f}`, doc);
  count(`models/${f}`);
}
for (const [id, k] of Object.entries(TEX)) if (wanted(id)) {
  const src = sharp(`${from}tex/${id}.webp`), { width } = await src.metadata();
  const info = await src.resize(Math.round(width * k)).webp({ quality: 84, effort: 6 }).toFile(`${to}tex/${id}.webp`);
  onGpu(info.width, info.height); count(`tex/${id}.webp`);
}
console.log(`${(before / 1048576).toFixed(1)} MB -> ${(after / 1048576).toFixed(1)} MB to download, ${gpu.toFixed(0)} MB of textures on the GPU`);
