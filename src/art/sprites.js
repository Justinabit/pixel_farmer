// Pre-rendered object, crop and feedback sprites. A sprite is drawn once into
// an offscreen canvas and reused every frame; keys include species, variant,
// damage, season and growth stage. No gameplay state is read or written here.

import { seededRandom, clamp } from '../util.js';
import { alphaOf } from '../theme.js';
import { ramp, seasonPalette, OUTLINE_TOKEN } from './palette.js';
import { createSpriteCache, softShadow, cornerArc } from './surface.js';

export function createArtSprites(data, theme, C) {
  const R = (material, index) => ramp(C, material, index);
  const ink = C(OUTLINE_TOKEN);
  const cache = createSpriteCache(640);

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

  function objectParts(kind, rawVariant = 0, damaged = false, seasonName = 'Spring') {
    const variant = ((Math.floor(rawVariant) % 3) + 3) % 3;
    const seasonal = seasonPalette(seasonName, C);
    if (kind === 'tree') {
      const species = variant;
      const key = `tree|${species}|${damaged ? 1 : 0}|${seasonName}`;
      const base = cache.get(`${key}|base`, 32, 48, (px) => drawTreeBase(px, species, seasonName));
      const canopy = cache.get(`${key}|canopy`, 32, 34, (px) => drawTreeCanopy(px, species, seasonName, seasonal, variant));
      return { base, canopy, ox: -8, oy: -32 };
    }
    const key = `object|${kind}|${variant}|${damaged ? 1 : 0}|${seasonName}`;
    const base = cache.get(key, 16, 16, (px) => {
      if (kind === 'rock') drawRock(px, variant, damaged);
      else if (kind === 'bush' || kind === 'berryBush') drawBush(px, variant, kind, seasonName, seasonal);
      else if (kind === 'weed') drawWeed(px, variant, seasonName, seasonal);
      else if (kind === 'stump') drawStump(px, variant, damaged, seasonName);
      else if (kind === 'branch') drawBranch(px, variant);
      else if (kind === 'flower' || kind === 'herb') drawForage(px, kind, variant, seasonal);
      else { px(3, 8, 10, 6, R('stone', 0)); px(4, 9, 8, 4, R('stone', 2)); }
    });
    return { base, canopy: null, ox: 0, oy: 0 };
  }

  // ---- crops ---------------------------------------------------------------
  function cropColors(crop, withered) {
    if (withered) {
      return { leaf: R('stone', 2), fruit: R('stone', 3), stem: R('stone', 1), outline: R('stone', 0) };
    }
    return {
      leaf: C(crop.palette.leaf),
      fruit: C(crop.palette.fruit),
      stem: R('grass', 1),
      outline: C(OUTLINE_TOKEN)
    };
  }

  function sprout(px, stage, col) {
    if (stage <= 0) {
      px(7, 16, 3, 1, col.stem);
      px(8, 14, 1, 2, col.leaf);
      px(6, 15, 2, 1, col.leaf);
      px(9, 15, 2, 1, col.leaf);
      return true;
    }
    return false;
  }

  function leafPair(px, cx, y, w, h, col) {
    px(cx - w, y, w, h, col.outline);
    px(cx + 1, y, w, h, col.outline);
    px(cx - w + 1, y, w - 1, Math.max(1, h - 1), col.leaf);
    px(cx + 1, y, w - 1, Math.max(1, h - 1), col.leaf);
    px(cx - w + 1, y, Math.max(1, w - 2), 1, C('--color-sprout'));
    px(cx + 1, y, Math.max(1, w - 2), 1, C('--color-sprout'));
  }

  function fruit(px, x, y, size, color, outline) {
    px(x - 1, y - 1, size + 2, size + 2, outline);
    px(x, y, size, size, color);
    px(x, y, 1, 1, C('--color-white'));
    px(x + size - 1, y + size - 1, 1, 1, outline);
  }

  function drawRootCrop(px, crop, stage, maxStage, col) {
    if (sprout(px, stage, col)) return;
    const h = 3 + Math.round((stage / maxStage) * 7);
    const mature = stage >= maxStage;
    const budding = stage >= maxStage - 1;
    const cx = 8;
    leafPair(px, cx, 14 - h, 3, 2, col);
    leafPair(px, cx, 10 - h + 2, 4, 2, col);
    if (crop.id === 'carrot') {
      if (budding) {
        px(cx - 2, 13, 5, 4, col.outline);
        px(cx - 1, 13, 3, 3, col.fruit);
        px(cx, 16, 1, 1, col.fruit);
        px(cx - 1, 13, 1, 1, C('--color-white'));
      }
      px(cx - 3, 7 - h, 7, 1, col.leaf);
      px(cx - 2, 5 - h, 5, 1, C('--color-sprout'));
    } else if (crop.id === 'potato') {
      px(cx - 4, 12, 9, 5, col.outline);
      px(cx - 3, 13, 7, 3, col.fruit);
      px(cx - 2, 13, 2, 1, C('--color-white'));
      px(cx + 2, 15, 2, 1, col.outline);
      px(cx - 5, 9, 11, 4, col.leaf);
      px(cx - 3, 8, 7, 2, C('--color-sprout'));
    } else if (crop.id === 'winterRoot') {
      px(cx - 2, 12, 5, 5, col.outline);
      px(cx - 1, 12, 3, 4, col.fruit);
      px(cx, 16, 1, 1, col.fruit);
      px(cx - 2, 12, 2, 1, C('--color-white'));
      px(cx + 3, 9, 2, 2, R('water', 5));
    } else {
      px(cx - 3, 12, 7, 5, col.outline);
      px(cx - 2, 12, 5, 4, col.fruit);
      px(cx - 1, 12, 2, 1, C('--color-white'));
      px(cx, 16, 2, 1, col.fruit);
      px(cx - 4, 8, 9, 3, col.leaf);
    }
    if (mature) fruit(px, cx + 4, 10, 1, C('--color-gold'), col.outline);
  }

  function drawBushCrop(px, crop, stage, maxStage, col) {
    if (sprout(px, stage, col)) return;
    const h = 3 + Math.round((stage / maxStage) * 6);
    const mature = stage >= maxStage;
    const budding = stage >= maxStage - 1;
    const cx = 8;
    px(cx - 1, 16 - h, 2, h, col.stem);
    leafPair(px, cx, 12 - h, 4, 3, col);
    leafPair(px, cx, 9 - h + 2, 3, 2, col);
    px(cx - 5, 13, 11, 3, col.outline);
    px(cx - 4, 13, 9, 2, col.leaf);
    if (crop.id === 'pumpkin' || crop.id === 'melon') {
      if (budding) {
        px(cx - 4, 11, 9, 5, col.outline);
        px(cx - 3, 12, 7, 3, col.fruit);
        px(cx - 1, 12, 1, 3, col.outline);
        px(cx + 2, 12, 1, 3, col.outline);
        px(cx - 3, 12, 2, 1, C('--color-white'));
      }
      px(cx - 6, 15, 13, 1, col.stem);
      px(cx + 4, 13, 2, 2, col.leaf);
    } else if (crop.id === 'strawberry') {
      if (budding) {
        fruit(px, cx - 4, 10, 2, col.fruit, col.outline);
        if (mature) fruit(px, cx + 2, 9, 2, col.fruit, col.outline);
      } else px(cx - 2, 10, 3, 2, C('--color-white'));
    } else if (crop.id === 'blueberry') {
      if (budding) {
        fruit(px, cx - 4, 9, 2, col.fruit, col.outline);
        fruit(px, cx + 2, 11, 2, col.fruit, col.outline);
        if (mature) fruit(px, cx - 1, 7, 2, col.fruit, col.outline);
      }
    } else if (crop.id === 'emberPepper') {
      if (budding) {
        px(cx - 4, 8, 3, 5, col.outline); px(cx - 3, 9, 2, 3, col.fruit);
        px(cx + 2, 9, 3, 4, col.outline); px(cx + 3, 10, 1, 2, col.fruit);
        if (mature) px(cx - 1, 11, 2, 4, col.fruit);
      }
    } else { // moonbloom
      if (budding) {
        px(cx - 3, 7, 7, 5, col.outline);
        px(cx - 2, 8, 5, 3, col.fruit);
        px(cx, 6, 1, 2, C('--color-white'));
        px(cx - 4, 9, 2, 1, C('--color-white'));
        px(cx + 3, 9, 2, 1, C('--color-white'));
      }
    }
  }

  function drawVineCrop(px, crop, stage, maxStage, col) {
    if (sprout(px, stage, col)) return;
    const h = 5 + Math.round((stage / maxStage) * 10);
    const mature = stage >= maxStage;
    const budding = stage >= maxStage - 1;
    const cx = 8;
    px(cx - 1, 16 - h, 2, h, col.stem);
    px(cx - 1, 16 - h, 1, h, C('--color-sprout'));
    leafPair(px, cx, 12 - Math.floor(h / 2), 4, 2, col);
    leafPair(px, cx, 8 - Math.floor(h / 3), 3, 2, col);
    if (crop.id === 'corn') {
      px(cx - 3, 16 - h, 7, 1, col.outline);
      px(cx - 2, 15 - h, 5, 1, C('--color-hay'));
      px(cx - 3, 8, 3, 6, col.outline); px(cx - 2, 9, 2, 4, col.fruit);
      if (mature) { px(cx + 2, 7, 3, 6, col.outline); px(cx + 3, 8, 2, 4, col.fruit); }
    } else if (crop.id === 'tomato') {
      px(cx - 5, 6, 11, 1, R('wood', 1));
      px(cx - 5, 14, 11, 1, R('wood', 1));
      px(cx - 5, 6, 1, 9, R('wood', 2));
      px(cx + 5, 6, 1, 9, R('wood', 2));
      if (budding) {
        fruit(px, cx - 4, 9, 2, col.fruit, col.outline);
        if (mature) fruit(px, cx + 2, 11, 2, col.fruit, col.outline);
      }
    } else if (crop.id === 'frostPea') {
      px(cx - 5, 10, 10, 1, col.leaf);
      px(cx - 5, 7, 10, 1, col.leaf);
      if (budding) {
        px(cx - 4, 11, 4, 2, col.outline); px(cx - 3, 11, 3, 1, col.fruit);
        px(cx + 1, 8, 4, 2, col.outline); px(cx + 2, 8, 3, 1, col.fruit);
        px(cx - 2, 5, 1, 1, R('water', 5));
      }
    } else { // melon
      px(cx - 6, 14, 13, 1, col.stem);
      if (budding) {
        px(cx - 4, 11, 9, 5, col.outline);
        px(cx - 3, 12, 7, 3, col.fruit);
        px(cx - 1, 12, 1, 3, R('grass', 1));
        px(cx + 2, 12, 1, 3, R('grass', 1));
        px(cx - 3, 12, 2, 1, C('--color-white'));
      }
    }
  }

  function drawTreeCrop(px, crop, stage, maxStage, col) {
    if (sprout(px, stage, col)) return;
    const h = 4 + Math.round((stage / maxStage) * 8);
    const mature = stage >= maxStage;
    const budding = stage >= maxStage - 1;
    const cx = 8;
    px(cx - 1, 16 - h, 3, h, R('wood', 0));
    px(cx, 16 - h, 1, h, R('wood', 3));
    px(cx - 5, 11 - Math.floor(h / 2), 11, 4, col.outline);
    px(cx - 4, 11 - Math.floor(h / 2), 9, 3, col.leaf);
    px(cx - 3, 8 - Math.floor(h / 2), 7, 3, col.leaf);
    if (budding) {
      const star = (x, y) => {
        px(x + 1, y - 1, 1, 5, col.fruit);
        px(x - 1, y + 1, 5, 1, col.fruit);
        px(x, y, 3, 3, col.fruit);
        px(x + 1, y, 1, 1, C('--color-white'));
      };
      star(cx - 4, 10 - Math.floor(h / 2));
      if (mature) star(cx + 2, 7 - Math.floor(h / 2));
    }
  }

  function cropSprite(crop, stage, withered = false, seasonName = 'Spring') {
    const maxStage = Math.max(1, crop.stages - 1);
    const s = clamp(Math.round(stage), 0, maxStage);
    const key = `crop|${crop.id}|${s}|${withered ? 1 : 0}|${seasonName}`;
    return cache.get(key, 16, 20, (px) => {
      const col = cropColors(crop, withered);
      if (crop.id === 'turnip' || crop.id === 'potato' || crop.id === 'winterRoot' || crop.id === 'carrot') {
        drawRootCrop(px, crop, s, maxStage, col);
      } else if (crop.id === 'tomato' || crop.id === 'corn' || crop.id === 'frostPea' || crop.id === 'melon') {
        drawVineCrop(px, crop, s, maxStage, col);
      } else if (crop.id === 'starfruit') {
        drawTreeCrop(px, crop, s, maxStage, col);
      } else {
        drawBushCrop(px, crop, s, maxStage, col);
      }
      if (withered) {
        px(3, 6, 2, 1, R('stone', 1));
        px(11, 9, 2, 1, R('stone', 1));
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
    objectParts, cropSprite, sparkle,
    cache,
    get size() { return cache.size ?? 0; }
  };
}
