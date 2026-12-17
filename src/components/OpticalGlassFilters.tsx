import React, { useMemo } from 'react';
import { useTheme } from '../theme/ThemeProvider';

export type NormalMapProfile =
  | 'squircle'
  | 'crystal_faceted'
  | 'viscous_melt'
  | 'rain_condensation'
  | 'abyss_lens';

/**
 * Generates physics-based Snell's-law refraction normal maps (200x200) encoded as
 * R (dx) and B (dy) displacement channels around neutral mid-gray (128).
 *
 * - Card interior stays strictly neutral (128,128,128) so typography remains crisp
 *   without full-surface feTurbulence blur.
 * - Bezel uses squircle/crystal/melt/condensation/flange geometry + Snell's law
 *   from exact height-gradient surface normals.
 */
function buildSnellNormalMapDataUrl(
  profile: NormalMapProfile,
  bezelRatio: number,
  cornerRadius: number,
  ior: number
): string {
  if (typeof document === 'undefined') return '';
  const size = 200;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const half = 0.5;
  const innerHalf = half - cornerRadius;
  const eta = 1.0 / ior;

  const facetSeeds =
    profile === 'crystal_faceted'
      ? Array.from({ length: 20 }, (_, i) => {
          const angle = (i / 20) * Math.PI * 2;
          return {
            x: 0.5 + Math.cos(angle) * 0.45,
            y: 0.5 + Math.sin(angle) * 0.45,
            tiltX: Math.cos(angle * 3.0) * 0.44,
            tiltY: Math.sin(angle * 3.0) * 0.44,
          };
        })
      : [];

  // Deterministic condensation water-beads resting along perimeter glass edge
  const edgeDrops =
    profile === 'rain_condensation'
      ? Array.from({ length: 24 }, (_, i) => {
          const perimeter = i / 24;
          let x = 0.5;
          let y = 0.08;
          if (perimeter < 0.25) {
            x = 0.08 + (perimeter / 0.25) * 0.84;
            y = 0.055 + ((i * 7) % 3) * 0.015;
          } else if (perimeter < 0.5) {
            x = 0.945 - ((i * 5) % 3) * 0.014;
            y = 0.08 + ((perimeter - 0.25) / 0.25) * 0.84;
          } else if (perimeter < 0.75) {
            x = 0.92 - ((perimeter - 0.5) / 0.25) * 0.84;
            y = 0.94 - ((i * 3) % 3) * 0.015;
          } else {
            x = 0.055 + ((i * 11) % 3) * 0.014;
            y = 0.92 - ((perimeter - 0.75) / 0.25) * 0.84;
          }
          const r = 0.022 + (i % 4) * 0.007;
          return { x, y, r };
        })
      : [];

  for (let py = 0; py < size; py++) {
    const ny = (py + 0.5) / size;
    const dy = ny - half;
    const ay = Math.abs(dy) - innerHalf;

    for (let px = 0; px < size; px++) {
      const nx = (px + 0.5) / size;
      const dx = nx - half;
      const ax = Math.abs(dx) - innerHalf;

      const qx = Math.max(ax, 0);
      const qy = Math.max(ay, 0);
      const outLen = Math.hypot(qx, qy);
      const inwardDist = -(outLen + Math.min(Math.max(ax, ay), 0) - cornerRadius);

      const localBezel =
        profile === 'viscous_melt' && dy > 0.05
          ? bezelRatio * (1 + dy * 0.72)
          : bezelRatio;

      let r = 128;
      let g = 128;
      let b = 128;

      if (inwardDist < localBezel) {
        const u = Math.max(0, Math.min(1, inwardDist / localBezel));

        let gradX = 0;
        let gradY = 0;
        if (ax > 0 && ay > 0 && outLen > 1e-5) {
          gradX = (Math.sign(dx) * qx) / outLen;
          gradY = (Math.sign(dy) * qy) / outLen;
        } else if (ax >= ay) {
          gradX = Math.sign(dx);
          gradY = 0;
        } else {
          gradX = 0;
          gradY = Math.sign(dy);
        }

        const oneMinusU = Math.max(0.001, 1 - u);
        const hVal = Math.pow(Math.max(0.0001, 1 - Math.pow(oneMinusU, 4)), 0.25);
        const slopeMag = Math.pow(oneMinusU, 3) / Math.max(0.16, Math.pow(hVal, 3));
        const clampedSlope = Math.min(2.8, slopeMag * (profile === 'abyss_lens' ? 1.02 : 0.88));

        let nx3 = -gradX * clampedSlope;
        let ny3 = -gradY * clampedSlope;

        if (profile === 'crystal_faceted') {
          let bestIdx = 0;
          let bestDist = Infinity;
          for (let f = 0; f < facetSeeds.length; f++) {
            const fx = nx - facetSeeds[f].x;
            const fy = ny - facetSeeds[f].y;
            const d2 = fx * fx + fy * fy;
            if (d2 < bestDist) {
              bestDist = d2;
              bestIdx = f;
            }
          }
          const facet = facetSeeds[bestIdx];
          const cleavage = Math.sin((nx * 34 - ny * 26) * Math.PI) * 0.16;
          nx3 += (facet.tiltX + cleavage) * (1 - u);
          ny3 += (facet.tiltY - cleavage) * (1 - u);
        } else if (profile === 'viscous_melt') {
          const lobe = Math.sin(nx * 22 + ny * 5) * 0.28 * (1 - u);
          const sag = dy > 0 ? Math.cos(nx * 14) * 0.22 * (1 - u) : 0;
          ny3 -= lobe + sag;
          nx3 += Math.sin(nx * 18) * 0.12 * (1 - u);
        } else if (profile === 'abyss_lens') {
          const flangeStep = Math.sin(u * Math.PI * 2) * 0.24 * (1 - u);
          nx3 += -gradX * flangeStep;
          ny3 += -gradY * flangeStep;
        } else if (profile === 'rain_condensation') {
          for (let d = 0; d < edgeDrops.length; d++) {
            const drop = edgeDrops[d];
            const ddx = (nx - drop.x) / drop.r;
            const ddy = (ny - drop.y) / (drop.r * 1.35);
            const distSq = ddx * ddx + ddy * ddy;
            if (distSq < 1.0) {
              const dome = Math.sqrt(Math.max(0.05, 1.0 - distSq));
              nx3 -= (ddx / dome) * 0.65;
              ny3 -= (ddy / dome) * 0.65;
            }
          }
        }

        const nz3 = 1.0;
        const nLen = Math.hypot(nx3, ny3, nz3);
        const ux = nx3 / nLen;
        const uy = ny3 / nLen;
        const uz = nz3 / nLen;

        const cosI = uz;
        const k = 1 - eta * eta * (1 - cosI * cosI);
        if (k >= 0) {
          const factor = eta * cosI - Math.sqrt(k);
          const tx = factor * ux;
          const ty = factor * uy;
          r = Math.max(0, Math.min(255, Math.round(128 + tx * 220)));
          b = Math.max(0, Math.min(255, Math.round(128 + ty * 220)));
          g = Math.max(0, Math.min(255, Math.round(128 + (1 - u) * 72)));
        }
      }

      const idx = (py * size + px) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

interface LensSpec {
  id: string;
  profile: NormalMapProfile;
  bezelScale: number;
  chromaticSpread?: number;
}

const OPTICAL_FILTERS: LensSpec[] = [
  {
    id: 'etcha-optical-generic',
    profile: 'squircle',
    bezelScale: 24,
  },
  {
    id: 'etcha-lens-frost',
    profile: 'crystal_faceted',
    bezelScale: 30,
    chromaticSpread: 3,
  },
  {
    id: 'etcha-lens-melt',
    profile: 'viscous_melt',
    bezelScale: 34,
  },
  {
    id: 'etcha-lens-rain',
    profile: 'rain_condensation',
    bezelScale: 28,
  },
  {
    id: 'etcha-lens-moss',
    profile: 'crystal_faceted',
    bezelScale: 22,
  },
  {
    id: 'etcha-lens-mercury',
    profile: 'viscous_melt',
    bezelScale: 36,
  },
  {
    id: 'etcha-lens-bio',
    profile: 'abyss_lens',
    bezelScale: 32,
  },
  {
    id: 'etcha-lens-sakura',
    profile: 'squircle',
    bezelScale: 22,
  },
  {
    id: 'etcha-lens-magma',
    profile: 'crystal_faceted',
    bezelScale: 28,
  },
  {
    id: 'etcha-lens-prism',
    profile: 'crystal_faceted',
    bezelScale: 30,
    chromaticSpread: 9,
  },
];

const NORMAL_MAP_CACHE: Partial<Record<NormalMapProfile, string>> = {};

function getCachedNormalMap(profile: NormalMapProfile): string {
  const existing = NORMAL_MAP_CACHE[profile];
  if (existing !== undefined) return existing;
  let url = '';
  if (profile === 'squircle') url = buildSnellNormalMapDataUrl('squircle', 0.145, 0.16, 1.52);
  else if (profile === 'crystal_faceted') url = buildSnellNormalMapDataUrl('crystal_faceted', 0.165, 0.11, 1.58);
  else if (profile === 'viscous_melt') url = buildSnellNormalMapDataUrl('viscous_melt', 0.16, 0.21, 1.49);
  else if (profile === 'rain_condensation') url = buildSnellNormalMapDataUrl('rain_condensation', 0.155, 0.14, 1.36);
  else url = buildSnellNormalMapDataUrl('abyss_lens', 0.18, 0.12, 1.62);
  NORMAL_MAP_CACHE[profile] = url;
  return url;
}

export const OpticalGlassFilters: React.FC<{ forceActive?: boolean }> = React.memo(({
  forceActive = false,
}) => {
  const { glassMode } = useTheme();
  const active = glassMode === 'optical' || forceActive;

  const maps = useMemo<Record<NormalMapProfile, string> | null>(() => {
    if (!active) return null;
    return {
      squircle: getCachedNormalMap('squircle'),
      crystal_faceted: getCachedNormalMap('crystal_faceted'),
      viscous_melt: getCachedNormalMap('viscous_melt'),
      rain_condensation: getCachedNormalMap('rain_condensation'),
      abyss_lens: getCachedNormalMap('abyss_lens'),
    };
  }, [active]);

  if (!maps || !maps.squircle) return null;

  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none fixed h-0 w-0 overflow-hidden"
      width="0"
      height="0"
    >
      <defs>
        {OPTICAL_FILTERS.map((spec) => {
          const mapUrl = maps[spec.profile];
          const spread = spec.chromaticSpread ?? 0;

          if (spread > 0) {
            return (
              <filter
                key={spec.id}
                id={spec.id}
                x="0%"
                y="0%"
                width="100%"
                height="100%"
                colorInterpolationFilters="sRGB"
              >
                <feImage
                  href={mapUrl}
                  x="0%"
                  y="0%"
                  width="100%"
                  height="100%"
                  preserveAspectRatio="none"
                  result="bezelMap"
                />
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="bezelMap"
                  scale={spec.bezelScale + spread}
                  xChannelSelector="R"
                  yChannelSelector="B"
                  result="dispR"
                />
                <feColorMatrix
                  in="dispR"
                  type="matrix"
                  values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
                  result="chanR"
                />

                <feDisplacementMap
                  in="SourceGraphic"
                  in2="bezelMap"
                  scale={spec.bezelScale}
                  xChannelSelector="R"
                  yChannelSelector="B"
                  result="dispG"
                />
                <feColorMatrix
                  in="dispG"
                  type="matrix"
                  values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
                  result="chanG"
                />

                <feDisplacementMap
                  in="SourceGraphic"
                  in2="bezelMap"
                  scale={Math.max(8, spec.bezelScale - spread)}
                  xChannelSelector="R"
                  yChannelSelector="B"
                  result="dispB"
                />
                <feColorMatrix
                  in="dispB"
                  type="matrix"
                  values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
                  result="chanB"
                />

                <feComposite
                  in="chanR"
                  in2="chanG"
                  operator="arithmetic"
                  k1="0"
                  k2="1"
                  k3="1"
                  k4="0"
                  result="rg"
                />
                <feComposite
                  in="rg"
                  in2="chanB"
                  operator="arithmetic"
                  k1="0"
                  k2="1"
                  k3="1"
                  k4="0"
                />
              </filter>
            );
          }

          return (
            <filter
              key={spec.id}
              id={spec.id}
              x="0%"
              y="0%"
              width="100%"
              height="100%"
              colorInterpolationFilters="sRGB"
            >
              <feImage
                href={mapUrl}
                x="0%"
                y="0%"
                width="100%"
                height="100%"
                preserveAspectRatio="none"
                result="bezelMap"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="bezelMap"
                scale={spec.bezelScale}
                xChannelSelector="R"
                yChannelSelector="B"
              />
            </filter>
          );
        })}
      </defs>
    </svg>
  );
});
