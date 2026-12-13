import React, { useMemo } from 'react';

/**
 * Generates a 160x160 rounded-box SDF bevel normal map as a PNG data URI.
 * - Center ~74% is neutral mid-gray (128, 128, 128) -> zero distortion (crystal clear core)
 * - Outer ~13% perimeter encodes smooth convex glass slope normals in R (X) & B (Y)
 *   so <feDisplacementMap> physically bends background pixels like a real glass bezel.
 */
function buildBezelNormalMapDataUrl(bezelRatio = 0.14, cornerRadius = 0.16): string {
  if (typeof document === 'undefined') return '';
  const size = 160;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const half = 0.5;
  const innerHalf = half - cornerRadius;

  for (let py = 0; py < size; py++) {
    const ny = (py + 0.5) / size;
    const dy = ny - half;
    const ay = Math.abs(dy) - innerHalf;

    for (let px = 0; px < size; px++) {
      const nx = (px + 0.5) / size;
      const dx = nx - half;
      const ax = Math.abs(dx) - innerHalf;

      // Signed distance inside rounded rectangle (positive inward from boundary)
      const qx = Math.max(ax, 0);
      const qy = Math.max(ay, 0);
      const outLen = Math.hypot(qx, qy);
      const inwardDist = -(outLen + Math.min(Math.max(ax, ay), 0) - cornerRadius);

      let r = 128;
      let g = 128;
      let b = 128;

      if (inwardDist < bezelRatio) {
        const clamped = Math.max(0, inwardDist);
        const u = clamped / bezelRatio; // 0 at outer rim, 1 at flat glass interior
        // Smooth convex quarter-ellipse lens profile
        const slope = Math.cos(u * Math.PI * 0.5);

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

        // Map outward normal * lens slope into [0..255] around 128
        r = Math.max(0, Math.min(255, Math.round(128 - gradX * slope * 124)));
        b = Math.max(0, Math.min(255, Math.round(128 - gradY * slope * 124)));
        g = Math.max(0, Math.min(255, Math.round(128 + slope * 64)));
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
    bezelScale: 24,
  },
  {
    id: 'etcha-lens-frost',
    bezelScale: 26,
    rippleType: 'fractalNoise',
    baseFrequency: '0.036 0.036',
    numOctaves: 2,
    seed: 7,
    rippleScale: 5,
  },
  {
    id: 'etcha-lens-melt',
    bezelScale: 30,
    rippleType: 'fractalNoise',
    baseFrequency: '0.008 0.014',
    numOctaves: 2,
    seed: 14,
    rippleScale: 9,
  },
  {
    id: 'etcha-lens-rain',
    bezelScale: 25,
    rippleType: 'fractalNoise',
    baseFrequency: '0.032 0.006',
    numOctaves: 2,
    seed: 21,
    rippleScale: 8,
  },
  {
    id: 'etcha-lens-moss',
    bezelScale: 22,
    rippleType: 'turbulence',
    baseFrequency: '0.02 0.02',
    numOctaves: 3,
    seed: 33,
    rippleScale: 6,
  },
  {
    id: 'etcha-lens-mercury',
    bezelScale: 34,
    rippleType: 'fractalNoise',
    baseFrequency: '0.01 0.01',
    numOctaves: 1,
    seed: 42,
    rippleScale: 7,
  },
  {
    id: 'etcha-lens-bio',
    bezelScale: 26,
    rippleType: 'fractalNoise',
    baseFrequency: '0.011 0.016',
    numOctaves: 2,
    seed: 55,
    rippleScale: 6,
  },
  {
    id: 'etcha-lens-sakura',
    bezelScale: 20,
  },
  {
    id: 'etcha-lens-magma',
    bezelScale: 24,
    rippleType: 'fractalNoise',
    baseFrequency: '0.016 0.011',
    numOctaves: 2,
    seed: 77,
    rippleScale: 7,
  },
  {
    id: 'etcha-lens-prism',
    bezelScale: 28,
    chromatic: true,
  },
];

export const OpticalGlassFilters: React.FC = () => {
  const bezelMapUrl = useMemo(() => buildBezelNormalMapDataUrl(0.14, 0.16), []);

  if (!bezelMapUrl) return null;

  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none fixed h-0 w-0 overflow-hidden"
      width="0"
      height="0"
    >
      <defs>
        {OPTICAL_FILTERS.map((spec) => {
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
                  href={bezelMapUrl}
                  x="0%"
                  y="0%"
                  width="100%"
                  height="100%"
                  preserveAspectRatio="none"
                  result="bezelMap"
                />
                {/* Split R, G, B at slightly different refractive indices on the bezel */}
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="bezelMap"
                  scale={spec.bezelScale + 9}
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
                  scale={Math.max(8, spec.bezelScale - 9)}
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

                <feBlend in="chanR" in2="chanG" mode="screen" result="rg" />
                <feBlend in="rg" in2="chanB" mode="screen" />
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
                href={bezelMapUrl}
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
