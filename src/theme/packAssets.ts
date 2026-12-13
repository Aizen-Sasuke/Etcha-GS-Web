export interface PackAssetConfig {
  iconSvg: string;
  secondarySvg: string;
  textureSvg: string;
}

export const AIZEN_PACK_ASSETS: Record<string, PackAssetConfig> = {
  frost_x_glass: {
    iconSvg: '/assets/packs/snowflake.svg',
    secondarySvg: '/assets/packs/ice_cube.svg',
    textureSvg: '/assets/textures/crystal_facets.svg',
  },
  summer_melt: {
    iconSvg: '/assets/packs/honey_melt.svg',
    secondarySvg: '/assets/packs/summer_sun.svg',
    textureSvg: '/assets/textures/melt_pattern.svg',
  },
  thunderstorm_rain: {
    iconSvg: '/assets/packs/droplet.svg',
    secondarySvg: '/assets/packs/lightning.svg',
    textureSvg: '/assets/textures/rain_texture.svg',
  },
  apocalyptic_overgrown: {
    iconSvg: '/assets/packs/moss_leaf.svg',
    secondarySvg: '/assets/packs/overgrown_plant.svg',
    textureSvg: '/assets/textures/leaf_moss.svg',
  },
  liquid_mercury: {
    iconSvg: '/assets/packs/mercury_bubbles.svg',
    secondarySvg: '/assets/packs/bubbles.svg',
    textureSvg: '/assets/textures/mercury_current.svg',
  },
  bioluminescent_abyss: {
    iconSvg: '/assets/packs/abyss_wave.svg',
    secondarySvg: '/assets/packs/droplet.svg',
    textureSvg: '/assets/textures/sonar_grid.svg',
  },
  sakura_twilight: {
    iconSvg: '/assets/packs/sakura.svg',
    secondarySvg: '/assets/packs/holo_sparkle.svg',
    textureSvg: '/assets/textures/sakura_glam.svg',
  },
  obsidian_magma: {
    iconSvg: '/assets/packs/ember.svg',
    secondarySvg: '/assets/packs/lightning.svg',
    textureSvg: '/assets/textures/obsidian_carving.svg',
  },
  holographic_prism: {
    iconSvg: '/assets/packs/prism_gem.svg',
    secondarySvg: '/assets/packs/holo_sparkle.svg',
    textureSvg: '/assets/textures/prism_diamonds.svg',
  },
};
