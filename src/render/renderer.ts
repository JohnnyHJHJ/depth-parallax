import * as THREE from 'three';
import type { CameraPose, LayerSet } from '../types';
import { coverCrop } from '../framing/aspect';
import { BASE_DIST, MAX_Z, NEAR_SOFT, renderCameraPosition, windowFrustum } from './math';
import { createLayerMaterial } from './layerMaterial';
import { boxBlur } from '../layers/maskOps';
import { ZERO_POSE } from '../camera/tracks';

const NEAR = 0.05, FAR = 50;
/** Box-blur radius (two passes) applied to depth before displacement. */
const DEPTH_BLUR = 3;

interface Framing { outW: number; outH: number; crop: { pan: { x: number; y: number }; zoom: number }; overscan: number }

/** Draws a LayerSet as depth-displaced meshes seen through a fixed window at the focus plane. */
export class ParallaxRenderer {
  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera();
  private meshes: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>[] = [];
  private textures: THREE.Texture[] = [];
  private size = { w: 0, h: 0 };
  private framing: Framing = { outW: 1080, outH: 1920, crop: { pan: { x: 0, y: 0 }, zoom: 1 }, overscan: 1 };
  private pose: CameraPose = ZERO_POSE;
  private focus = 0.5;
  private intensity = 0.6;

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: false });
    this.gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.gl.setClearColor(0x000000, 1);
    this.camera.matrixAutoUpdate = true;
  }

  setLayers(ls: LayerSet): void {
    this.clearLayers();
    this.size = { w: ls.width, h: ls.height };
    const texel = new THREE.Vector2(1 / ls.width, 1 / ls.height);
    const segX = Math.min(512, Math.ceil(ls.width / 3)), segY = Math.min(512, Math.ceil(ls.height / 3));
    ls.layers.forEach((layer, k) => {
      const n = ls.width * ls.height;
      const rgba = new Uint8Array(n * 4);
      const dep = new Uint8Array(n);
      let minDepth = 0;
      if (k > 0) {
        minDepth = 1;
        for (let i = 0; i < n; i++) if (layer.alpha[i] > 0.5 && layer.depth.data[i] < minDepth) minDepth = layer.depth.data[i];
      }
      // Smoothed depth turns hard steps into gentle slopes the mesh can follow without comb-like teeth.
      const clamped = new Float32Array(n);
      for (let i = 0; i < n; i++) clamped[i] = Math.max(minDepth, layer.depth.data[i]);
      const smooth = boxBlur(boxBlur(clamped, ls.width, ls.height, DEPTH_BLUR), ls.width, ls.height, DEPTH_BLUR);
      for (let i = 0; i < n; i++) {
        rgba[i * 4] = layer.image.data[i * 4];
        rgba[i * 4 + 1] = layer.image.data[i * 4 + 1];
        rgba[i * 4 + 2] = layer.image.data[i * 4 + 2];
        rgba[i * 4 + 3] = Math.round(layer.alpha[i] * 255);
        dep[i] = Math.round(Math.min(1, Math.max(0, smooth[i])) * 255);
      }
      const color = new THREE.DataTexture(rgba, ls.width, ls.height, THREE.RGBAFormat);
      const depth = new THREE.DataTexture(dep, ls.width, ls.height, THREE.RedFormat);
      for (const t of [color, depth]) {
        t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
        t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
        t.colorSpace = THREE.NoColorSpace;
        t.needsUpdate = true;
        this.textures.push(t);
      }
      const mat = createLayerMaterial(color, depth, texel, k > 0, minDepth);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, segX, segY), mat);
      mesh.renderOrder = k;
      mesh.frustumCulled = false;
      this.meshes.push(mesh);
      this.scene.add(mesh);
    });
    this.apply();
  }

  /** outW×outH is the drawing-buffer size (its ratio sets the frame aspect). */
  setFraming(outW: number, outH: number, crop: { pan: { x: number; y: number }; zoom: number }, overscan: number): void {
    this.framing = { outW, outH, crop, overscan };
    this.gl.setSize(outW, outH, false);
    this.apply();
  }

  setPose(p: CameraPose, focusDepth: number, depthIntensity: number): void {
    this.pose = p; this.focus = focusDepth; this.intensity = depthIntensity;
    this.apply();
  }

  render(): void {
    this.gl.render(this.scene, this.camera);
  }

  dispose(): void {
    this.clearLayers();
    this.gl.dispose();
    this.gl.forceContextLoss(); // dispose() alone keeps the context alive; browsers cap live contexts
  }

  private clearLayers(): void {
    for (const m of this.meshes) { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
    for (const t of this.textures) t.dispose();
    this.meshes = []; this.textures = [];
  }

  private apply(): void {
    const { outW, outH, crop, overscan } = this.framing;
    const aspect = outW / outH;
    if (this.size.w) {
      const c = coverCrop(this.size.w, this.size.h, outW, outH, crop.pan, crop.zoom);
      for (const m of this.meshes) {
        const u = m.material.uniforms;
        u.uCropCenter.value.set((c.sx + c.sw / 2) / this.size.w, (c.sy + c.sh / 2) / this.size.h);
        u.uCropHalf.value.set(c.sw / 2 / this.size.w, c.sh / 2 / this.size.h);
        u.uAspect.value = aspect;
        u.uFocus.value = this.focus;
        u.uIntensity.value = this.intensity;
        u.uMaxZ.value = MAX_Z;
        u.uNearSoft.value = NEAR_SOFT;
        u.uDist.value = BASE_DIST;
      }
    }
    const position = renderCameraPosition(this.pose);
    const scale = (1 - this.pose.dolly) / overscan;
    const f = windowFrustum(position, aspect * scale, scale, NEAR);
    this.camera.position.set(...position);
    this.camera.rotation.set(0, 0, 0);
    this.camera.updateMatrixWorld(true);
    this.camera.projectionMatrix.makePerspective(f.left, f.right, f.top, f.bottom, NEAR, FAR);
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
  }
}
