// Small cinematic grade: edge chromatic aberration, lens vignette and fine grain.
// This is the web stand-in for a filmic post stack; it is not RTX or Lumen.
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export function createFilmPass() {
  return new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      time: { value: 0 },
      resolution: { value: [1, 1] },
      grain: { value: 0.008 },
      vignette: { value: 0.22 },
      aberration: { value: 0.0008 },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      uniform sampler2D tDiffuse;
      uniform float time;
      uniform vec2 resolution;
      uniform float grain;
      uniform float vignette;
      uniform float aberration;
      varying vec2 vUv;

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      void main() {
        vec2 uv = vUv;
        vec2 d = uv - 0.5;
        float r2 = dot(d, d);
        float ab = aberration * (0.25 + r2 * 2.2);
        vec3 col;
        col.r = texture2D(tDiffuse, uv + d * ab).r;
        col.g = texture2D(tDiffuse, uv).g;
        col.b = texture2D(tDiffuse, uv - d * ab).b;

        float vig = smoothstep(0.95, 0.18, r2 * 1.35);
        col *= mix(1.0, vig, vignette);

        float n = hash(uv * resolution + vec2(time * 37.0, time * 19.0)) - 0.5;
        col += n * grain;

        col = (col - 0.5) * 1.035 + 0.5;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}
