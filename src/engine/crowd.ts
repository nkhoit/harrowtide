import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { bodyMaterial } from './assets';

export interface ClipInfo { row: number; frames: number; dur: number; loop: boolean; hit: number; speed: number }
const RATE = 45; // baked poses per second

/**
 * Draws hundreds of skinned characters in one call. Every pose of every clip is baked into a bone-matrix
 * texture at load; each instance only carries two row numbers and a blend weight.
 */
export class Crowd {
  group = new THREE.Group();
  private parts: THREE.InstancedMesh[] = [];
  clips: Record<string, ClipInfo> = {};
  capacity: number;
  count = 0;
  private anim: THREE.InstancedBufferAttribute;
  private tint: THREE.InstancedBufferAttribute;
  private frost: THREE.InstancedBufferAttribute;
  private m: Float32Array;

  constructor(gltf: GLTF, meta: Record<string, { dur: number; loop?: boolean; hit?: number; speed?: number }>, capacity: number, env: THREE.Texture | null, look: Partial<THREE.MeshStandardMaterialParameters> = {}, dim = true) {
    this.capacity = capacity;
    // A body and the weapon it carries are separate meshes on one skeleton.
    const skins: THREE.SkinnedMesh[] = [];
    gltf.scene.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) skins.push(o as THREE.SkinnedMesh); });
    const src = skins[0];
    const bones = src.skeleton.bones.length;
    const mixer = new THREE.AnimationMixer(gltf.scene);
    const rows: Float32Array[] = [];
    for (const clip of gltf.animations) {
      const info = meta[clip.name];
      if (!info) continue;
      const n = Math.max(2, Math.round(info.dur * RATE));
      this.clips[clip.name] = { row: rows.length, frames: n, dur: info.dur, loop: !!info.loop, hit: info.hit ?? 0.5, speed: info.speed ?? 0 };
      const act = mixer.clipAction(clip);
      act.play();
      for (let f = 0; f < n; f++) {
        // Loops skip the duplicate last frame; one-shots end exactly on it.
        mixer.setTime(Math.min(clip.duration - 1e-4, (f / (info.loop ? n : n - 1)) * clip.duration));
        gltf.scene.updateMatrixWorld(true);
        src.skeleton.update();
        const bm = src.skeleton.boneMatrices!, row = new Float32Array(bones * 12);
        for (let b = 0; b < bones; b++) for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) row[b * 12 + r * 4 + c] = bm[b * 16 + c * 4 + r];
        rows.push(row);
      }
      act.stop();
      mixer.uncacheAction(clip);
    }
    const data = new Float32Array(bones * 12 * rows.length);
    rows.forEach((r, i) => data.set(r, i * bones * 12));
    const tex = new THREE.DataTexture(data, bones * 3, rows.length, THREE.RGBAFormat, THREE.FloatType);
    tex.needsUpdate = true;

    this.anim = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.tint = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.frost = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    for (const a of [this.anim, this.tint, this.frost]) a.setUsage(THREE.DynamicDrawUsage);
    const skin = /* glsl */ `
      attribute vec4 aJoint; attribute vec4 aWeight; attribute vec4 iAnim; attribute vec4 iTint; attribute float iFrost;
      uniform highp sampler2D uBones;
      mat4 boneAt(float j, float row){ int x = int(j) * 3, y = int(row);
        vec4 a = texelFetch(uBones, ivec2(x, y), 0), b = texelFetch(uBones, ivec2(x + 1, y), 0), c = texelFetch(uBones, ivec2(x + 2, y), 0);
        return mat4(a.x, b.x, c.x, 0., a.y, b.y, c.y, 0., a.z, b.z, c.z, 0., a.w, b.w, c.w, 1.); }
      mat4 poseAt(float row){ return boneAt(aJoint.x, row) * aWeight.x + boneAt(aJoint.y, row) * aWeight.y + boneAt(aJoint.z, row) * aWeight.z + boneAt(aJoint.w, row) * aWeight.w; }
      mat4 crowdPose(){ return iAnim.z > .001 ? poseAt(iAnim.x) * (1. - iAnim.z) + poseAt(iAnim.y) * iAnim.z : poseAt(iAnim.x); }`;
    const patch = (sh: { uniforms: Record<string, unknown>; vertexShader: string; fragmentShader: string }, lit: boolean) => {
      sh.uniforms.uBones = { value: tex };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${skin}\nvarying vec4 vTint; varying vec3 vState; varying vec3 vObj;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          ${lit ? '' : 'mat4 cp = crowdPose();'}
          transformed = (cp * vec4(transformed, 1.)).xyz; vTint = iTint; vState = vec3(iAnim.w, iFrost, 0.); vObj = position;`);
      if (lit) sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nmat4 cp = crowdPose(); objectNormal = mat3(cp) * objectNormal;');
      const dissolve = 'float dn = fract(sin(dot(floor(vObj * 26.), vec3(12.98, 78.23, 37.7))) * 43758.5); if (vTint.a > 0. && dn < vTint.a) discard;';
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vTint; varying vec3 vState; varying vec3 vObj;');
      if (!lit) { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>\n${dissolve}`); return; }
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
          ${dissolve}
          // A little darker and colder than the hero, so the one warm, lit figure is the player. Bosses are meant to be seen.
          float lum = dot(diffuseColor.rgb, vec3(.3, .59, .11));
          ${dim ? 'diffuseColor.rgb *= vec3(.70, .75, .78); lum *= .75;' : ''}
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.35, .62, .85) * (.35 + lum * 1.6), vState.y);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float rim = pow(1. - clamp(dot(normalize(vViewPosition), normal), 0., 1.), 3.);
          totalEmissiveRadiance += vTint.rgb * (.16 + rim * 1.7) + (diffuseColor.rgb * 1.1 + .01) * vec3(.6, .95, 1.15) * rim * .7 + vec3(.2, .5, .8) * rim * vState.y;
          if (vTint.a > 0.) totalEmissiveRadiance += vTint.rgb * 6. * smoothstep(vTint.a + .12, vTint.a, dn);
          totalEmissiveRadiance += vec3(1., .9, .8) * vState.x * (.3 + lum * 1.25);`);
    };
    for (const skin_ of skins) {
      const g = new THREE.BufferGeometry(), from = skin_.geometry, old = skin_.material as THREE.MeshStandardMaterial;
      for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, from.getAttribute(k));
      g.setAttribute('aJoint', from.getAttribute('skinIndex'));
      g.setAttribute('aWeight', from.getAttribute('skinWeight'));
      g.setIndex(from.getIndex());
      g.setAttribute('iAnim', this.anim);
      g.setAttribute('iTint', this.tint);
      g.setAttribute('iFrost', this.frost);
      const mat = bodyMaterial(old, env, look);
      if (look.transparent) Object.assign(mat, { transparent: true, opacity: look.opacity });
      mat.envMapIntensity = dim ? 0.55 : 0.9;
      if (mat.map) mat.map.anisotropy = 4;
      mat.onBeforeCompile = (sh) => patch(sh as never, true);
      mat.customProgramCacheKey = () => 'crowd' + dim;
      const mesh = new THREE.InstancedMesh(g, mat, capacity);
      if (this.parts.length) mesh.instanceMatrix = this.parts[0].instanceMatrix;
      else mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      depth.onBeforeCompile = (sh) => patch(sh as never, false);
      depth.customProgramCacheKey = () => 'crowdDepth';
      mesh.customDepthMaterial = depth;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.parts.push(mesh);
      this.group.add(mesh);
    }
    this.m = this.parts[0].instanceMatrix.array as Float32Array;
  }

  begin() { this.count = 0; }

  rowOf(clip: ClipInfo, t: number) {
    const f = t / clip.dur;
    return clip.row + (clip.loop ? Math.floor((f - Math.floor(f)) * clip.frames) : Math.min(clip.frames - 1, Math.max(0, Math.floor(f * (clip.frames - 1)))));
  }

  /** pitch/roll tilt the body around its feet, in the frame of its facing. */
  push(x: number, y: number, z: number, yaw: number, scale: number, squash: number, pitch: number, roll: number,
    rowA: number, rowB: number, blend: number, flash: number, r: number, g: number, b: number, dissolve: number, frost: number) {
    const i = this.count;
    if (i >= this.capacity) return;
    this.count++;
    const m = this.m, o = i * 16;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    const sxz = scale * (1 + squash * 0.5), syy = scale * (1 - squash);
    // R = Ry * Rx * Rz
    m[o] = (cy * cr + sy * sp * sr) * sxz; m[o + 1] = cp * sr * sxz; m[o + 2] = (-sy * cr + cy * sp * sr) * sxz; m[o + 3] = 0;
    m[o + 4] = (-cy * sr + sy * sp * cr) * syy; m[o + 5] = cp * cr * syy; m[o + 6] = (sy * sr + cy * sp * cr) * syy; m[o + 7] = 0;
    m[o + 8] = sy * cp * sxz; m[o + 9] = -sp * sxz; m[o + 10] = cy * cp * sxz; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    const a = this.anim.array as Float32Array, t = this.tint.array as Float32Array, k = i * 4;
    a[k] = rowA; a[k + 1] = rowB; a[k + 2] = blend; a[k + 3] = flash;
    t[k] = r; t[k + 1] = g; t[k + 2] = b; t[k + 3] = dissolve;
    (this.frost.array as Float32Array)[i] = frost;
  }

  end() {
    for (const p of this.parts) { p.count = this.count; p.visible = this.count > 0; }
    if (!this.count) return;
    for (const [a, n] of [[this.parts[0].instanceMatrix, 16], [this.anim, 4], [this.tint, 4], [this.frost, 1]] as const) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * n);
      a.needsUpdate = true;
    }
  }
}
