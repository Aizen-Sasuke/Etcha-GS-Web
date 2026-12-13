import React, { useEffect, useRef, useState } from 'react';
import { hexToRgb } from '../theme/contrast';
import { GlassMaterialVariant, ThemeEffect } from '../types/etcha';

interface WebGLMaterialCanvasProps {
  materialVariant?: GlassMaterialVariant;
  effect?: ThemeEffect;
  ambientStart: string;
  ambientEnd: string;
  ambientHighlight: string;
  ambientTertiary: string;
  frameIntervalMs: number;
  animate: boolean;
  flashRef?: React.MutableRefObject<number>;
  className?: string;
  scoped?: boolean;
}

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision mediump float;
varying vec2 v_uv;

uniform vec2 u_res;
uniform float u_time;
uniform int u_mode;
uniform vec2 u_pointer;
uniform float u_flash;
uniform vec3 u_start;
uniform vec3 u_end;
uniform vec3 u_hi;
uniform vec3 u_ter;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  vec3 a = fract(p.xyx * vec3(123.34, 234.34, 345.65));
  a += dot(a, a + 34.45);
  return fract(vec2(a.x * a.y, a.y * a.z));
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = rot * p * 2.05;
    a *= 0.5;
  }
  return v;
}

// Returns vec2(minDist, edgeDist)
vec2 voronoiEdge(vec2 x, float drift) {
  vec2 n = floor(x);
  vec2 f = fract(x);
  float md = 8.0;
  float md2 = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      o = 0.5 + 0.38 * sin(drift + 6.2831 * o);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md) {
        md2 = md;
        md = d;
      } else if (d < md2) {
        md2 = d;
      }
    }
  }
  return vec2(sqrt(md), sqrt(md2) - sqrt(md));
}

void main() {
  vec2 aspect = vec2(u_res.x / max(1.0, u_res.y), 1.0);
  vec2 uv = v_uv;
  vec2 p = (uv - 0.5) * aspect;
  vec2 ptr = (u_pointer - 0.5) * aspect;
  float t = u_time;

  vec3 base = mix(u_start, u_end, smoothstep(0.0, 1.0, uv.y * 0.75 + uv.x * 0.25));
  vec3 col = base;

  if (u_mode == 1) {
    // 1. FrostXGlass: Glacial Voronoi crystal plates + refractive frost glints
    vec2 vor = voronoiEdge(p * 4.2 + vec2(t * 0.03, -t * 0.02), t * 0.15);
    float facetLine = 1.0 - smoothstep(0.0, 0.075, vor.y);
    float rime = fbm(p * 5.5 + t * 0.06);
    float ptrGlow = exp(-dot(p - ptr, p - ptr) * 4.5);
    col = mix(base, u_hi * 0.55, 0.24 * (1.0 - vor.x));
    col += u_ter * facetLine * (0.28 + 0.35 * ptrGlow);
    col += u_hi * smoothstep(0.52, 0.9, rime) * 0.22;
    col += vec3(0.82, 0.95, 1.0) * ptrGlow * 0.16;
  } else if (u_mode == 2) {
    // 2. Summer Melt: Warm sunlit amber honey caustics & convective heat
    float w1 = sin(p.x * 7.5 + t * 0.8 + sin(p.y * 5.0 - t * 0.5));
    float w2 = cos(p.y * 6.5 - t * 0.65 + cos(p.x * 4.5 + t * 0.4));
    float caustic = pow(clamp(0.5 + 0.5 * (w1 * w2), 0.0, 1.0), 3.0);
    float honeyPool = fbm(p * 3.0 + vec2(0.0, -t * 0.16));
    float sunGlow = exp(-dot(p - ptr * 0.6, p - ptr * 0.6) * 2.6);
    col = mix(base, u_hi, 0.16 + 0.22 * honeyPool);
    col += vec3(1.0, 0.96, 0.82) * caustic * 0.28;
    col += u_ter * smoothstep(0.45, 0.9, honeyPool) * 0.14;
    col += vec3(1.0, 0.88, 0.62) * sunGlow * 0.18;
  } else if (u_mode == 3) {
    // 3. Thunderstorm Rain: Rolling storm clouds + window condensation + lightning flare
    float clouds = fbm(p * 2.8 + vec2(t * 0.14, t * 0.04));
    float streaks = fbm(vec2(p.x * 26.0, p.y * 2.5 + t * 0.75));
    col = mix(base, vec3(0.11, 0.19, 0.32), clouds * 0.55);
    col += u_hi * smoothstep(0.55, 0.92, streaks) * 0.11;
    // Lightning cloud illumination
    vec2 boltPos = vec2(0.18, 0.28);
    float flashSpread = exp(-dot(p - boltPos, p - boltPos) * 1.4);
    col += mix(u_hi, vec3(0.9, 0.96, 1.0), 0.65) * u_flash * (0.28 + 0.65 * flashSpread) * (0.6 + 0.6 * clouds);
  } else if (u_mode == 4) {
    // 4. Apocalyptic Overgrown: Concrete grit + creeping moss haze + toxic smog
    float grime = fbm(p * 4.0 + vec2(t * 0.04, -t * 0.02));
    float edgeMask = smoothstep(0.25, 0.92, length(p));
    float mossPatch = smoothstep(0.46, 0.78, fbm(p * 5.2 + 2.1));
    col = mix(base, vec3(0.10, 0.13, 0.09), grime * 0.45);
    col = mix(col, u_hi * 0.42, mossPatch * edgeMask * 0.52);
    col += u_ter * smoothstep(0.62, 0.95, grime) * 0.14;
  } else if (u_mode == 5) {
    // 5. Liquid Mercury: Domain-warped fluid metal normals + studio chrome reflection
    vec2 q = vec2(fbm(p * 2.4 + t * 0.18), fbm(p * 2.4 + vec2(5.2, 1.3) - t * 0.15));
    float h = fbm(p * 3.0 + 2.2 * q + t * 0.12);
    float hx = fbm((p + vec2(0.015, 0.0)) * 3.0 + 2.2 * q + t * 0.12);
    float hy = fbm((p + vec2(0.0, 0.015)) * 3.0 + 2.2 * q + t * 0.12);
    vec3 n = normalize(vec3((h - hx) * 14.0, (h - hy) * 14.0, 1.0));
    vec3 lightDir = normalize(vec3(ptr.x * 1.5 + 0.35, ptr.y * 1.5 + 0.55, 0.85));
    vec3 halfVec = normalize(lightDir + vec3(0.0, 0.0, 1.0));
    float diff = max(dot(n, lightDir), 0.0);
    float spec = pow(max(dot(n, halfVec), 0.0), 28.0);
    float fresnel = pow(1.0 - max(n.z, 0.0), 2.4);
    float horizon = smoothstep(-0.18, 0.22, n.y + 0.18 * sin(n.x * 4.0 + t * 0.4));
    vec3 chrome = mix(vec3(0.04, 0.05, 0.07), vec3(0.76, 0.82, 0.90), horizon * 0.48 + diff * 0.34);
    col = mix(base, chrome, 0.65);
    col += vec3(0.95, 0.98, 1.0) * spec * 0.62;
    col += vec3(0.62, 0.72, 0.88) * fresnel * 0.25;
  } else if (u_mode == 6) {
    // 6. Bioluminescent Abyss: Volumetric underwater rays + sonar ring + plankton glow
    float rayAngle = p.x * 3.4 - p.y * 1.2;
    float rays = pow(0.5 + 0.5 * sin(rayAngle * 3.0 + t * 0.4 + fbm(p * 2.0) * 3.0), 4.0);
    float rayFade = smoothstep(-0.7, 0.65, p.y);
    float filaments = smoothstep(0.58, 0.88, fbm(p * 3.8 + vec2(0.0, -t * 0.22)));
    float sonarPhase = fract(t * 0.22);
    float sonarDist = length(p - ptr * 0.35);
    float sonarRing = exp(-pow((sonarDist - sonarPhase * 1.35) * 26.0, 2.0)) * (1.0 - sonarPhase);
    col = base + u_hi * rays * rayFade * 0.26;
    col += u_ter * filaments * 0.24;
    col += vec3(0.4, 1.0, 0.92) * sonarRing * 0.38;
  } else if (u_mode == 7) {
    // 7. Sakura Twilight: Atmospheric Kyoto dusk wash + sumi-e mist & lantern bloom
    float mist1 = fbm(vec2(p.x * 2.1 + t * 0.07, p.y * 3.2));
    float horizonGlow = exp(-pow((uv.y - 0.72) * 3.2, 2.0));
    float ptrBloom = exp(-dot(p - ptr * 0.5, p - ptr * 0.5) * 3.0);
    col = base;
    col += u_hi * smoothstep(0.35, 0.85, mist1) * 0.22;
    col += u_ter * horizonGlow * 0.22;
    col += vec3(1.0, 0.72, 0.85) * ptrBloom * 0.16;
  } else if (u_mode == 8) {
    // 8. Obsidian Magma: Voronoi basalt plates + incandescent molten fissures
    vec2 vor = voronoiEdge(p * 3.8 + vec2(0.0, t * 0.025), t * 0.08);
    float lavaHeat = 0.65 + 0.35 * sin(t * 1.4 + vor.x * 6.0 + fbm(p * 3.0) * 4.0);
    float fissure = exp(-vor.y * 18.0);
    float outerHeat = exp(-vor.y * 5.0);
    float rockShade = fbm(p * 6.0);
    col = mix(base, vec3(0.03, 0.02, 0.02), 0.35 + rockShade * 0.35);
    col += u_hi * outerHeat * 0.45 * lavaHeat;
    col += mix(u_hi, u_ter, fissure) * fissure * 1.15 * lavaHeat;
  } else if (u_mode == 9) {
    // 9. Holographic Prism: Thin-film spectral interference + crystal facets
    float angle = atan(p.y - ptr.y * 0.4, p.x - ptr.x * 0.4);
    float wave = fbm(p * 2.5 + t * 0.16) * 4.0 + length(p - ptr * 0.4) * 3.2 + angle * 0.5 - t * 0.45;
    vec3 spectral = 0.5 + 0.5 * cos(wave + vec3(0.0, 2.094, 4.188));
    vec2 vor = voronoiEdge(p * 3.4, t * 0.1);
    float facet = 1.0 - smoothstep(0.0, 0.08, vor.y);
    col = mix(base, spectral * 0.48, 0.34);
    col += spectral * facet * 0.28;
  } else {
    // 0. Standard / Glass & Elemental mesh drift
    float w = fbm(p * 2.0 + vec2(t * 0.08, -t * 0.06));
    float ptrGlow = exp(-dot(p - ptr, p - ptr) * 2.8);
    col = mix(base, u_hi, w * 0.24);
    col += u_ter * smoothstep(0.45, 0.9, w) * 0.18;
    col += u_hi * ptrGlow * 0.12;
  }

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

function resolveModeInt(
  materialVariant?: GlassMaterialVariant,
  effect?: ThemeEffect
): number {
  switch (materialVariant) {
    case 'frost_ice':
      return 1;
    case 'summer_melt':
      return 2;
    case 'storm_rain':
      return 3;
    case 'apocalyptic_moss':
      return 4;
    case 'liquid_mercury':
      return 5;
    case 'bioluminescent':
      return 6;
    case 'sakura_twilight':
      return 7;
    case 'obsidian_magma':
      return 8;
    case 'holo_prism':
      return 9;
    default:
      if (effect === 'frozen_liquid') return 1;
      if (effect === 'volcano_magma') return 8;
      if (effect === 'cosmic_prism') return 9;
      return 0;
  }
}

function rgbVec3(hex: string): [number, number, number] {
  const { r, g, b } = hexToRgb(hex);
  return [r / 255, g / 255, b / 255];
}

export const WebGLMaterialCanvas: React.FC<WebGLMaterialCanvasProps> = ({
  materialVariant,
  effect,
  ambientStart,
  ambientEnd,
  ambientHighlight,
  ambientTertiary,
  frameIntervalMs,
  animate,
  flashRef,
  className = '',
  scoped = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [supported, setSupported] = useState(true);

  const propsRef = useRef({
    mode: resolveModeInt(materialVariant, effect),
    start: rgbVec3(ambientStart),
    end: rgbVec3(ambientEnd),
    hi: rgbVec3(ambientHighlight),
    ter: rgbVec3(ambientTertiary),
    frameIntervalMs,
    animate,
  });

  propsRef.current = {
    mode: resolveModeInt(materialVariant, effect),
    start: rgbVec3(ambientStart),
    end: rgbVec3(ambientEnd),
    hi: rgbVec3(ambientHighlight),
    ter: rgbVec3(ambientTertiary),
    frameIntervalMs,
    animate,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'low-power',
    });

    if (!gl) {
      setSupported(false);
      return;
    }

    const compileShader = (type: number, source: string) => {
      const sh = gl.createShader(type);
      if (!sh) return null;
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        gl.deleteShader(sh);
        return null;
      }
      return sh;
    };

    const vs = compileShader(gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) {
      setSupported(false);
      return;
    }

    const prog = gl.createProgram();
    if (!prog) {
      setSupported(false);
      return;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      setSupported(false);
      return;
    }
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const locRes = gl.getUniformLocation(prog, 'u_res');
    const locTime = gl.getUniformLocation(prog, 'u_time');
    const locMode = gl.getUniformLocation(prog, 'u_mode');
    const locPtr = gl.getUniformLocation(prog, 'u_pointer');
    const locFlash = gl.getUniformLocation(prog, 'u_flash');
    const locStart = gl.getUniformLocation(prog, 'u_start');
    const locEnd = gl.getUniformLocation(prog, 'u_end');
    const locHi = gl.getUniformLocation(prog, 'u_hi');
    const locTer = gl.getUniformLocation(prog, 'u_ter');

    const pointer = { x: 0.5, y: 0.72, tx: 0.5, ty: 0.72 };

    const updateSize = () => {
      const parent = canvas.parentElement;
      const w = scoped && parent ? parent.clientWidth : window.innerWidth;
      const h = scoped && parent ? parent.clientHeight : window.innerHeight;
      const dpr = scoped ? 1 : Math.min(window.devicePixelRatio || 1, 1.35);
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      gl.viewport(0, 0, canvas.width, canvas.height);
    };

    updateSize();
    const ro =
      scoped && canvas.parentElement && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(updateSize)
        : null;
    if (ro && canvas.parentElement) ro.observe(canvas.parentElement);
    window.addEventListener('resize', updateSize);

    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointer.tx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      pointer.ty = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    };
    window.addEventListener('pointermove', onMove, { passive: true });

    let animId = 0;
    let lastDraw = 0;

    const draw = (nowMs: number) => {
      const cfg = propsRef.current;
      if (cfg.animate) {
        animId = requestAnimationFrame(draw);
        if (lastDraw !== 0 && nowMs - lastDraw < cfg.frameIntervalMs * 0.88) {
          return;
        }
        lastDraw = nowMs;
      }

      pointer.x += (pointer.tx - pointer.x) * 0.08;
      pointer.y += (pointer.ty - pointer.y) * 0.08;

      gl.useProgram(prog);
      gl.uniform2f(locRes, canvas.width, canvas.height);
      gl.uniform1f(locTime, nowMs * 0.001);
      gl.uniform1i(locMode, cfg.mode);
      gl.uniform2f(locPtr, pointer.x, pointer.y);
      gl.uniform1f(locFlash, flashRef?.current ?? 0);
      gl.uniform3f(locStart, cfg.start[0], cfg.start[1], cfg.start[2]);
      gl.uniform3f(locEnd, cfg.end[0], cfg.end[1], cfg.end[2]);
      gl.uniform3f(locHi, cfg.hi[0], cfg.hi[1], cfg.hi[2]);
      gl.uniform3f(locTer, cfg.ter[0], cfg.ter[1], cfg.ter[2]);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };

    if (propsRef.current.animate) {
      animId = requestAnimationFrame(draw);
    } else {
      draw(1200);
    }

    return () => {
      if (animId) cancelAnimationFrame(animId);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', updateSize);
      window.removeEventListener('pointermove', onMove);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [scoped, animate, flashRef]);

  if (!supported) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none h-full w-full ${className}`}
    />
  );
};
