// Original 16x32 village art. The exact same pixel authoring generates the
// optional PNG sheets and the image-free fallback. No imported/reference art.
import { createSpriteCache } from './surface.js';
import { ramp, OUTLINE_TOKEN } from './palette.js';
import { frameRect, loadFarmerSheet } from './sheets.js';

export const NPC_IDS = Object.freeze(['mara', 'fen', 'pip']);
export const NPC_LAYOUT = Object.freeze({ width:64, height:128, frameW:16, frameH:32, cols:4, rows:4 });
export function npcLayout(id) {
  return { ...NPC_LAYOUT, src:`./assets/sprites/npc_${id}.png` };
}
export function loadNpcSheets(options = {}) {
  return Promise.all(NPC_IDS.map(async id => [id, await loadFarmerSheet({ ...options, layout:npcLayout(id) })]))
    .then(entries => Object.fromEntries(entries));
}
export function npcFrame(npc, reduced = false) {
  const seconds = Number.isFinite(npc.walk) ? Math.max(0, npc.walk) : 0;
  const col = reduced || !npc.moving ? 0 : Math.floor(seconds * 8) % 4;
  return frameRect(npc.dir, col, NPC_LAYOUT);
}
export function createNpcArt(data, theme, C) {
  const cache = createSpriteCache(256), ink=C(OUTLINE_TOKEN);
  const R=(m,i)=>ramp(C,m,i);
  function sprite(id, dir='down', column=0, idle=0, reduced=false) {
    const profile=data.npcs.find(n=>n.id===id) || data.npcs[0];
    const f=reduced ? 0 : Math.max(0,Math.min(3,Math.floor(column)));
    const breath=!reduced && idle ? -1 : 0;
    return cache.get(`npc|${profile.id}|${dir}|${f}|${breath}`,16,32,px=>{
      const baker=profile.id==='mara', elder=profile.id==='fen', kid=profile.id==='pip';
      const side=dir==='left'||dir==='right', back=dir==='up', left=dir==='left';
      const bounce=[0,-1,0,-1][f]+breath, top=(kid?8:4)+bounce;
      const skin=C('--color-cream'), skinShadow=R('wood',3), white=C('--color-white');
      const hair=C(profile.palette.hair), shirt=C(profile.palette.shirt), hat=C(profile.palette.hat);
      const clothDark=baker?R('roof',0):elder?R('water',0):R('foliage',0);
      const clothLight=baker?R('roof',4):elder?R('water',4):R('foliage',4);
      // Independent opposing leg/boot poses. Every frame remains transparent
      // at the margins; the grounded boot always finishes on baseline y=30.
      const liftL=[0,2,1,0][f], liftR=[0,0,0,2][f];
      const spread=[0,1,0,-1][f];
      const leg=(x,lift,light)=>{
        px(x,25-lift,3,5,ink);px(x+1,25-lift,1,4,kid?skin:R('wood',2));
        px(x-1,29-lift,4,2,ink);px(x,29-lift,2,1,R('wood',light?3:1));
      };
      leg((side?6:4)+spread,liftL,true);leg((side?8:9)-spread,liftR,false);
      // Sleeve/hand swing sits behind the tunic. Front and rear arms trade
      // depth in profile; the shaded right sleeve is consistently unlit.
      const arm=[0,1,0,-1][f], bodyY=top+(kid?10:11), bodyH=26-bodyY;
      const sleeve=(x,offset,light)=>{
        px(x,bodyY+offset+1,3,7,ink);px(x+1,bodyY+offset+1,1,4,light?shirt:clothDark);
        px(x+1,bodyY+offset+5,1,2,skin);
      };
      sleeve(side?4:2,arm,true);sleeve(side?10:11,-arm,false);
      px(side?5:3,bodyY,side?7:10,bodyH,ink);
      px(side?6:4,bodyY+1,side?5:8,bodyH-2,shirt);
      px(side?6:4,bodyY+1,2,bodyH-3,clothLight);
      px(side?10:11,bodyY+2,1,bodyH-3,clothDark);
      // Identity-specific clothing, visible from front, back and profile.
      if(baker){
        if(!back){
          px(side?7:5,bodyY+3,side?3:6,bodyH-4,white);
          px(side?7:5,bodyY+3,1,bodyH-4,C('--color-cream'));
          px(side?8:6,bodyY+6,side?2:4,2,R('stone',3));
          px(side?8:7,bodyY+6,2,1,white);
        }else{
          px(5,bodyY+2,1,5,white);px(10,bodyY+2,1,5,white);
          px(4,bodyY+7,8,1,white);px(7,bodyY+8,2,2,white);
        }
        // A crusted bread roll, carried outside the apron.
        const bx=left?2:11, by=bodyY+6-arm;
        px(bx-1,by,4,3,ink);px(bx,by-1,2,4,R('wood',3));
        px(bx,by,1,1,C('--color-hay'));px(bx+1,by+2,1,1,R('wood',1));
      }else if(elder){
        px(side?8:7,bodyY+3,1,bodyH-3,clothDark);
        for(let y=bodyY+4;y<25;y+=3)px(side?8:7,y,1,1,C('--color-gold'));
        px(side?6:4,23,side?5:8,2,R('water',1));
        // Curved walking stick in the far hand, never touching collision.
        const sx=left?1:14;
        px(sx,22-arm,1,9+arm,ink);px(sx,22-arm,1,1,R('wood',4));
        px(left?sx:sx-1,21-arm,2,1,R('wood',1));
      }else{
        px(side?9:10,bodyY+1,1,bodyH-2,R('wood',0));
        px(side?9:10,bodyY+5,3,4,R('wood',0));
        px(side?9:10,bodyY+5,2,3,R('wood',3));
        px(side?9:10,bodyY+6,1,1,C('--color-gold'));
        px(side?6:4,25,side?5:8,1,R('wood',0));
      }
      // Head: lit left cheek and dark hair mass; no mirrored light direction.
      const hx=side?(left?4:5):4;
      px(hx,top+4,8,8,ink);px(hx+1,top+4,6,7,hair);
      if(!back){
        px(hx+(left?0:1),top+6,side?6:6,5,skin);
        px(hx+(left?4:6),top+8,1,3,skinShadow);
        if(side){
          const eye=left?hx+1:hx+5,nose=left?hx-1:hx+7;
          px(eye,top+7,1,1,ink);px(nose,top+8,1,2,skin);
          px(left?hx+5:hx,top+5,2,5,hair);
        }else{
          px(hx+2,top+7,1,1,ink);px(hx+5,top+7,1,1,ink);
          px(hx+3,top+10,2,1,elder?white:R('roof',1));
        }
        if(elder){
          px(hx+1,top+10,6,3,R('stone',3));px(hx+2,top+10,4,3,white);
          px(hx+3,top+13,2,1,white);
          px(hx+1,top+6,2,1,white);if(!side)px(hx+5,top+6,2,1,white);
        }
        if(baker){px(left?hx+5:hx,top+8,2,4,hair);px(hx+1,top+4,4,1,R('wood',2));}
        if(kid){px(hx+1,top+5,2,2,hair);px(hx+4,top+5,2,1,hair);}
      }else{
        px(hx+1,top+6,2,4,elder?white:hair);px(hx+5,top+6,1,4,hair);
        if(baker){px(6,top+10,4,3,ink);px(7,top+10,2,2,hair);}
      }
      if(baker){
        // Soft baker's cap, not the player's cap: scalloped cream crown.
        px(3,top,10,5,ink);px(4,top-1,3,1,ink);px(9,top-1,3,1,ink);
        px(4,top,8,4,hat);px(5,top,5,1,white);px(4,top+4,8,2,R('stone',3));
        px(4,top+4,7,1,white);px(10,top+1,1,2,C('--color-cream'));
      }else if(elder){
        // Broad brown gardening hat with a teal hatband.
        px(4,top,8,4,ink);px(5,top,6,3,hat);px(5,top,4,1,R('wood',4));
        px(4,top+3,8,1,shirt);px(1,top+4,14,2,ink);px(2,top+4,11,1,R('wood',3));
      }else{
        px(4,top,8,4,ink);px(5,top,6,3,hat);px(5,top,3,1,R('water',4));
        px(left?2:back?5:9,top+3,5,2,ink);px(left?2:back?5:9,top+3,4,1,R('water',2));
        if(!back)px(hx+1,top+5,2,1,C('--color-hay'));
      }
    });
  }
  return { sprite, cache };
}
