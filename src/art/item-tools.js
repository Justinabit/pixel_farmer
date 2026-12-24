// Raster poses made from the SAME 32px inventory icon pixels. Nearest-neighbour
// inverse mapping keeps whole art pixels and an invariant grip at (32,32).
import {createCanvas} from './surface.js';
import {ramp,OUTLINE_TOKEN} from './palette.js';
import {toolBodyPose} from './farmer-tools.js';
const VECTORS={down:[[3,-7],[0,-9],[1,8],[4,3]],up:[[3,-6],[0,-9],[0,-8],[3,-3]],left:[[-5,-6],[-1,-9],[-8,2],[-4,-1]],right:[[5,-6],[1,-9],[8,2],[4,-1]]};
export const ITEM_TOOL_GRIP={x:32,y:32};
// Shovel icon landmarks. The handle end of its D-loop is swapped for a short
// crossbar (the loop reads as a black blob at world size), and the tier pips in
// the corner are left off the tool in the farmer's hands.
// `carry` is how it rides while walking: at 45 degrees, clear of the face.
const SPADE={hold:[10,22],grip:[7,25],bar:[9,23],hidden:(x,y)=>x-y<-14||(x>=19&&y>=23),
 carry:{down:[6,-6],up:[6,-6],left:[-7,-6],right:[7,-6]}};
export function createItemToolArt(items,C){
 const cache=new Map(),pixels=new WeakMap();
 function remember(key,canvas){cache.set(key,canvas);if(cache.size>128)cache.delete(cache.keys().next().value);return canvas;}
 // Rotate `source` by `angle` around `grip` into a 64x64 canvas. `keep` drops
 // source pixels (sx,sy) or output rows (dy, relative to the grip).
 function raster(source,grip,angle,mirror=false,keep=null){
  const cos=Math.cos(angle),sin=Math.sin(angle),canvas=createCanvas(64,64),ctx=canvas.getContext('2d');
  const sc=source.getContext('2d'),fast=typeof sc.getImageData==='function';
  if(fast&&!pixels.has(source))pixels.set(source,sc.getImageData(0,0,32,32).data);
  const input=fast?pixels.get(source):null,output=fast?ctx.createImageData(64,64):null;
  for(let y=0;y<64;y++)for(let x=0;x<64;x++){
   const dx=x-32,dy=y-32;
   const localX=cos*dx+sin*dy;
   const sx=Math.round((mirror?-localX:localX)+grip[0]),sy=Math.round(-sin*dx+cos*dy+grip[1]);
   if(sx<0||sy<0||sx>=32||sy>=32||(keep&&!keep(sx,sy,dy)))continue;
   if(fast){const i=(sy*32+sx)*4,o=(y*64+x)*4;for(let c=0;c<4;c++)output.data[o+c]=input[i+c];}
   else ctx.drawImage(source,sx,sy,1,1,x,y,1,1);
  }
  if(fast)ctx.putImageData(output,0,0);
  return canvas;
 }
 // The Shovel held at `grip` (icon pixels), blade pointing along `axis`. `clip`
 // is the ground line relative to the grip: what lies beyond it is in the soil.
 function spade(source,grip,axis,clip=null){
  const length=Math.hypot(axis[0],axis[1]),ux=axis[0]/length,uy=axis[1]/length;
  const angle=Math.atan2(uy,ux)-Math.atan2(-1,1),cos=Math.cos(angle),sin=Math.sin(angle);
  const above=dy=>!clip||(clip.max===undefined?dy>=clip.min:dy<=clip.max);
  const canvas=raster(source,grip,angle,false,(sx,sy,dy)=>!SPADE.hidden(sx,sy)&&above(dy));
  const ctx=canvas.getContext('2d');
  const fill=(x,y,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,1,1);};
  // Crossbar at the handle end, turned with the shaft and outlined.
  const bx=SPADE.bar[0]-grip[0],by=SPADE.bar[1]-grip[1];
  const cx=32+cos*bx-sin*by,cy=32+sin*bx+cos*by,bar=new Map();
  for(let i=-3;i<=3;i++)for(const d of [0,1]){
   const x=Math.round(cx-uy*i+ux*d),y=Math.round(cy+ux*i+uy*d);
   bar.set(`${x},${y}`,[x,y,d]);
  }
  for(const [x,y] of bar.values())for(const [ax,ay] of [[1,0],[-1,0],[0,1],[0,-1]]){
   if(!bar.has(`${x+ax},${y+ay}`))fill(x+ax,y+ay,C(OUTLINE_TOKEN));
  }
  for(const [x,y,d] of bar.values())fill(x,y,ramp(C,'wood',d?2:3));
  // A mouth of loose soil where the blade goes into the ground.
  if(clip){
   const edge=32+(clip.max??clip.min),deeper=clip.max===undefined?-1:1;
   // Blade half-width plus a little spoil on each side of the entry point.
   const mid=Math.round(32+ux*(edge-32)/uy);
   for(let x=mid-5;x<=mid+5;x++){
    fill(x,edge+deeper,ramp(C,'soil',1));
    if(x>mid-5&&x<mid+5)fill(x,edge,ramp(C,'soil',x%3?3:4));
   }
  }
  return canvas;
 }
 function pose(id,tool,dir='down',phase=0){
  const key=`${id}|${dir}|${phase}`;if(cache.has(key))return cache.get(key);
  const source=items.icon(id);if(!source)return null;
  const t=String(tool||'');
  const v=(VECTORS[dir]||VECTORS.down)[phase];
  if(t==='shovel')return remember(key,spade(source,SPADE.hold,SPADE.carry[dir]||SPADE.carry.down));
  const packet=t==='seed'||t.startsWith('seed:')||t==='fertilizer'||t.startsWith('fertilizer:')||t==='sprinkler'||t.startsWith('sprinkler:')||t==='energyDrink',can=t==='wateringCan';
  const grip=packet?[16,6]:can?[14,4]:[10,22];
  const angle=packet?0:can?(dir==='up'?-Math.PI/2:(dir==='left'?-.18:.18)*(phase===2?2:1)):Math.atan2(v[1],v[0])-Math.atan2(-16,10);
  return remember(key,raster(source,grip,angle,can&&dir==='left'));
 }
 /** The Shovel during its foot press: held by the crossbar, blade to the soil. */
 function dig(id,dir='down',phase=0){
  const key=`dig|${id}|${dir}|${phase}`;if(cache.has(key))return cache.get(key);
  const source=items.icon(id);if(!source)return null;
  const {hand,axis,clip}=toolBodyPose('shovel',dir,phase);
  const ground=clip&&(clip.max===undefined?{min:clip.min-hand.y}:{max:clip.max-hand.y});
  return remember(key,spade(source,SPADE.grip,[axis.x,axis.y],ground));
 }
 return {pose,dig,cache};
}
