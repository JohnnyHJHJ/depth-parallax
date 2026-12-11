import * as THREE from 'three';

const vertex = /* glsl */ `
uniform sampler2D tDepth;
uniform float uFocus, uIntensity, uMaxZ, uNearSoft, uDist, uAspect, uMinDepth;
uniform vec2 uCropCenter, uCropHalf;
varying vec2 vUv;

void main() {
  vec2 img = vec2(uv.x, 1.0 - uv.y);           // image space, y down
  vUv = img;
  float d = max(texture2D(tDepth, img).r, uMinDepth);
  float z = (d - uFocus) * uIntensity * uMaxZ;
  if (z > 0.0) z = z / (1.0 + z / uNearSoft);   // keep in sync with zForDepth()
  vec2 w = vec2((img.x - uCropCenter.x) / uCropHalf.x * uAspect, -(img.y - uCropCenter.y) / uCropHalf.y);
  // Unproject along the rest-camera ray so the layer looks identical at rest whatever its depth.
  vec3 pos = vec3(w * (uDist - z) / uDist, z);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}
`;

const fragment = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform float uIsFront, uMinDepth;
uniform vec2 uTexel;
varying vec2 vUv;

float depthAt(vec2 p) { return max(texture2D(tDepth, p).r, uMinDepth); }

void main() {
  vec4 c = texture2D(tColor, vUv);
  float a = c.a;
  if (uIsFront > 0.5) {
    // Fade only the layer's own outline where depth jumps, so nothing stretches like a rubber sheet;
    // steep edges inside the subject keep their pixels.
    vec2 e = uTexel * 2.0;
    float edge = max(abs(depthAt(vUv + vec2(e.x, 0.0)) - depthAt(vUv - vec2(e.x, 0.0))),
                     abs(depthAt(vUv + vec2(0.0, e.y)) - depthAt(vUv - vec2(0.0, e.y))));
    vec2 b = uTexel * 3.0;
    float amin = min(min(texture2D(tColor, vUv + vec2(b.x, 0.0)).a, texture2D(tColor, vUv - vec2(b.x, 0.0)).a),
                     min(texture2D(tColor, vUv + vec2(0.0, b.y)).a, texture2D(tColor, vUv - vec2(0.0, b.y)).a));
    float boundary = 1.0 - smoothstep(0.5, 0.95, amin);
    a *= 1.0 - boundary * smoothstep(0.04, 0.12, edge);
  }
  if (a < 0.01) discard;
  gl_FragColor = vec4(c.rgb * a, a);
}
`;

export function createLayerMaterial(color: THREE.Texture, depth: THREE.Texture, texel: THREE.Vector2, isFront: boolean, minDepth: number) {
  return new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: {
      tColor: { value: color },
      tDepth: { value: depth },
      uFocus: { value: 0.5 },
      uIntensity: { value: 0.6 },
      uMaxZ: { value: 1 },
      uNearSoft: { value: 1 },
      uDist: { value: 1 },
      uAspect: { value: 1 },
      uMinDepth: { value: minDepth },
      uCropCenter: { value: new THREE.Vector2(0.5, 0.5) },
      uCropHalf: { value: new THREE.Vector2(0.5, 0.5) },
      uTexel: { value: texel },
      uIsFront: { value: isFront ? 1 : 0 },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
}
