// Pre-rendered object, crop and feedback sprites. A sprite is drawn once into
// an offscreen canvas and reused every frame; keys include species, variant,
// damage, season and growth stage. No gameplay state is read or written here.

import { seededRandom, clamp } from '../util.js';
import { alphaOf } from '../theme.js';
import { ramp, seasonPalette, OUTLINE_TOKEN } from './palette.js';
import { createSpriteCache, softShadow, cornerArc } from './surface.js';
import { createCropSampleArt, CROP_GROUND_MARGIN } from './crop-samples.js';

export function createArtSprites(data, theme, C) {
  const R = (material, index) => ramp(C, material, index);
  const ink = C(OUTLINE_TOKEN);
  const cache = createSpriteCache(640);
  // Approved crop art, shared with the sample previews.
  const cropArt = createCropSampleArt(C);

  const leafRamp = (seasonName, seasonal) => {
    if (seasonName === 'Autumn') {
      return [R('wood', 1), R('roof', 2), R('roof', 3), C('--color-orange'), C('--color-hay')];
    }
    if (seasonName === 'Winter') {
      return [R('stone', 1), R('stone', 2), R('stone', 3), R('stone', 4), C('--color-white')];
    }
    if (seasonName === 'Summer') {
      return [R('foliage', 0), R('foliage', 1), R('foliage', 2), R('foliage', 3), R('foliage', 4)];
    }
    return [R('foliage', 0), R('foliage', 1), R('foliage', 2), seasonal.leaf, R('foliage', 4)];
  };

  function drawTreeBase(px, species, seasonName) {
    const barkDark = R('wood', 0);
    const bark = R('wood', 2);
    const barkLit = R('wood', 3);
    const barkHi = R('wood', 4);
    softShadow(px, 2, 44, 28, alphaOf(ink, 0.18));
    // Roots splay onto the tile; the trunk is 1.5 tiles tall.
    px(10, 42, 12, 2, barkDark);
    px(8, 44, 5, 2, barkDark);
    px(20, 44, 5, 2, barkDark);
    px(9, 43, 4, 1, bark);
    px(20, 43, 4, 1, bark);
    px(13, 19, 6, 25, barkDark);
    px(14, 20, 4, 23, bark);
    px(14, 20, 1, 23, barkLit);
    px(17, 20, 1, 23, R('wood', 1));
    px(12, 28, 2, 8, barkDark);
    px(18, 25, 2, 9, barkDark);
    px(12, 28, 1, 7, bark);
    px(19, 25, 1, 8, bark);
    for (let i = 0; i < 8; i++) {
      const r = seededRandom(`tree-bark|${species}|${i}`);
      px(15 + Math.floor(r * 3), 22 + i * 3, 1, 2, i % 2 ? barkDark : barkHi);
    }
    // Fork scars, narrow bark furrows and a lit knot give the trunk scale.
    px(15,31,3,4,barkDark); px(15,31,2,1,barkHi); px(16,32,1,2,bark);
    px(14,38,1,4,R('wood',1)); px(16,23,1,5,R('wood',1));
    px(11,40,3,3,barkDark); px(12,40,1,2,barkLit);
    px(19,39,2,4,barkDark); px(19,39,1,3,bark);
    if (species === 2) {
      // Pale birch bark with broken charcoal lenticels, not a recoloured oak.
      px(14,21,4,20,R('stone',4)); px(17,21,1,20,R('stone',2));
      for(const [x,y,w]of [[14,24,2],[16,28,2],[14,33,3],[16,38,2]])px(x,y,w,1,R('wood',0));
    }
    if(seasonName!=='Winter') { px(12,42,2,1,R('foliage',1)); px(13,41,1,2,R('foliage',3)); }
    if (seasonName === 'Winter') {
      px(13, 19, 6, 1, C('--color-white'));
      px(9, 43, 5, 1, C('--color-white'));
      px(20, 43, 4, 1, C('--color-white'));
    }
  }

  function drawTreeCanopy(px, species, seasonName, seasonal, variant) {
    const leaf = leafRamp(seasonName, seasonal);
    if (seasonName === 'Winter' && species !== 1) {
      // Oak and birch retain different branching silhouettes under snow.
      const branches = species === 0
        ? [[15,3,2,27],[8,9,9,2],[6,7,2,5],[17,7,8,2],[24,4,2,5],
          [3,19,13,2],[3,15,2,5],[17,17,12,2],[27,13,2,5],[10,23,6,2]]
        : [[15,1,2,29],[10,6,6,2],[9,3,2,5],[17,11,9,2],[24,7,2,5],
          [6,17,10,2],[5,13,2,6],[17,23,10,2],[26,19,2,5]];
      for (const [x,y,w,h] of branches) {
        px(x,y,w,h,R('wood',0));
        if(w>2){px(x,y-1,w-1,1,R('stone',3));px(x,y-2,Math.max(1,w-3),1,C('--color-white'));}
        else px(x,y,1,h,R('wood',3));
      }
      return;
    }
    // Hand-placed overlapping leaf masses. Rasterise their union first, so
    // texture never floats outside the silhouette (no confetti rectangles).
    const lobes = species === 0
      ? [[11,9,8,8],[21,10,8,8],[8,18,7,8],[17,18,10,10],[24,21,6,7],[12,26,7,6]]
      : [[15,8,7,7],[9,15,7,8],[22,15,7,8],[6,23,5,6],[15,24,9,8],[25,24,5,6]];
    const conifer = y => {
      if(y<1||y>31)return -1;
      const tier=y<10?0:y<18?1:y<25?2:3;
      const start=[1,7,14,21][tier], width=[5,9,12,14][tier];
      return Math.min(width,Math.floor((y-start)*0.9)+2);
    };
    const inside=(x,y)=> {
      if(x<1||x>30||y<1||y>32)return false;
      if(species===1)return Math.abs(x-15.5)<=conifer(y);
      return lobes.some(([cx,cy,rx,ry])=>((x-cx)/rx)**2+((y-cy)/ry)**2<=1);
    };
    for(let y=1;y<33;y++)for(let x=1;x<31;x++){
      if(!inside(x,y))continue;
      const edge=!inside(x-1,y)||!inside(x+1,y)||!inside(x,y-1)||!inside(x,y+1);
      let shade=2;
      if(species===1){
        const tier=y<10?0:y<18?1:y<25?2:3;
        const local=y-[1,7,14,21][tier];
        shade=x<15&&local<5?3:local>6||x>23?1:2;
        if(x<14&&local<3)shade=4;
        if(seasonName==='Winter'&&local<3)shade=4;
      }else{
        // Pick the foremost mass containing this pixel; crescent shade on its
        // underside separates clusters without striping the whole crown.
        const l=lobes.filter(([cx,cy,rx,ry])=>((x-cx)/rx)**2+((y-cy)/ry)**2<=1).at(-1);
        const dx=(x-l[0])/l[2],dy=(y-l[1])/l[3];
        shade=dx+dy<-.65?4:dx+dy<-.1?3:dy>.55||dx>.65?1:2;
      }
      // Paired leaf notches, deliberately sparse and palette-limited.
      const texture=seededRandom(`crown|${species}|${variant}|${x>>1}|${y>>1}`);
      if(!edge&&texture>.88)shade=Math.max(1,shade-1);
      px(x,y,1,1,edge?leaf[0]:leaf[shade]);
    }
    if(seasonName==='Spring'&&species===2){
      for(const [x,y]of [[11,9],[21,14],[7,22],[18,25]]){
        px(x-1,y,3,1,seasonal.bloom);px(x,y-1,1,3,seasonal.bloom);px(x,y,1,1,C('--color-cream'));
      }
    }
  }

  function drawRock(px, variant, damaged) {
    softShadow(px, 1, 13, 14, alphaOf(ink, 0.18));
    if (variant === 0) {
      px(2, 6, 12, 8, R('stone', 0)); px(4, 4, 8, 3, R('stone', 0));
      px(3, 6, 10, 6, R('stone', 2)); px(5, 4, 6, 2, R('stone', 3));
      px(4, 5, 4, 1, R('stone', 4)); px(11, 9, 2, 3, R('stone', 1));
    } else if (variant === 1) {
      px(2, 8, 12, 6, R('stone', 0)); px(5, 4, 7, 5, R('stone', 0));
      px(3, 8, 10, 5, R('stone', 2)); px(6, 5, 5, 3, R('stone', 3));
      px(6, 5, 3, 1, R('stone', 4)); px(11, 6, 2, 6, R('stone', 1));
    } else {
      px(1, 9, 7, 5, R('stone', 0)); px(7, 6, 8, 8, R('stone', 0));
      px(2, 9, 5, 4, R('stone', 2)); px(8, 7, 6, 6, R('stone', 2));
      px(2, 9, 3, 1, R('stone', 4)); px(9, 7, 3, 1, R('stone', 4));
      px(12, 10, 2, 3, R('stone', 1));
    }
    if (damaged) {
      px(8, 7, 1, 4, ink); px(9, 10, 3, 1, ink);
      px(6, 5, 2, 1, C('--color-white'));
    }
  }

  function drawBush(px, variant, kind, seasonName, seasonal) {
    const leaf = leafRamp(seasonName, seasonal);
    softShadow(px, 1, 13, 14, alphaOf(ink, 0.15));
    if (variant === 0) {
      px(2, 7, 12, 7, leaf[0]); px(4, 5, 8, 3, leaf[0]);
      px(3, 7, 10, 6, leaf[2]); px(5, 5, 6, 3, leaf[3]);
      px(4, 6, 4, 1, leaf[4]); px(11, 10, 2, 2, leaf[1]);
    } else if (variant === 1) {
      px(3, 4, 10, 10, leaf[0]); px(1, 8, 14, 6, leaf[0]);
      px(4, 5, 8, 8, leaf[2]); px(2, 9, 12, 4, leaf[2]);
      px(4, 5, 4, 2, leaf[4]); px(11, 10, 3, 2, leaf[1]);
    } else {
      px(1, 8, 6, 6, leaf[0]); px(6, 5, 6, 9, leaf[0]); px(10, 8, 5, 6, leaf[0]);
      px(2, 9, 4, 4, leaf[2]); px(7, 6, 4, 7, leaf[2]); px(11, 9, 3, 4, leaf[2]);
      px(7, 6, 3, 1, leaf[4]); px(2, 9, 2, 1, leaf[4]);
    }
    if (kind === 'berryBush' || seasonName === 'Autumn') {
      const berry = kind === 'berryBush' ? R('roof', 2) : seasonal.bloom;
      for (let i = 0; i < 5; i++) {
        const bx = 3 + Math.floor(seededRandom(`bush-berry|${variant}|x|${i}`) * 10);
        const by = 6 + Math.floor(seededRandom(`bush-berry|${variant}|y|${i}`) * 7);
        px(bx, by, 2, 2, leaf[0]);
        px(bx, by, 1, 1, berry);
      }
    } else if (seasonName === 'Spring') {
      px(4, 6, 2, 2, seasonal.bloom); px(10, 9, 2, 2, seasonal.bloom);
    }
  }

  function drawWeed(px, variant, seasonName, seasonal) {
    const dark = seasonName === 'Winter' ? R('stone', 1) : R('grass', 1);
    const lit = seasonName === 'Winter' ? R('stone', 3) : seasonal.leaf;
    softShadow(px, 3, 14, 10, alphaOf(ink, 0.12));
    if (variant === 0) {
      px(3, 7, 2, 7, dark); px(7, 3, 2, 11, dark); px(11, 6, 2, 8, dark);
      px(7, 3, 1, 8, lit); px(3, 7, 1, 4, lit);
    } else if (variant === 1) {
      px(5, 5, 2, 9, dark); px(9, 7, 2, 7, dark);
      px(4, 2, 4, 3, dark); px(5, 2, 2, 2, C('--color-gold'));
      px(6, 1, 1, 1, C('--color-white'));
    } else {
      px(2, 9, 12, 2, dark); px(4, 4, 2, 7, dark); px(10, 3, 2, 8, dark);
      px(4, 3, 2, 2, seasonal.bloom); px(10, 2, 2, 2, seasonal.bloom);
      px(6, 8, 4, 1, lit);
    }
  }

  function drawStump(px, variant, damaged, seasonName) {
    softShadow(px, 2, 13, 12, alphaOf(ink, 0.16));
    if (variant === 0) {
      px(4, 7, 9, 7, R('wood', 0)); px(4, 6, 9, 3, R('wood', 0));
      px(5, 8, 7, 5, R('wood', 2)); px(5, 6, 7, 2, R('wood', 4));
      px(6, 7, 5, 1, R('wood', 2)); px(8, 7, 1, 1, R('wood', 0));
    } else if (variant === 1) {
      px(5, 3, 8, 11, R('wood', 0)); px(4, 3, 9, 3, R('wood', 0));
      px(6, 4, 6, 9, R('wood', 2)); px(5, 3, 7, 2, R('wood', 4));
      px(7, 4, 4, 1, R('wood', 1)); px(12, 6, 1, 6, R('wood', 1));
    } else {
      px(3, 8, 11, 6, R('wood', 0)); px(4, 6, 9, 3, R('wood', 0));
      px(4, 9, 9, 4, R('wood', 2)); px(5, 6, 7, 2, R('wood', 4));
      px(3, 7, 4, 1, R('foliage', 1)); px(4, 6, 2, 1, R('foliage', 3));
      if (seasonName === 'Winter') px(5, 5, 7, 1, C('--color-white'));
    }
    if (damaged) { px(8, 9, 1, 4, ink); px(9, 11, 2, 1, ink); }
  }

  function drawBranch(px, variant) {
    softShadow(px, 2, 12, 12, alphaOf(ink, 0.14));
    if (variant === 0) {
      px(2, 10, 12, 3, R('wood', 0)); px(3, 9, 10, 2, R('wood', 2));
      px(3, 9, 8, 1, R('wood', 4)); px(12, 8, 2, 3, R('wood', 0));
    } else if (variant === 1) {
      px(2, 10, 12, 2, R('wood', 0)); px(3, 9, 9, 2, R('wood', 2));
      px(6, 5, 2, 6, R('wood', 0)); px(6, 5, 1, 5, R('wood', 3));
      px(10, 7, 4, 2, R('wood', 0)); px(10, 7, 3, 1, R('wood', 3));
    } else {
      px(2, 10, 7, 2, R('wood', 0)); px(4, 7, 8, 2, R('wood', 0));
      px(3, 10, 5, 1, R('wood', 3)); px(5, 7, 6, 1, R('wood', 3));
      px(9, 11, 5, 2, R('wood', 1));
    }
  }

  function drawForage(px, kind, variant, seasonal) {
    if (kind === 'flower') {
      const head = [seasonal.bloom, C('--color-gold'), R('roof', 3), C('--color-white')][variant % 4];
      px(8, 7, 1, 7, R('grass', 1));
      px(6, 10, 2, 1, seasonal.leaf); px(9, 9, 2, 1, seasonal.leaf);
      px(6, 4, 5, 1, ink); px(7, 3, 3, 3, ink);
      px(7, 4, 3, 2, head); px(8, 4, 1, 1, C('--color-gold'));
    } else {
      px(4, 6, 2, 8, R('grass', 1)); px(8, 4, 2, 10, R('grass', 1));
      px(11, 7, 2, 7, R('grass', 1));
      px(5, 4, 5, 3, R('foliage', 1)); px(6, 4, 3, 2, C('--color-sprout'));
      px(4, 8, 2, 1, C('--color-teal')); px(10, 6, 2, 1, C('--color-teal'));
    }
  }

  function drawSprinkler(px, variant, tier = 'basic') {
    const side = variant % 2 ? 1 : -1;
    if (tier === 'improved') {
      // Tier 2 (3x3): wider stepped pedestal, thick copper-wood column, 4-nozzle cross-arm head.
      softShadow(px, 1, 14, 14, alphaOf(ink, 0.18));
      px(3, 12, 10, 3, ink);
      px(4, 12, 8, 2, R('wood', 1));
      px(4, 11, 8, 2, R('stone', 0));
      px(5, 11, 6, 1, R('wood', 3));
      px(6, 5, 4, 7, ink);
      px(7, 5, 2, 6, R('wood', 3));
      px(7, 5, 1, 6, R('wood', 4));
      px(6, 8, 4, 1, C('--color-gold')); // center collar band
      // Forked 4-way cross head (wide horizontal bar + angled outer nozzle horns).
      px(3, 4, 10, 3, ink);
      px(4, 4, 8, 2, R('water', 3));
      px(4, 4, 8, 1, R('water', 5));
      px(2, 3, 2, 2, ink); px(2, 3, 1, 1, R('wood', 4));
      px(12, 3, 2, 2, ink); px(13, 3, 1, 1, R('wood', 4));
      px(7, 1, 2, 3, ink); px(7, 1, 1, 2, C('--color-gold'));
      // Four diagonal droplets signaling 3x3 reach.
      px(1, 2, 1, 1, R('water', 5)); px(14, 2, 1, 1, R('water', 5));
      px(8 + side * 6, 8, 1, 1, R('water', 4)); px(8 - side * 6, 8, 1, 1, R('water', 5));
      return;
    }
    if (tier === 'advanced') {
      // Tier 3 (5x5): wide tripod pedestal, stout ringed barrel, crowned multi-ring gold turret.
      softShadow(px, 1, 14, 14, alphaOf(ink, 0.22));
      // Three-legged tripod feet.
      px(2, 12, 3, 3, ink); px(3, 12, 1, 2, R('stone', 3));
      px(11, 12, 3, 3, ink); px(12, 12, 1, 2, R('stone', 3));
      px(6, 13, 4, 2, ink); px(7, 13, 2, 1, R('stone', 4));
      px(4, 11, 8, 2, ink); px(5, 11, 6, 1, R('stone', 3));
      // Stout tiered column with double gold rings.
      px(5, 6, 6, 5, ink);
      px(6, 6, 4, 5, R('stone', 2));
      px(6, 6, 2, 5, R('stone', 4));
      px(5, 7, 6, 1, C('--color-gold'));
      px(5, 10, 6, 1, C('--color-gold'));
      // Crowned turret head (3 prongs + bright frost/water diamond cap).
      px(2, 3, 12, 3, ink);
      px(3, 4, 10, 1, C('--color-gold'));
      px(3, 3, 10, 1, C('--color-cream'));
      px(2, 1, 2, 2, ink); px(2, 1, 1, 2, C('--color-gold'));
      px(12, 1, 2, 2, ink); px(13, 1, 1, 2, C('--color-gold'));
      px(6, 0, 4, 3, ink); px(7, 0, 2, 2, C('--color-frost')); px(7, 0, 1, 1, C('--color-white'));
      // Wide twin spray arcs signaling 5x5 reach.
      px(0, 2, 1, 1, R('water', 5)); px(15, 2, 1, 1, R('water', 5));
      px(0, 6, 1, 1, R('water', 4)); px(15, 6, 1, 1, R('water', 4));
      px(8 + side * 7, 9, 1, 1, R('water', 5)); px(8 - side * 7, 9, 1, 1, R('water', 4));
      return;
    }
    // Tier 1 (Basic, cross): narrow base plate, single straight post, T-bar head.
    softShadow(px, 2, 13, 12, alphaOf(ink, 0.16));
    px(4, 12, 9, 3, R('stone', 0));
    px(5, 12, 7, 2, R('stone', 2));
    px(6, 12, 2, 1, R('stone', 4));
    px(8, 5, 2, 8, R('stone', 0));
    px(8, 5, 1, 7, R('water', 4));
    px(9, 5, 1, 7, R('stone', 3));
    px(6, 3, 6, 3, R('stone', 0));
    px(7, 3, 4, 2, R('water', 5));
    px(8, 1, 2, 2, R('water', 4));
    px(8 + side * 5, 6, 1, 1, R('water', 4));
    px(8 - side * 5, 6, 1, 1, R('water', 5));
    px(8 + side * 6, 9, 1, 1, R('water', 5));
    px(8 - side * 6, 9, 1, 1, R('water', 4));
  }

  function objectParts(kind, rawVariant = 0, damaged = false, seasonName = 'Spring', tier = 'basic') {
    const variant = ((Math.floor(rawVariant) % 3) + 3) % 3;
    const seasonal = seasonPalette(seasonName, C);
    if (kind === 'tree') {
      const species = variant;
      const key = `tree|${species}|${damaged ? 1 : 0}|${seasonName}`;
      const base = cache.get(`${key}|base`, 32, 48, (px) => drawTreeBase(px, species, seasonName));
      const canopy = cache.get(`${key}|canopy`, 32, 34, (px) => drawTreeCanopy(px, species, seasonName, seasonal, variant));
      return { base, canopy, ox: -8, oy: -32 };
    }
    const key = kind === 'sprinkler'
      ? `object|sprinkler|${tier}|${variant}|${seasonName}`
      : `object|${kind}|${variant}|${damaged ? 1 : 0}|${seasonName}`;
    const base = cache.get(key, 16, 16, (px) => {
      if (kind === 'rock') drawRock(px, variant, damaged);
      else if (kind === 'bush' || kind === 'berryBush') drawBush(px, variant, kind, seasonName, seasonal);
      else if (kind === 'weed') drawWeed(px, variant, seasonName, seasonal);
      else if (kind === 'stump') drawStump(px, variant, damaged, seasonName);
      else if (kind === 'branch') drawBranch(px, variant);
      else if (kind === 'flower' || kind === 'herb') drawForage(px, kind, variant, seasonal);
      else if (kind === 'sprinkler') drawSprinkler(px, variant, tier);
      else { px(3, 8, 10, 6, R('stone', 0)); px(4, 9, 8, 4, R('stone', 2)); }
    });
    return { base, canopy: null, ox: 0, oy: 0 };
  }

  // ---- crops ---------------------------------------------------------------
  const cropSpriteHeight = cropArt.spriteHeight;

  function cropSprite(crop, stage, withered = false, seasonName = 'Spring', regrowing = false) {
    const maxStage = Math.max(1, crop.stages - 1);
    const s = clamp(Math.round(stage), 0, maxStage);
    const key = `crop|${crop.id}|${s}|${withered ? 1 : 0}|${seasonName}|${regrowing ? 1 : 0}`;
    return cache.get(key, 16, cropSpriteHeight(crop), (px) => {
      if (withered) cropArt.witheredSprite(px, crop);
      else cropArt.cropSpriteDraw(px, crop, s, maxStage, undefined, regrowing);
    });
  }

  // A pulled plant for the Shovel's toss: the standing sprite with a clump of
  // soil round its roots, turned in quarter steps so every pixel stays whole.
  function uprootedSprite(crop, stage, withered = false, seasonName = 'Spring', regrowing = false, turn = 0) {
    const plant = cropSprite(crop, stage, withered, seasonName, regrowing);
    const ground = plant.height - CROP_GROUND_MARGIN;
    const w = 16, h = ground + 5, k = ((turn % 4) + 4) % 4;
    const name = `uprooted|${crop.id}|${stage}|${withered ? 1 : 0}|${seasonName}|${regrowing ? 1 : 0}`;
    const upright = cache.get(`${name}|0`, w, h, (px, outline, ctx) => {
      // The clump goes down first, so the plant grows out of it.
      const ink = C(OUTLINE_TOKEN);
      px(6, ground - 2, 4, 1, ink); px(5, ground - 1, 6, 3, ink); px(4, ground, 8, 1, ink); px(6, ground + 2, 4, 1, ink);
      px(6, ground - 1, 4, 3, R('soil', 1)); px(5, ground, 6, 1, R('soil', 1));
      px(6, ground - 1, 3, 1, R('soil', 3)); px(5, ground, 2, 1, R('soil', 3));
      px(7, ground + 3, 1, 2, R('soil', 1)); px(9, ground + 3, 1, 1, R('soil', 1));
      ctx.drawImage(plant, 0, 0);
    });
    if (!k) return upright;
    return cache.get(`${name}|${k}`, k % 2 ? h : w, k % 2 ? w : h, (px, outline, ctx) => {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const [dx, dy] = k === 1 ? [h - 1 - y, x] : k === 2 ? [w - 1 - x, h - 1 - y] : [y, w - 1 - x];
        ctx.drawImage(upright, x, y, 1, 1, dx, dy, 1, 1);
      }
    });
  }

  function sparkle(frame = 0) {
    return cache.get(`sparkle|${frame}`, 7, 7, (px) => {
      const gold = C('--color-gold');
      const white = C('--color-white');
      const size = frame ? 3 : 5;
      px(3, 0, 1, 7, gold);
      px(0, 3, 7, 1, gold);
      px(3 - Math.floor(size / 2), 3 - Math.floor(size / 2), size, size, gold);
      px(3, 2, 1, 3, white);
      px(2, 3, 3, 1, white);
    });
  }

  return {
    objectParts, cropSprite, uprootedSprite, sparkle,
    cache,
    get size() { return cache.size ?? 0; }
  };
}
