// Pre-rendered buildings and non-blocking village/field props. Window and
// lantern rectangles are exposed so the lighting pass can align warm night
// glows to the real art rather than guessing from structure bounds.

import { seededRandom } from '../util.js';
import { alphaOf } from '../theme.js';
import { ramp, seasonPalette, OUTLINE_TOKEN } from './palette.js';
import { createSpriteCache, softShadow, dither } from './surface.js';

export function createBuildingArt(data, theme, C) {
  const TILE = data.config.world.tile;
  const R = (material, index) => ramp(C, material, index);
  const ink = C(OUTLINE_TOKEN);
  const cache = createSpriteCache(128);

  function boundsFor(st) {
    const bw = st.w * TILE, bh = st.h * TILE;
    if (st.id === 'house') return { w: bw + 16, h: bh + 32, ox: -8, oy: -16 };
    if (st.id === 'house2' || st.id === 'house3') return { w: bw + 12, h: bh + 24, ox: -6, oy: -12 };
    if (st.id === 'stall') return { w: bw + 8, h: bh + 20, ox: -4, oy: -12 };
    if (st.id === 'well') return { w: 24, h: 28, ox: -4, oy: -12 };
    if (st.id === 'coop') return { w: bw + 8, h: bh + 20, ox: -4, oy: -12 };
    if (st.id === 'barn') return { w: bw + 8, h: bh + 24, ox: -4, oy: -14 };
    return { w: 24, h: 24, ox: -4, oy: -8 };
  }

  function wallTexture(px, x, y, w, h, key) {
    dither(px, x, y, key, [
      alphaOf(R('wood', 3), 0.18), alphaOf(R('soil', 4), 0.14), alphaOf(C('--color-white'), 0.3)
    ]);
  }

  function windowFrame(px, x, y, w, h, glass, seasonal, night) {
    px(x - 1, y - 1, w + 2, h + 2, R('wood', 0));
    px(x, y, w, h, R('wood', 2));
    px(x + 1, y + 1, w - 2, h - 2, glass);
    px(x + 1, y + 1, w - 2, 1, night ? C('--color-white') : C('--color-white'));
    px(x + Math.floor(w / 2), y, 2, h, R('wood', 0));
    px(x, y + Math.floor(h / 2), w, 1, R('wood', 0));
    // Flower box beneath each window, with season-specific blooms.
    px(x - 2, y + h + 1, w + 4, 4, R('wood', 0));
    px(x - 1, y + h + 2, w + 2, 2, R('wood', 3));
    for (let i = 0; i < 4; i++) {
      px(x + i * (w / 4) + 1, y + h, 2, 2, R('foliage', 1));
      px(x + i * (w / 4) + 1, y + h - 1, 1, 1, seasonal.bloom);
    }
    if (night) px(x + 1, y + 1, 2, 2, alphaOf(C('--color-white'), 0.65));
  }

  function drawFarmhouse(px, ctx, st, b, seasonal, night, seasonName) {
    const w=b.w, h=b.h, wallX=10, wallY=38, wallW=w-20;
    softShadow(px,4,h-8,w-8,alphaOf(ink,0.2));
    // Plaster panels: one warm lit plane, a cool right edge and narrow seams.
    px(8,wallY,w-16,h-wallY-10,R('wood',0));
    px(wallX,wallY,wallW,h-wallY-16,C('--color-cream'));
    px(wallX,wallY,4,h-wallY-16,C('--color-white'));
    px(w-19,wallY,9,h-wallY-16,R('stone',3));
    for(let y=44;y<104;y+=8)for(let x=14;x<w-20;x+=15){
      if(seededRandom(`plaster|${x}|${y}`)>.5)px(x,y,2,1,R('stone',4));
    }
    // Raised stone footing, individually staggered blocks with lit top edges.
    px(8,106,w-16,12,R('stone',0));
    for(let row=0;row<2;row++)for(let x=9-row*5;x<w-10;x+=11){
      const xx=Math.max(9,x),ww=Math.min(x+10,w-9)-xx;
      px(xx,107+row*5,ww,4,R('stone',row?2:3));
      px(xx,107+row*5,ww-1,1,R('stone',4));
    }
    // Oak posts, sill and exposed joinery. Highlights stay on upper/left faces.
    for(const x of [10,47,w-51,w-14]){
      px(x,39,4,68,R('wood',0));px(x+1,40,1,65,R('wood',3));
      for(let y=45;y<100;y+=15)px(x+2,y,1,5,R('wood',1));
      px(x+1,71,2,1,C('--color-gold'));
    }
    for(const y of [39,70,104]){px(10,y,w-20,4,R('wood',0));px(11,y,w-22,1,R('wood',3));}
    // Diagonal lower-panel braces are pixel staircases, not antialiased lines.
    for(let i=0;i<13;i++){
      px(15+i,78+i*2,2,3,R('wood',0));px(15+i,78+i*2,1,2,R('wood',3));
      px(w-17-i,78+i*2,2,3,R('wood',0));
    }
    // Broad original hipped roof, six courses of staggered terracotta shingles.
    for(let row=5;row>=0;row--){
      const rx=2+row*5,ry=30-row*5,rw=w-4-row*10;
      px(rx,ry,rw,7,R('roof',0));
      px(rx+1,ry+1,rw-2,4,R('roof',2));
      px(rx+Math.floor(rw*.58),ry+1,Math.ceil(rw*.4)-1,4,R('roof',1));
      for(let x=rx+2-(row%2)*4;x<rx+rw-2;x+=8){
        const xx=Math.max(rx+1,x),ww=Math.min(x+7,rx+rw-1)-xx;
        px(xx,ry+1,ww,1,R('roof',4));px(xx,ry+4,ww,1,R('roof',1));
        if(x>=rx+1)px(x,ry+2,1,3,R('roof',0));
      }
    }
    // Ridge caps and deep projecting eave with carved brackets.
    px(27,0,w-54,3,R('roof',0));px(28,0,w-56,1,R('roof',4));
    px(2,35,w-4,5,R('wood',0));px(3,35,w-6,1,R('wood',4));
    px(5,39,w-10,3,alphaOf(ink,.3));
    for(const x of [12,43,w-47,w-16]){px(x,40,3,6,R('wood',0));px(x,40,1,4,R('wood',3));}
    // Small front gable, with a leaded attic window and timber verge.
    for(let i=0;i<12;i++){
      px(w/2-i,10+i,i*2+1,1,R('wood',0));
      if(i>2)px(w/2-i+2,10+i,i*2-3,1,C('--color-cream'));
    }
    px(w/2-11,22,23,3,R('wood',0));px(w/2-10,22,21,1,R('wood',3));
    px(w/2-3,16,7,6,R('wood',0));px(w/2-2,17,5,4,R('water',2));
    px(w/2,17,1,4,R('wood',0));px(w/2-2,18,5,1,R('wood',0));
    // Masonry chimney, two brick faces and a heavy rain cap.
    px(w-36,2,12,28,R('stone',0));px(w-35,3,10,26,R('stone',2));
    px(w-35,3,3,26,R('stone',4));
    for(let y=7;y<29;y+=5){px(w-35,y,10,1,R('stone',1));px(w-31+(y%2)*2,y-4,1,4,R('stone',1));}
    px(w-38,0,16,4,R('wood',0));px(w-37,0,14,1,R('stone',4));
    px(w-35,2,10,1,R('stone',1));
    // Shutters and seasonal boxes use unchanged, lighting-aligned windows.
    const glass=night?C('--color-gold'):C('--color-sky-day');
    for(const x of [20,w-38]){
      for(const sx of [x-5,x+19]){
        px(sx,46,4,15,R('wood',0));px(sx+1,47,2,13,R('water',2));
        for(let y=48;y<59;y+=3)px(sx+1,y,2,1,R('water',0));
        px(sx+1,47,1,1,R('water',4));
      }
      windowFrame(px,x,46,18,14,glass,seasonal,night);
    }
    // Porch boards and short side rails frame (not obstruct) the original door.
    px(40,h-18,w-72,8,R('wood',0));px(41,h-17,w-74,5,R('wood',3));
    for(let x=43;x<w-42;x+=5)px(x,h-16,1,4,R('wood',1));
    px(w/2-14,h-12,28,5,R('stone',0));px(w/2-12,h-11,24,3,R('stone',3));
    px(w/2-11,79,22,37,R('wood',0));px(w/2-9,81,18,34,R('wood',2));
    px(w/2-9,81,2,33,R('wood',4));
    for(const y of [85,101]){px(w/2-6,y,12,10,R('wood',0));px(w/2-5,y+1,10,8,R('wood',1));px(w/2-5,y+1,9,1,R('wood',3));}
    px(w/2+5,98,2,2,C('--color-gold'));px(w/2+5,98,1,1,C('--color-cream'));
    for(const lx of [w/2-22,w/2+18]){
      px(lx,86,4,8,R('wood',0));px(lx+1,87,2,5,night?C('--color-gold'):C('--color-cream'));
      px(lx,85,4,2,R('stone',1));px(lx+1,87,1,2,C('--color-white'));
    }
    if(seasonName==='Winter'){
      px(4,34,w-8,2,C('--color-white'));px(29,0,w-58,1,C('--color-white'));
      px(w-37,0,14,1,C('--color-white'));px(42,h-18,w-76,1,C('--color-white'));
    }
  }

  function drawCottage(px, st, b, seasonal, night, seasonName) {
    const w = b.w, h = b.h;
    const isTeal = st.id === 'house2';
    softShadow(px, 3, h - 7, w - 6, alphaOf(ink, 0.18));
    const wallY = isTeal ? 28 : 26;
    px(7, wallY, w - 14, h - wallY - 6, isTeal ? C('--color-cream') : R('stone', 3));
    wallTexture(px, 9, wallY + 3, w - 18, h - wallY - 12, `cottage-wall|${st.id}|${seasonName}`);
    if (!isTeal) {
      for (let y = wallY + 4; y < h - 10; y += 6) {
        for (let x = 9 + ((y / 6) % 2) * 5; x < w - 10; x += 11) {
          px(x, y, 8, 1, alphaOf(R('stone', 0), 0.35));
          px(x, y + 1, 1, 4, alphaOf(R('stone', 0), 0.25));
        }
      }
    }
    // Timber corners and a horizontal beam.
    px(7, wallY, 4, h - wallY - 6, R('wood', 0));
    px(w - 11, wallY, 4, h - wallY - 6, R('wood', 0));
    px(9, wallY + 22, w - 18, 3, R('wood', 0));
    px(10, wallY + 22, w - 20, 1, R('wood', 3));

    // Distinct roof shapes: steep teal gable vs low golden thatch.
    const roof = isTeal ? [R('water', 1), R('water', 2), R('water', 3), R('water', 4), R('water', 5)]
      : [R('wood', 1), R('wood', 2), C('--color-hay'), C('--color-hay'), C('--color-cream')];
    for (let row = 0; row < (isTeal ? 5 : 4); row++) {
      const inset = row * (isTeal ? 5 : 4);
      const rx = 3 + inset;
      const ry = (isTeal ? 26 : 24) - row * 5;
      px(rx, ry, w - 6 - inset * 2, 6, roof[0]);
      px(rx + 1, ry, w - 8 - inset * 2, 4, roof[2]);
      px(rx + 2, ry, Math.max(3, (w - 12 - inset * 2) / 3), 1, roof[4]);
      for (let sx = rx + 4; sx < rx + w - 10 - inset * 2; sx += 8) px(sx, ry + 1, 1, 3, alphaOf(roof[0], 0.55));
    }
    if (seasonName === 'Winter') px(5, isTeal ? 24 : 22, w - 10, 2, C('--color-white'));

    if (isTeal) {
      // Round attic window, chimney and a small lean-to.
      px(w / 2 - 5, 9, 10, 9, R('wood', 0));
      px(w / 2 - 4, 10, 8, 7, night ? C('--color-gold') : C('--color-sky-day'));
      px(w / 2, 10, 1, 7, R('wood', 0));
      px(w - 24, 0, 8, 16, R('stone', 0));
      px(w - 23, 1, 6, 14, R('stone', 3));
      px(w - 25, 0, 10, 3, R('wood', 0));
      px(w - 22, wallY + 28, 16, h - wallY - 34, R('wood', 1));
      px(w - 20, wallY + 30, 12, h - wallY - 38, R('wood', 3));
    } else {
      // Dormer, woodpile and warm shutters.
      px(w / 2 - 8, 8, 16, 14, R('wood', 0));
      px(w / 2 - 6, 10, 12, 10, night ? C('--color-gold') : C('--color-sky-day'));
      px(w / 2 - 9, 7, 18, 3, R('roof', 0));
      px(w / 2, 10, 1, 10, R('wood', 0));
      for (let i = 0; i < 3; i++) {
        px(10, h - 15 + i * 3, 14, 2, R('wood', 0));
        px(11, h - 15 + i * 3, 12, 1, R('wood', 3));
      }
      px(7, wallY + 8, 4, 12, R('water', 1));
      px(w - 11, wallY + 8, 4, 12, R('water', 1));
    }

    // Arched / plank door and two framed cottage windows.
    px(w / 2 - 7, h - 28, 14, 22, R('wood', 0));
    px(w / 2 - 5, h - 27, 10, 21, isTeal ? R('wood', 2) : R('wood', 3));
    px(w / 2 + 2, h - 18, 2, 2, C('--color-gold'));
    const glass = night ? C('--color-gold') : C('--color-sky-day');
    for (const wx of [14, w - 28]) {
      px(wx - 1, wallY + 7, 12, 10, R('wood', 0));
      px(wx, wallY + 8, 10, 8, glass);
      px(wx + 4, wallY + 8, 1, 8, R('wood', 0));
      px(wx, wallY + 11, 10, 1, R('wood', 0));
      px(wx - 2, wallY + 17, 14, 3, R('wood', 0));
      px(wx - 1, wallY + 16, 4, 2, seasonal.bloom);
      px(wx + 7, wallY + 16, 4, 2, seasonal.bloom);
    }
  }

  function drawStall(px, ctx, st, b, seasonal, seasonName) {
    const w = b.w, h = b.h;
    softShadow(px, 3, h - 7, w - 6, alphaOf(ink, 0.2));
    // Counter, support posts and plank texture.
    px(5, h - 24, w - 10, 18, R('wood', 0));
    px(7, h - 22, w - 14, 14, R('wood', 2));
    for (let i = 0; i < 4; i++) px(8, h - 20 + i * 3, w - 16, 1, alphaOf(R('wood', 4), 0.55));
    px(5, 12, 4, h - 16, R('wood', 0));
    px(w - 9, 12, 4, h - 16, R('wood', 0));
    px(6, 12, 2, h - 18, R('wood', 3));
    px(w - 8, 12, 1, h - 18, R('wood', 3));
    // Striped awning with scalloped edge and a hanging MARKET board.
    for (let i = 0; i < 9; i++) {
      const stripe = i % 2 ? C('--color-cream') : R('roof', 2);
      px(3 + i * ((w - 6) / 9), 8, Math.ceil((w - 6) / 9), 11, stripe);
      px(3 + i * ((w - 6) / 9), 18, Math.ceil((w - 6) / 9), 2, R('roof', 0));
      px(5 + i * ((w - 6) / 9), 20, Math.ceil((w - 6) / 9) - 4, 2, stripe);
    }
    px(2, 6, w - 4, 3, R('wood', 0));
    px(4, 6, w - 8, 1, R('wood', 4));
    px(w / 2 - 20, 2, 40, 9, R('wood', 0));
    px(w / 2 - 18, 3, 36, 7, C('--color-cream'));
    const glyphs = {
      M: ['101', '111', '111', '101', '101'],
      A: ['010', '101', '111', '101', '101'],
      R: ['110', '101', '110', '101', '101'],
      K: ['101', '110', '100', '110', '101'],
      E: ['111', '100', '110', '100', '111'],
      T: ['111', '010', '010', '010', '010']
    };
    const word = 'MARKET';
    const letterStart = Math.floor(w / 2) - 12;
    for (let i = 0; i < word.length; i++) {
      const rows = glyphs[word[i]];
      for (let row = 0; row < rows.length; row++) {
        for (let col = 0; col < rows[row].length; col++) {
          if (rows[row][col] === '1') px(letterStart + i * 4 + col, 4 + row, 1, 1, ink);
        }
      }
    }

    // Crates of produce: distinct shapes and colors, no image assets.
    const crate = (x, y, color, accent) => {
      px(x, y, 13, 10, R('wood', 0));
      px(x + 1, y + 1, 11, 8, R('wood', 3));
      px(x + 2, y - 2, 3, 3, color);
      px(x + 6, y - 3, 3, 4, color);
      px(x + 9, y - 1, 3, 2, color);
      px(x + 2, y - 2, 1, 1, accent);
      px(x + 7, y - 2, 1, 1, accent);
    };
    crate(9, h - 26, C('--color-gold'), C('--color-white'));
    crate(25, h - 26, R('roof', 2), C('--color-white'));
    crate(41, h - 26, seasonal.leaf, C('--color-white'));
    // Hanging scale and a folded cloth.
    px(w - 20, 22, 2, 8, R('stone', 1));
    px(w - 24, 29, 10, 2, R('stone', 1));
    px(w - 26, 31, 4, 3, R('stone', 3));
    px(w - 18, 31, 4, 3, R('stone', 3));
    px(8, h - 9, 16, 4, C('--color-cream'));
    px(10, h - 10, 12, 2, seasonal.bloom);
  }

  function drawBin(px, b, seasonal, seasonName) {
    const w = b.w, h = b.h;
    softShadow(px, 2, h - 5, w - 4, alphaOf(ink, 0.18));
    px(4, 7, 16, 13, R('wood', 0));
    px(5, 8, 14, 11, R('wood', 2));
    for (let i = 0; i < 4; i++) {
      px(5, 9 + i * 3, 14, 1, R('wood', 1));
      px(6, 10 + i * 3, 12, 1, R('wood', 4));
    }
    px(3, 5, 18, 4, R('wood', 0));
    px(4, 5, 16, 2, R('wood', 4));
    px(6, 2, 4, 4, seasonal.leaf);
    px(12, 1, 5, 5, R('foliage', 1));
    px(13, 2, 3, 2, seasonal.bloom);
    px(8, 4, 3, 2, R('soil', 2));
    // Little trowel leaning against the slats.
    px(20, 8, 1, 10, R('wood', 1));
    px(19, 17, 3, 3, R('stone', 2));
    if (seasonName === 'Winter') px(5, 4, 14, 1, C('--color-white'));
  }

  // Phase 18: chicken coop — a raised plank hut with a round door, ramp and
  // a straw nesting box. Original procedural art, same palette as the stall.
  function drawCoop(px, st, b, seasonal, seasonName) {
    const w = b.w, h = b.h;
    softShadow(px, 4, h - 8, w - 8, alphaOf(ink, 0.2));
    // Short legs raising the coop off the damp ground.
    px(8, h - 12, 4, 8, R('wood', 0));
    px(w - 12, h - 12, 4, 8, R('wood', 0));
    // Plank body.
    px(4, 18, w - 8, h - 32, R('wood', 0));
    px(6, 20, w - 12, h - 36, R('wood', 2));
    for (let i = 0; i < 5; i++) px(7, 22 + i * 3, w - 14, 1, alphaOf(R('wood', 4), 0.55));
    px(6, 20, w - 12, 1, R('wood', 3));
    // Slab roof with a gentle peak and eave shadow.
    px(2, 10, w - 4, 9, R('roof', 0));
    px(4, 8, w - 8, 4, R('roof', 0));
    px(6, 6, w - 12, 3, R('roof', 2));
    px(4, 17, w - 8, 2, alphaOf(ink, 0.28));
    // Round entry hole + straw ramp.
    const cx = Math.floor(w / 2);
    px(cx - 5, 26, 10, 10, R('wood', 0));
    px(cx - 4, 27, 8, 8, R('soil', 4));
    px(cx - 3, 28, 6, 6, alphaOf(ink, 0.55));
    px(cx - 4, 36, 8, 3, R('wood', 1));
    px(cx - 3, 37, 6, 1, R('wood', 3));
    // Nesting box bumping out the right side, straw peeking out.
    px(w - 14, 30, 12, 10, R('wood', 0));
    px(w - 13, 31, 10, 8, R('wood', 3));
    px(w - 12, 32, 8, 3, C('--color-hay'));
    px(w - 11, 33, 2, 1, C('--color-white'));
    // Little perch on the left + seasonal snow.
    px(6, 34, 8, 2, R('wood', 1));
    px(7, 36, 1, 3, R('wood', 0));
    if (seasonName === 'Winter') {
      px(6, 5, w - 12, 2, C('--color-white'));
      px(4, 8, w - 8, 1, C('--color-white'));
    }
  }

  // Phase 18: barn — gambrel roof, X-braced double door, loft hay window.
  function drawBarn(px, st, b, seasonal, seasonName) {
    const w = b.w, h = b.h;
    softShadow(px, 4, h - 8, w - 8, alphaOf(ink, 0.22));
    // Stone footing.
    px(4, h - 12, w - 8, 8, R('stone', 0));
    px(6, h - 11, w - 12, 5, R('stone', 2));
    // Tall plank walls.
    px(4, 24, w - 8, h - 36, R('wood', 0));
    px(6, 26, w - 12, h - 40, R('wood', 2));
    for (let i = 0; i < 7; i++) px(8 + i * ((w - 16) / 7), 27, 1, h - 42, alphaOf(R('wood', 4), 0.5));
    px(6, 26, w - 12, 1, R('wood', 3));
    // Gambrel roof: two slopes each side.
    px(2, 14, w - 4, 11, R('roof', 0));
    px(6, 8, w - 12, 7, R('roof', 0));
    px(10, 4, w - 20, 5, R('roof', 2));
    px(4, 23, w - 8, 2, alphaOf(ink, 0.3));
    px(8, 9, w - 16, 2, R('roof', 2));
    // Double door with X brace.
    const dw = Math.min(30, w - 24);
    const dx = Math.floor((w - dw) / 2);
    px(dx, h - 40, dw, 28, R('wood', 0));
    px(dx + 2, h - 38, dw - 4, 24, R('wood', 1));
    px(dx + Math.floor(dw / 2) - 1, h - 38, 2, 24, R('wood', 0));
    for (let i = 0; i < dw - 6; i++) {
      px(dx + 3 + i, h - 37 + i, 1, 1, R('wood', 0));
      px(dx + dw - 4 - i, h - 37 + i, 1, 1, R('wood', 0));
    }
    px(dx + 3, h - 15, dw - 6, 1, R('wood', 0));
    // Loft opening with a bale of hay.
    px(Math.floor(w / 2) - 7, 30, 14, 10, R('wood', 0));
    px(Math.floor(w / 2) - 6, 31, 12, 8, alphaOf(ink, 0.6));
    px(Math.floor(w / 2) - 5, 34, 10, 5, C('--color-hay'));
    px(Math.floor(w / 2) - 4, 35, 3, 2, C('--color-white'));
    // Small hay-loft door rail + winter snow cap.
    px(Math.floor(w / 2) - 8, 40, 16, 2, R('wood', 0));
    if (seasonName === 'Winter') {
      px(10, 3, w - 20, 2, C('--color-white'));
      px(6, 8, w - 12, 1, C('--color-white'));
      px(4, 23, w - 8, 1, C('--color-white'));
    }
  }

  function drawWell(px, b, seasonal, seasonName) {
    const w = b.w, h = b.h;
    softShadow(px, 2, h - 5, w - 4, alphaOf(ink, 0.2));
    // Round stone basin, water and mortar lines.
    px(3, 14, 18, 10, R('stone', 0));
    px(4, 15, 16, 8, R('stone', 2));
    px(5, 15, 14, 2, R('stone', 4));
    px(6, 18, 12, 3, R('water', 1));
    px(7, 18, 10, 1, R('water', 4));
    for (let x = 5; x < 19; x += 5) px(x, 20, 1, 3, alphaOf(R('stone', 0), 0.6));
    // Posts, shingled roof, crank and bucket.
    px(3, 4, 3, 12, R('wood', 0));
    px(18, 4, 3, 12, R('wood', 0));
    px(4, 4, 1, 11, R('wood', 3));
    px(19, 4, 1, 11, R('wood', 3));
    for (let i = 0; i < 3; i++) {
      px(1 + i * 3, 8 - i * 3, 22 - i * 6, 4, R('roof', 0));
      px(2 + i * 3, 8 - i * 3, 20 - i * 6, 2, R('roof', 2));
    }
    px(6, 8, 12, 2, R('wood', 1));
    px(11, 8, 1, 8, R('wood', 4));
    px(9, 15, 6, 5, R('wood', 0));
    px(10, 16, 4, 3, R('wood', 3));
    px(20, 10, 2, 5, R('stone', 1));
    px(18, 12, 3, 2, R('stone', 3));
    if (seasonName === 'Winter') px(3, 1, 18, 1, C('--color-white'));
  }

  function structure(st, seasonName = 'Spring', night = false) {
    const b = boundsFor(st);
    const seasonal = seasonPalette(seasonName, C);
    const key = `structure|${st.id}|${seasonName}|${night ? 1 : 0}`;
    const canvas = cache.get(key, b.w, b.h, (px, outline, ctx) => {
      if (st.id === 'house') drawFarmhouse(px, ctx, st, b, seasonal, night, seasonName);
      else if (st.id === 'house2' || st.id === 'house3') drawCottage(px, st, b, seasonal, night, seasonName);
      else if (st.id === 'stall') drawStall(px, ctx, st, b, seasonal, seasonName);
      else if (st.id === 'bin') drawBin(px, b, seasonal, seasonName);
      else if (st.id === 'well') drawWell(px, b, seasonal, seasonName);
      else if (st.id === 'coop') drawCoop(px, st, b, seasonal, seasonName);
      else if (st.id === 'barn') drawBarn(px, st, b, seasonal, seasonName);
      else { px(2, b.h - TILE, b.w - 4, TILE, R('wood', 0)); }
    });
    return { canvas, ...b };
  }

  function windowRects(st) {
    const b = boundsFor(st);
    const bx = st.x * TILE + b.ox, by = st.y * TILE + b.oy;
    if (st.id === 'house') {
      return [20, b.w - 38].map((x) => ({ x: bx + x + 1, y: by + 47, w: 16, h: 12, kind: 'window' }));
    }
    if (st.id === 'house2' || st.id === 'house3') {
      return [14, b.w - 28].map((x) => ({ x: bx + x, y: by + (st.id === 'house2' ? 36 : 34), w: 10, h: 8, kind: 'window' }));
    }
    return [];
  }

  function porchLanterns(st) {
    const b = boundsFor(st);
    if (st.id !== 'house') return [];
    const bx = st.x * TILE + b.ox, by = st.y * TILE + b.oy;
    return [b.w / 2 - 22, b.w / 2 + 18].map((x) => ({ x: bx + x + 1, y: by + 87, w: 2, h: 5, kind: 'lantern' }));
  }

  function prop(kind, variant = 0, seasonName = 'Spring') {
    const seasonal = seasonPalette(seasonName, C);
    const dims = kind === 'lantern' ? [12, 20] : kind === 'signpost' ? [18, 20] : kind === 'barrel' ? [14, 16] : [16, 16];
    const key = `prop|${kind}|${variant % 3}|${seasonName}`;
    return cache.get(key, dims[0], dims[1], (px) => {
      if (kind === 'fenceV') {
        // A sturdy center post with short side rails reads as a fence corner
        // segment, not a ladder of repeated rungs.
        softShadow(px, 1, 14, 14, alphaOf(ink, 0.12));
        px(6, 2, 4, 13, R('wood', 0));
        px(7, 3, 2, 11, R('wood', 3));
        for (const y of [5, 10]) {
          px(1, y, 6, 2, R('wood', 0)); px(10, y, 5, 2, R('wood', 0));
          px(1, y, 5, 1, R('wood', 4)); px(10, y, 4, 1, R('wood', 3));
        }
        px(6, 2, 4, 1, R('wood', 4));
        if (seasonName === 'Winter') { px(1, 5, 5, 1, C('--color-white')); px(10, 5, 4, 1, C('--color-white')); }
      } else if (kind === 'fence') {
        softShadow(px, 1, 14, 14, alphaOf(ink, 0.12));
        if (variant % 3 === 2) {
          px(2, 5, 2, 10, R('wood', 0)); px(12, 5, 2, 10, R('wood', 0));
          px(3, 5, 1, 9, R('wood', 3)); px(13, 5, 1, 9, R('wood', 3));
        } else {
          px(2, 4, 3, 11, R('wood', 0)); px(11, 4, 3, 11, R('wood', 0));
          px(3, 4, 1, 10, R('wood', 3)); px(12, 4, 1, 10, R('wood', 3));
          px(2, 6, 12, 2, R('wood', 1)); px(2, 10, 12, 2, R('wood', 1));
          px(3, 6, 10, 1, R('wood', 4)); px(3, 10, 10, 1, R('wood', 3));
          if (variant % 3 === 1) px(7, 3, 2, 12, R('wood', 0));
        }
        if (seasonName === 'Winter') { px(2, 3, 12, 1, C('--color-white')); px(2, 7, 12, 1, C('--color-white')); }
      } else if (kind === 'lantern') {
        softShadow(px, 2, 18, 8, alphaOf(ink, 0.16));
        px(5, 7, 2, 11, R('wood', 0)); px(5, 7, 1, 10, R('wood', 3));
        px(3, 3, 6, 7, R('stone', 0)); px(4, 4, 4, 5, C('--color-gold'));
        px(4, 4, 2, 2, C('--color-white')); px(3, 2, 6, 2, R('wood', 0));
        px(2, 1, 8, 1, R('wood', 3)); px(4, 10, 4, 2, R('stone', 1));
      } else if (kind === 'barrel') {
        softShadow(px, 1, 14, 12, alphaOf(ink, 0.16));
        px(2, 3, 10, 12, R('wood', 0)); px(3, 4, 8, 10, R('wood', 2));
        px(3, 4, 2, 10, R('wood', 4)); px(10, 4, 1, 10, R('wood', 1));
        px(2, 5, 10, 2, R('stone', 1)); px(2, 11, 10, 2, R('stone', 1));
        px(3, 2, 8, 2, R('wood', 4)); px(4, 1, 6, 1, R('wood', 3));
      } else {
        softShadow(px, 3, 18, 12, alphaOf(ink, 0.14));
        px(7, 5, 2, 13, R('wood', 0)); px(7, 5, 1, 12, R('wood', 3));
        px(1, 3, 15, 6, R('wood', 0)); px(2, 4, 13, 4, R('wood', 4));
        px(13, 5, 3, 2, R('wood', 4)); px(3, 5, 3, 1, R('wood', 1));
        px(3, 7, 5, 1, R('wood', 1)); px(4, 11, 3, 2, seasonal.leaf);
      }
    });
  }

  return {
    structure, windowRects, porchLanterns, prop, boundsFor, cache,
    get size() { return cache.size; }
  };
}
