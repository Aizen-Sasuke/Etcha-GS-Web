import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  paused?: boolean;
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

// Returns vec3(minDist, edgeDist, cellIdHash)
vec3 voronoiCell(vec2 x, float drift) {
  vec2 n = floor(x);
  vec2 f = fract(x);
  float md = 8.0;
  float md2 = 8.0;
  float cid = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 seed = hash22(n + g);
      vec2 o = 0.5 + 0.38 * sin(drift + 6.2831 * seed);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md) {
        md2 = md;
        md = d;
        cid = seed.x;
      } else if (d < md2) {
        md2 = d;
      }
    }
  }
  return vec3(sqrt(md), sqrt(md2) - sqrt(md), cid);
}

void main() {
  vec2 aspect = vec2(u_res.x / max(1.0, u_res.y), 1.0);
  vec2 uv = v_uv;
  vec2 p = (uv - 0.5) * aspect;
  vec2 ptr = (u_pointer - 0.5) * aspect;
  float t = u_time;

  vec3 base = mix(u_start, u_end, smoothstep(0.0, 1.0, uv.y * 0.72 + uv.x * 0.28));
  vec3 col = base;

  if (u_mode == 1) {
    // 1. FrostXGlass: Dual-scale faceted ice plates + directional crystal specular + perimeter rime
    vec3 macro = voronoiCell(p * 3.4 + vec2(t * 0.015, -t * 0.01), t * 0.08);
    vec3 micro = voronoiCell(p * 11.0 + macro.z * 3.1, t * 0.04);
    float bevelEdge = 1.0 - smoothstep(0.0, 0.055, macro.y);
    float subFacet = 1.0 - smoothstep(0.0, 0.08, micro.y);
    float facetTilt = sin(macro.z * 19.0 + p.x * 3.0 - p.y * 2.0 + ptr.x * 2.2);
    float specularFacet = pow(clamp(0.5 + 0.5 * facetTilt, 0.0, 1.0), 4.0);
    float edgeRime = smoothstep(0.35, 0.92, length(uv - 0.5) * 1.45 + (fbm(p * 7.0) - 0.5) * 0.45);
    float ptrGlow = exp(-dot(p - ptr, p - ptr) * 3.8);

    col = mix(base, u_hi * 0.42, 0.22 * (1.0 - macro.x));
    col += u_hi * specularFacet * 0.16;
    col += mix(u_hi, u_ter, 0.7) * bevelEdge * (0.34 + 0.38 * ptrGlow);
    col += u_ter * subFacet * 0.09 * (0.4 + 0.6 * edgeRime);
    col = mix(col, mix(u_hi, vec3(0.92, 0.98, 1.0), 0.55), edgeRime * 0.18);
  } else if (u_mode == 2) {
    // 2. Summer Melt: Focused Voronoi sunlight honey caustics & warm convective nectar flow
    vec2 flowP = p * 2.9 + vec2(sin(p.y * 2.4 + t * 0.22) * 0.18, -t * 0.12);
    vec3 v1 = voronoiCell(flowP, t * 0.55);
    vec3 v2 = voronoiCell(flowP * 1.35 + vec2(1.7, -0.9), -t * 0.42);
    float causticNet = pow(1.0 - clamp(min(v1.y, v2.y) * 2.2, 0.0, 1.0), 3.0);
    float amberPool = fbm(p * 2.6 + vec2(0.0, -t * 0.14));
    float sunGlow = exp(-dot(p - ptr * 0.65, p - ptr * 0.65) * 2.4);

    col = mix(base, vec3(0.99, 0.84, 0.46), 0.18 + 0.22 * amberPool);
    col = mix(col, u_hi * 0.95, 0.12 * smoothstep(0.42, 0.88, amberPool));
    col += vec3(1.0, 0.96, 0.82) * causticNet * 0.34;
    col += vec3(1.0, 0.86, 0.54) * sunGlow * 0.20;
  } else if (u_mode == 3) {
    // 3. Thunderstorm Rain: Layered cumulonimbus anvil + wind-driven rain sheets + internal lightning
    float highCloud = fbm(p * 2.2 + vec2(t * 0.11, t * 0.03));
    float lowDeck = fbm(p * 4.4 + vec2(t * 0.22 + 3.1, -t * 0.05));
    vec2 slanted = vec2(p.x * 28.0 + p.y * 5.5, p.y * 2.6 + t * 0.88);
    float rainSheet = smoothstep(0.54, 0.92, fbm(slanted));
    float mist = smoothstep(0.35, 0.95, 1.0 - uv.y) * lowDeck;

    col = mix(base, vec3(0.08, 0.14, 0.26), highCloud * 0.62);
    col = mix(col, vec3(0.05, 0.10, 0.19), lowDeck * 0.38);
    col += u_hi * rainSheet * 0.12;
    col += vec3(0.35, 0.52, 0.72) * mist * 0.08;

    vec2 boltPos = vec2(0.16, 0.26);
    float scatter = exp(-dot(p - boltPos, p - boltPos) * 1.25);
    float cloudLit = smoothstep(0.28, 0.85, highCloud) * 0.85 + 0.25;
    col += mix(u_hi, vec3(0.92, 0.97, 1.0), 0.68) * u_flash * (0.24 + 0.76 * scatter) * cloudLit;
  } else if (u_mode == 4) {
    // 4. Apocalyptic Overgrown: Weathered pitted concrete + fissures + creeping perimeter moss + haze
    float aggregate = fbm(p * 8.5);
    float concrete = fbm(p * 3.1 + vec2(1.4, -0.7));
    float crackField = abs(fbm(p * 4.2 + 0.3) - 0.5);
    float crack = 1.0 - smoothstep(0.0, 0.032, crackField);
    float borderWeight = smoothstep(0.24, 0.95, length(p));
    float mossNoise = fbm(p * 4.6 + vec2(t * 0.02, -t * 0.015));
    float mossMask = smoothstep(0.44, 0.72, mossNoise + borderWeight * 0.28 + crack * 0.22);

    vec3 slab = mix(base, vec3(0.11, 0.13, 0.11), 0.35 + concrete * 0.35 + aggregate * 0.14);
    slab = mix(slab, vec3(0.02, 0.03, 0.02), crack * 0.72);
    vec3 mossCol = mix(vec3(0.19, 0.34, 0.07), u_hi * 0.68, smoothstep(0.45, 0.9, aggregate));
    col = mix(slab, mossCol, mossMask * 0.64);
    col += u_ter * smoothstep(0.62, 0.94, mossNoise) * 0.12;
  } else if (u_mode == 5) {
    // 5. Liquid Mercury: Crisp studio horizon environment reflection over domain-warped liquid metal
    vec2 q = vec2(fbm(p * 2.2 + t * 0.16), fbm(p * 2.2 + vec2(5.2, 1.3) - t * 0.14));
    float h = fbm(p * 2.9 + 2.35 * q + t * 0.11);
    float hx = fbm((p + vec2(0.012, 0.0)) * 2.9 + 2.35 * q + t * 0.11);
    float hy = fbm((p + vec2(0.0, 0.012)) * 2.9 + 2.35 * q + t * 0.11);
    vec3 n = normalize(vec3((h - hx) * 18.0, (h - hy) * 18.0, 1.0));
    vec3 lightDir = normalize(vec3(ptr.x * 1.4 + 0.3, ptr.y * 1.4 + 0.6, 0.85));
    vec3 halfVec = normalize(lightDir + vec3(0.0, 0.0, 1.0));

    float reflY = reflect(vec3(0.0, 0.0, -1.0), n).y;
    float skyBand = smoothstep(-0.08, 0.12, reflY + 0.12 * sin(n.x * 5.0 + t * 0.35));
    float darkFloor = smoothstep(0.28, -0.35, reflY);
    float spec = pow(max(dot(n, halfVec), 0.0), 46.0);
    float fresnel = pow(1.0 - max(n.z, 0.0), 2.8);

    vec3 envMetal = mix(vec3(0.05, 0.06, 0.08), vec3(0.84, 0.89, 0.95), skyBand * 0.72);
    envMetal = mix(envMetal, vec3(0.02, 0.03, 0.04), darkFloor * 0.45);
    col = mix(base, envMetal, 0.72);
    col += vec3(0.98, 0.99, 1.0) * spec * 0.75;
    col += vec3(0.72, 0.82, 0.96) * fresnel * 0.28;
  } else if (u_mode == 6) {
    // 6. Bioluminescent Abyss: Deep pelagic rays + pulsing Voronoi plankton cells + sonar sweep
    float rayAngle = p.x * 3.1 - p.y * 1.1;
    float rays = pow(0.5 + 0.5 * sin(rayAngle * 3.2 + t * 0.38 + fbm(p * 2.1) * 2.6), 4.0);
    float depthFade = smoothstep(-0.65, 0.72, p.y);
    vec3 cells = voronoiCell(p * 4.5 + vec2(0.0, -t * 0.09), t * 0.6);
    float bioCore = exp(-cells.x * 7.5) * (0.55 + 0.45 * sin(t * 2.1 + cells.z * 18.0));
    float filaments = smoothstep(0.60, 0.90, fbm(p * 4.2 + vec2(t * 0.05, -t * 0.18)));

    float sonarPhase = fract(t * 0.20);
    float sonarDist = length(p - ptr * 0.32);
    float sonarRing = exp(-pow((sonarDist - sonarPhase * 1.35) * 28.0, 2.0)) * (1.0 - sonarPhase);

    col = mix(base, vec3(0.01, 0.05, 0.09), smoothstep(0.45, -0.5, p.y) * 0.45);
    col += u_hi * rays * depthFade * 0.26;
    col += u_ter * filaments * 0.20;
    col += mix(u_hi, vec3(0.45, 1.0, 0.92), 0.5) * bioCore * 0.34;
    col += vec3(0.42, 1.0, 0.94) * sonarRing * 0.40;
  } else if (u_mode == 7) {
    // 7. Sakura Twilight: Kyoto ridge mist + indigo-plum dusk + warm lantern blossom glow
    float ridge = 0.22 + 0.06 * sin(p.x * 3.2 + 0.6) + 0.04 * fbm(vec2(p.x * 5.0, 1.2));
    float ridgeMask = 1.0 - smoothstep(ridge - 0.04, ridge + 0.04, uv.y);
    float mist = fbm(vec2(p.x * 2.2 + t * 0.06, p.y * 3.4));
    float horizonGlow = exp(-pow((uv.y - 0.38) * 3.0, 2.0));
    float lanternGlow = exp(-dot(p - ptr * 0.45, p - ptr * 0.45) * 2.8);

    col = base;
    col += u_ter * horizonGlow * 0.24;
    col = mix(col, vec3(0.08, 0.04, 0.11), ridgeMask * 0.42);
    col += u_hi * smoothstep(0.36, 0.86, mist) * 0.20;
    col += vec3(1.0, 0.76, 0.88) * lanternGlow * 0.18;
  } else if (u_mode == 8) {
    // 8. Obsidian Magma: Basalt plates + blackbody magma fissures (crimson -> orange -> incandescent yellow)
    vec3 vor = voronoiCell(p * 3.6 + vec2(0.0, t * 0.02), t * 0.07);
    float rockGrain = fbm(p * 7.5 + vor.z * 2.0);
    float basaltSheen = pow(clamp(rockGrain, 0.0, 1.0), 3.0) * 0.12;
    float heatPulse = 0.72 + 0.28 * sin(t * 1.45 + vor.z * 12.0 + fbm(p * 3.0) * 3.2);
    float outerCrustGlow = exp(-vor.y * 5.5);
    float coreFissure = exp(-vor.y * 22.0);

    vec3 basalt = mix(base, vec3(0.025, 0.02, 0.02), 0.45 + rockGrain * 0.38) + vec3(0.14, 0.11, 0.10) * basaltSheen;
    vec3 magmaHalo = vec3(0.76, 0.14, 0.03) * outerCrustGlow * 0.62;
    vec3 magmaCore = mix(vec3(0.98, 0.42, 0.05), vec3(1.0, 0.93, 0.56), coreFissure) * coreFissure * 1.25;
    col = basalt + (magmaHalo + magmaCore) * heatPulse;
  } else if (u_mode == 9) {
    // 9. Holographic Prism: Cut-gem Voronoi facets + Bragg thin-film spectral dispersion
    vec3 vor = voronoiCell(p * 3.2, t * 0.08);
    float facetEdge = 1.0 - smoothstep(0.0, 0.065, vor.y);
    vec2 viewDelta = p - ptr * 0.42;
    float facetPhase = vor.z * 6.2831 + dot(viewDelta, vec2(3.6, -2.4)) + fbm(p * 2.2 + t * 0.12) * 1.8 - t * 0.36;
    vec3 bragg = 0.52 + 0.48 * cos(facetPhase + vec3(0.0, 2.094, 4.188));
    float gemGlint = pow(clamp(dot(normalize(viewDelta + 0.001), vec2(cos(vor.z * 9.0), sin(vor.z * 9.0))), 0.0, 1.0), 6.0);

    col = mix(base, bragg * 0.46, 0.36);
    col += bragg * gemGlint * 0.22;
    col += mix(bragg, vec3(1.0), 0.45) * facetEdge * 0.34;
  } else {
    // 0. Standard / Glass & Elemental atmospheric mesh drift
    float w = fbm(p * 2.0 + vec2(t * 0.07, -t * 0.05));
    float ptrGlow = exp(-dot(p - ptr, p - ptr) * 2.8);
    col = mix(base, u_hi, w * 0.24);
    col += u_ter * smoothstep(0.45, 0.9, w) * 0.18;
    col += u_hi * ptrGlow * 0.12;
  }

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export function resolveModeInt(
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

export const WebGLMaterialCanvas: React.FC<WebGLMaterialCanvasProps> = React.memo(({
  materialVariant,
  effect,
  ambientStart,
  ambientEnd,
  ambientHighlight,
  ambientTertiary,
  frameIntervalMs,
  animate,
  paused = false,
  flashRef,
  className = '',
  scoped = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const redrawRef = useRef<(() => void) | null>(null);
  const syncStateRef = useRef<(() => void) | null>(null);
  const [supported, setSupported] = useState(true);
  const [restoreSeq, setRestoreSeq] = useState(0);

  const mode = useMemo(
    () => resolveModeInt(materialVariant, effect),
    [materialVariant, effect]
  );
  const startVec = useMemo(() => rgbVec3(ambientStart), [ambientStart]);
  const endVec = useMemo(() => rgbVec3(ambientEnd), [ambientEnd]);
  const hiVec = useMemo(() => rgbVec3(ambientHighlight), [ambientHighlight]);
  const terVec = useMemo(() => rgbVec3(ambientTertiary), [ambientTertiary]);

  const propsRef = useRef({
    mode,
    start: startVec,
    end: endVec,
    hi: hiVec,
    ter: terVec,
    frameIntervalMs,
    animate,
    paused,
  });

  propsRef.current = {
    mode,
    start: startVec,
    end: endVec,
    hi: hiVec,
    ter: terVec,
    frameIntervalMs,
    animate,
    paused,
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
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      setSupported(false);
      return;
    }

    const prog = gl.createProgram();
    if (!prog) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      setSupported(false);
      return;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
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
    let isVisible = typeof document === 'undefined' ? true : !document.hidden;
    let isIntersecting = true;
    let contextLost = gl.isContextLost();

    const updateSize = () => {
      const parent = canvas.parentElement;
      const w = scoped && parent ? parent.clientWidth : window.innerWidth;
      const h = scoped && parent ? parent.clientHeight : window.innerHeight;
      const isNarrowViewport = window.innerWidth < 768;
      const dpr = scoped || isNarrowViewport ? 1 : Math.min(window.devicePixelRatio || 1, 1.25);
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

    let pointerListening = false;
    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointer.tx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      pointer.ty = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    };

    const setPointerListening = (nextListening: boolean) => {
      if (nextListening === pointerListening) return;
      pointerListening = nextListening;
      if (nextListening) {
        window.addEventListener('pointermove', onMove, { passive: true });
      } else {
        window.removeEventListener('pointermove', onMove);
      }
    };

    let animId = 0;
    let lastDraw = 0;

    const shouldRunLoop = () =>
      propsRef.current.animate &&
      !propsRef.current.paused &&
      isVisible &&
      isIntersecting &&
      !contextLost;

    const renderSingleFrame = (nowMs: number) => {
      if (contextLost || gl.isContextLost()) return;
      const cfg = propsRef.current;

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

    const draw = (nowMs: number) => {
      if (!shouldRunLoop()) {
        animId = 0;
        return;
      }
      animId = requestAnimationFrame(draw);
      const cfg = propsRef.current;
      if (lastDraw !== 0 && nowMs - lastDraw < cfg.frameIntervalMs * 0.88) {
        return;
      }
      lastDraw = nowMs;
      renderSingleFrame(nowMs);
    };

    const syncLoopState = () => {
      const running = shouldRunLoop();
      setPointerListening(running);
      if (running) {
        if (!animId) {
          lastDraw = 0;
          animId = requestAnimationFrame(draw);
        }
      } else {
        if (animId) {
          cancelAnimationFrame(animId);
          animId = 0;
        }
        if (!propsRef.current.animate && isVisible && !contextLost) {
          renderSingleFrame(1200);
        }
      }
    };

    syncStateRef.current = syncLoopState;
    redrawRef.current = () => {
      if (isVisible && !contextLost) {
        renderSingleFrame(1200);
      }
    };

    const onVisibilityChange = () => {
      isVisible = !document.hidden;
      syncLoopState();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const io =
      scoped && typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              const entry = entries[0];
              isIntersecting = entry ? entry.isIntersecting : true;
              syncLoopState();
            },
            { threshold: 0.01 }
          )
        : null;
    if (io) io.observe(canvas);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      if (animId) {
        cancelAnimationFrame(animId);
        animId = 0;
      }
    };
    const onContextRestored = () => {
      contextLost = false;
      setRestoreSeq((n) => n + 1);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    syncLoopState();

    return () => {
      redrawRef.current = null;
      syncStateRef.current = null;
      if (animId) cancelAnimationFrame(animId);
      if (ro) ro.disconnect();
      if (io) io.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('resize', updateSize);
      setPointerListening(false);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [scoped, flashRef, restoreSeq]);

  useEffect(() => {
    syncStateRef.current?.();
  }, [animate, paused]);

  useEffect(() => {
    if (!animate) {
      redrawRef.current?.();
    }
  }, [
    animate,
    materialVariant,
    effect,
    ambientStart,
    ambientEnd,
    ambientHighlight,
    ambientTertiary,
  ]);

  if (!supported) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none h-full w-full ${className}`}
    />
  );
});
