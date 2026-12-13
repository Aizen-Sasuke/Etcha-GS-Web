import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BUILT_IN_THEMES, resolveTheme } from '../src/theme/themes';
import {
  computeThemeStyleBundle,
  getFrameIntervalMs,
} from '../src/theme/ThemeProvider';
import { resolveModeInt } from '../src/components/WebGLMaterialCanvas';

const INDEX_CSS_PATH = path.resolve(process.cwd(), 'src/index.css');
const rawIndexCss = fs.readFileSync(INDEX_CSS_PATH, 'utf8');
const strippedCss = rawIndexCss.replace(/\/\*[\s\S]*?\*\//g, '');

describe('Theme Studio Live vs Preview Scope Isolation', () => {
  it('removes all leaking :is(html, [data-theme-scope="preview"]) selectors', () => {
    assert.equal(
      strippedCss.includes(':is(html,'),
      false,
      'index.css must not use :is(html, ...) which leaks live theme rules into preview descendants'
    );
    assert.equal(
      /html\[data-/.test(strippedCss),
      false,
      'index.css must not match html[data-*] directly; use [data-theme-scope="live"]'
    );
  });

  it('guards every [data-theme-scope="live"] rule against preview descendants and keeps pseudo-element negation valid', () => {
    const lines = strippedCss.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.includes('[data-theme-scope="live"]')) continue;
      if (line.includes('@custom-variant dark')) {
        assert.match(
          line,
          /:not\(\[data-theme-scope="preview"\],\s*\[data-theme-scope="preview"\] \*\)/,
          `@custom-variant dark on line ${i + 1} must exclude [data-theme-scope="preview"]`
        );
        continue;
      }
      assert.match(
        line,
        /:not\(\[data-theme-scope="preview"\],\s*\[data-theme-scope="preview"\] \*\)/,
        `Line ${i + 1} with [data-theme-scope="live"] must exclude [data-theme-scope="preview"] descendants`
      );
      assert.equal(
        /::(before|after):not\(/.test(line),
        false,
        `Line ${i + 1} places :not(...) after a pseudo-element, which is invalid CSS`
      );
    }
  });

  it('does not include corner pack sticker SVGs inside card ::after overlays', () => {
    assert.equal(
      strippedCss.includes('/assets/packs/'),
      false,
      'Card ::after material overlays should not stamp repetitive /assets/packs/* corner icons'
    );
  });

  it('has balanced braces across src/index.css', () => {
    let depth = 0;
    for (const ch of strippedCss) {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      assert.ok(depth >= 0, 'Unexpected closing CSS brace');
    }
    assert.equal(depth, 0, 'Unclosed CSS brace in src/index.css');
  });
});

describe("Aizen's Touch Theme Inventory & Style Bundle Isolation", () => {
  it('preserves exact theme counts (56 built-in themes, 9 Aizen packs)', () => {
    assert.equal(BUILT_IN_THEMES.length, 56);
    const aizenPacks = BUILT_IN_THEMES.filter((t) => t.category === 'aizens_touch');
    assert.equal(aizenPacks.length, 9);
  });

  it('computes independent live vs preview style bundles for standard <-> Aizen transitions', () => {
    const frost = resolveTheme('frost_x_glass', '#C32021', '#EBE4D3');
    const warmPaper = resolveTheme('warm_paper', '#C32021', '#EBE4D3');

    const liveAizen = computeThemeStyleBundle(frost, 'space_grotesk', 'auto', '120');
    const previewStandard = computeThemeStyleBundle(warmPaper, 'space_grotesk', 'auto', '100');

    assert.equal(liveAizen.isLockedPack, true);
    assert.equal(liveAizen.effectiveGlassMode, 'optical');
    assert.notEqual(liveAizen.cssVars['--bg'], previewStandard.cssVars['--bg']);
    assert.notEqual(liveAizen.cssVars['--glass-card-bg'], previewStandard.cssVars['--glass-card-bg']);
    assert.notEqual(liveAizen.cssVars['--display-font'], previewStandard.cssVars['--display-font']);

    assert.equal(previewStandard.isLockedPack, false);
    assert.equal(previewStandard.effectiveGlassMode, 'blur');
    assert.equal(previewStandard.cssVars['--bg'], warmPaper.background);
  });

  it('honors glassRenderMode overrides (optical vs blur) and 60/100/120Hz cadence', () => {
    const melt = resolveTheme('summer_melt', '#C32021', '#EBE4D3');
    const blurBundle = computeThemeStyleBundle(melt, 'plus_jakarta_sans', 'blur', '60');
    const opticalBundle = computeThemeStyleBundle(melt, 'plus_jakarta_sans', 'optical', '120');

    assert.equal(blurBundle.effectiveGlassMode, 'blur');
    assert.equal(opticalBundle.effectiveGlassMode, 'optical');
    assert.notEqual(blurBundle.cssVars['--glass-card-bg'], opticalBundle.cssVars['--glass-card-bg']);

    assert.equal(getFrameIntervalMs('60'), 1000 / 60);
    assert.equal(getFrameIntervalMs('100'), 10);
    assert.equal(getFrameIntervalMs('120'), 1000 / 120);
  });

  it('maps all 9 Aizen material variants to distinct WebGL shader modes', () => {
    const aizenPacks = BUILT_IN_THEMES.filter((t) => t.category === 'aizens_touch');
    const modes = aizenPacks.map((t) => resolveModeInt(t.materialVariant, t.effect));
    assert.equal(new Set(modes).size, 9);
    for (const mode of modes) {
      assert.ok(mode >= 1 && mode <= 9, `Expected shader mode 1..9, got ${mode}`);
    }
    assert.equal(resolveModeInt(undefined, 'none'), 0);
  });
});
