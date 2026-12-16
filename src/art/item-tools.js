// Raster poses made from the SAME 32px inventory icon pixels. Nearest-neighbour
// inverse mapping keeps whole art pixels and an invariant grip at (32,32).
import {createCanvas} from './surface.js';
const VECTORS={down:[[3,-7],[0,-9],[1,8],[4,3]],up:[[3,-6],[0,-9],[0,-8],[3,-3]],left:[[-5,-6],[-1,-9],[-8,2],[-4,-1]],right:[[5,-6],[1,-9],[8,2],[4,-1]]};
export const ITEM_TOOL_GRIP={x:32,y:32};
export function createItemToolArt(items){
 const cache=new Map(),pixels=new WeakMap();
 function pose(id,tool,dir='down',phase=0){
  const key=`${id}|${dir}|${phase}`;if(cache.has(key))return cache.get(key);
  const source=items.icon(id);if(!source)return null;
  const t=String(tool||'');
  const packet=t==='seed'||t.startsWith('seed:')||t==='fertilizer'||t.startsWith('fertilizer:')||t==='sprinkler'||t.startsWith('sprinkler:')||t==='energyDrink',can=t==='wateringCan';
  const grip=packet?[16,6]:can?[14,4]:[10,22];
  const v=(VECTORS[dir]||VECTORS.down)[phase];
  const angle=packet?0:can?(dir==='up'?-Math.PI/2:(dir==='left'?-.18:.18)*(phase===2?2:1)):Math.atan2(v[1],v[0])-Math.atan2(-16,10);
  const cos=Math.cos(angle),sin=Math.sin(angle),canvas=createCanvas(64,64),ctx=canvas.getContext('2d');
  const sc=source.getContext('2d'),fast=typeof sc.getImageData==='function';
  if(fast&&!pixels.has(source))pixels.set(source,sc.getImageData(0,0,32,32).data);
  const input=fast?pixels.get(source):null,output=fast?ctx.createImageData(64,64):null;
  for(let y=0;y<64;y++)for(let x=0;x<64;x++){
   const dx=x-32,dy=y-32;
   const localX=cos*dx+sin*dy;
   const sx=Math.round((can&&dir==='left'?-localX:localX)+grip[0]),sy=Math.round(-sin*dx+cos*dy+grip[1]);
   if(sx<0||sy<0||sx>=32||sy>=32)continue;
   if(fast){const i=(sy*32+sx)*4,o=(y*64+x)*4;for(let c=0;c<4;c++)output.data[o+c]=input[i+c];}
   else ctx.drawImage(source,sx,sy,1,1,x,y,1,1);
  }
  if(fast)ctx.putImageData(output,0,0);
  cache.set(key,canvas);if(cache.size>128)cache.delete(cache.keys().next().value);return canvas;
 }
 return {pose,cache};
}
