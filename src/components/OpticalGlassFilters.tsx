import React, { useMemo } from 'react';

type NormalMapProfile = 'squircle' | 'crystal_faceted' | 'viscous_melt';

/**
 * Generates physics-based Snell's-law refraction normal maps (200x200) encoded as
 * R (dx) and B (dy) displacement channels around neutral mid-gray (128).
 *
 * - Center interior stays strictly neutral (128,128,128) so card typography stays crisp.
 * - Bezel uses squircle lens geometry + Snell's law: n1*sin(theta_i) = n2*sin(theta_t)
 *   computed from exact surface height gradient normals rather than an arbitrary curve.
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
  const eta = 1.0 / ior; // air -> material

  // Deterministic Voronoi-style facet seeds along border for crystal_faceted profile
  const facetSeeds =
    profile === 'crystal_faceted'
      ? Array.from({ length: 18 }, (_, i) => {
          const angle = (i / 18) * Math.PI * 2;
          return {
            x: 0.5 + Math.cos(angle) * 0.45,
            y: 0.5 + Math.sin(angle) * 0.45,
            tiltX: Math.cos(angle * 2.5) * 0.36,
            tiltY: Math.sin(angle * 2.5) * 0.36,
          };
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

      // Signed distance inward from rounded-box boundary
      const qx = Math.max(ax, 0);
      const qy = Math.max(ay, 0);
      const outLen = Math.hypot(qx, qy);
      const inwardDist = -(outLen + Math.min(Math.max(ax, ay), 0) - cornerRadius);

      // Viscous melt widens bottom meniscus bezel slightly
      const localBezel =
        profile === 'viscous_melt' && dy > 0.1
          ? bezelRatio * (1 + dy * 0.55)
          : bezelRatio;

      let r = 128;
      let g = 128;
      let b = 128;

      if (inwardDist < localBezel) {
        const u = Math.max(0, Math.min(1, inwardDist / localBezel));

        // Base outward 2D normal at bezel point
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

        // Squircle dome height derivative dh/du: steep at outer edge, flat at interior u=1
        // h(u) = (1 - (1 - u)^4)^(1/4) -> smooth apple-style continuous curvature meniscus
        const oneMinusU = Math.max(0.001, 1 - u);
        const hVal = Math.pow(Math.max(0.0001, 1 - Math.pow(oneMinusU, 4)), 0.25);
        const slopeMag = Math.pow(oneMinusU, 3) / Math.max(0.18, Math.pow(hVal, 3));
        const clampedSlope = Math.min(2.6, slopeMag * 0.85);

        let nx3 = -gradX * clampedSlope;
        let ny3 = -gradY * clampedSlope;

        if (profile === 'crystal_faceted') {
          // Snap bevel slope toward nearest crystalline facet normal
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
          nx3 += facet.tiltX * (1 - u);
          ny3 += facet.tiltY * (1 - u);
        } else if (profile === 'viscous_melt') {
          // Sagging honey meniscus ripples along bottom rim
          const ripple = Math.sin(nx * 24 + ny * 6) * 0.22 * (1 - u);
          ny3 -= ripple;
        }

        const nz3 = 1.0;
        const nLen = Math.hypot(nx3, ny3, nz3);
        const ux = nx3 / nLen;
        const uy = ny3 / nLen;
        const uz = nz3 / nLen;

        // Incident vector I = (0, 0, -1), cosThetaI = uz
        const cosI = uz;
        const k = 1 - eta * eta * (1 - cosI * cosI);
        if (k >= 0) {
          const factor = eta * cosI - Math.sqrt(k);
          const tx = factor * ux;
          const ty = factor * uy;
          // Normalize displacement into [0..255] around 128
          r = Math.max(0, Math.min(255, Math.round(128 + tx * 215)));
          b = Math.max(0, Math.min(255, Math.round(128 + ty * 215)));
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

interface RippleSpec {
  id: string;
  profile: NormalMapProfile;
  bezelScale: number;
  rippleType?: 'fractalNoise' | 'turbulence';
  baseFrequency?: string;
  numOctaves?: number;
  seed?: number;
  rippleScale?: number;
  chromatic?: boolean;
}

const OPTICAL_FILTERS: RippleSpec[] = [
  {
    id: 'etcha-optical-generic',
    profile: 'squircle',
    bezelScale: 24,
  },
  {
    id: 'etcha-lens-frost',
    profile: 'crystal_faceted',
    bezelScale: 28,
    rippleType: 'fractalNoise',
    baseFrequency: '0.042 0.042',
    numOctaves: 2,
    seed: 7,
    rippleScale: 4,
  },
  {
    id: 'etcha-lens-melt',
    profile: 'viscous_melt',
    bezelScale: 32,
    rippleType: 'fractalNoise',
    baseFrequency: '0.008 0.015',
    numOctaves: 2,
    seed: 14,
    rippleScale: 7,
  },
  {
    id: 'etcha-lens-rain',
    profile: 'squircle',
    bezelScale: 26,
    rippleType: 'fractalNoise',
    baseFrequency: '0.036 0.005',
    numOctaves: 2,
    seed: 21,
    rippleScale: 8,
  },
  {
    id: 'etcha-lens-moss',
    profile: 'squircle',
    bezelScale: 22,
    rippleType: 'turbulence',
    baseFrequency: '0.022 0.022',
    numOctaves: 3,
    seed: 33,
    rippleScale: 5,
  },
  {
    id: 'etcha-lens-mercury',
    profile: 'viscous_melt',
    bezelScale: 36,
    rippleType: 'fractalNoise',
    baseFrequency: '0.01 0.01',
    numOctaves: 1,
    seed: 42,
    rippleScale: 6,
  },
  {
    id: 'etcha-lens-bio',
    profile: 'squircle',
    bezelScale: 28,
    rippleType: 'fractalNoise',
    baseFrequency: '0.012 0.018',
    numOctaves: 2,
    seed: 55,
    rippleScale: 5,
  },
  {
    id: 'etcha-lens-sakura',
    profile: 'squircle',
    bezelScale: 22,
  },
  {
    id: 'etcha-lens-magma',
    profile: 'crystal_faceted',
    bezelScale: 26,
    rippleType: 'fractalNoise',
    baseFrequency: '0.018 0.012',
    numOctaves: 2,
    seed: 77,
    rippleScale: 6,
  },
  {
    id: 'etcha-lens-prism',
    profile: 'crystal_faceted',
    bezelScale: 30,
    chromatic: true,
  },
];

export const OpticalGlassFilters: React.FC = () => {
  const maps = useMemo(() => {
    return {
      squircle: buildSnellNormalMapDataUrl('squircle', 0.145, 0.16, 1.52),
      crystal_faceted: buildSnellNormalMapDataUrl('crystal_faceted', 0.165, 0.12, 1.56),
      viscous_melt: buildSnellNormalMapDataUrl('viscous_melt', 0.16, 0.2, 1.48),
    };
  }, []);

  if (!maps.squircle) return null;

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
          if (spec.chromatic) {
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
                {/* Clean per-channel Snell dispersion without screen-blend contrast haze */}
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="bezelMap"
                  scale={spec.bezelScale + 8}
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
                  scale={Math.max(10, spec.bezelScale - 8)}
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

                {/* Pure RGB sum (k2=1, k3=1) keeps deep shadows dark & crisp while splitting bezel wavelengths */}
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
                result="bezelRefracted"
              />
              {spec.rippleScale && spec.baseFrequency ? (
                <>
                  <feTurbulence
                    type={spec.rippleType ?? 'fractalNoise'}
                    baseFrequency={spec.baseFrequency}
                    numOctaves={spec.numOctaves ?? 2}
                    seed={spec.seed ?? 1}
                    result="microTex"
                  />
                  <feDisplacementMap
                    in="bezelRefracted"
                    in2="microTex"
                    scale={spec.rippleScale}
                    xChannelSelector="R"
                    yChannelSelector="G"
                  />
                </>
              ) : null}
            </filter>
          );
        })}
      </defs>
    </svg>
  );
};
