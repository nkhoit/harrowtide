/**
 * Shrinks public/models/*.glb for the web: meshopt compression, small vertex formats, and animation keys that only repeat a
 * straight line dropped. Safe to run twice. Weapons are left alone: character.py reads them to arm the enemies.
 * node tools/compress.mjs [id ...]
 */
import { NodeIO, VertexLayout } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRONOS_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, prune, quantize, reorder, resample } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { readdirSync, statSync } from 'node:fs';

await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP]).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder }).setVertexLayout(VertexLayout.SEPARATE);
const only = process.argv.slice(2), dir = 'public/models/';
let before = 0, after = 0;
for (const f of readdirSync(dir).filter((n) => n.endsWith('.glb') && !n.startsWith('wp_') && (!only.length || only.includes(n.slice(0, -4))))) {
  const doc = await io.read(dir + f);
  before += statSync(dir + f).size;
  // Positions stay in metres, because the game builds props and crowds straight from them; trailing bits below 0.1 mm only cost bytes.
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) { const a = p.getAttribute('POSITION'), v = a.getArray(); a.setArray(v.map((x) => Math.round(x * 8192) / 8192)); }
  await doc.transform(dedup(), resample({ tolerance: 2e-4 }), prune({ keepAttributes: false }), reorder({ encoder: MeshoptEncoder, target: 'size' }), quantize({ pattern: /^(NORMAL|TEXCOORD_\d|JOINTS_\d|WEIGHTS_\d)$/, quantizeNormal: 10, quantizeTexcoord: 14 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(dir + f, doc);
  after += statSync(dir + f).size;
}
console.log(`${(before / 1048576).toFixed(2)} MB -> ${(after / 1048576).toFixed(2)} MB`);
