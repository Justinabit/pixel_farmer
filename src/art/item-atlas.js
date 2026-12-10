import {itemCatalog,ITEM_COLS} from './items.js';
import {loadFarmerSheet} from './sheets.js';
// Validate every rect against the known catalog; a stale JSON or wrong PNG
// must not silently display the wrong item. Always settle into a usable fallback.
export function validateItemMapping(data,map){
 const entries=itemCatalog(data),height=Math.ceil(entries.length/ITEM_COLS)*32;
 return map?.width===256&&map.height===height&&map.frameWidth===32&&map.frameHeight===32&&
  entries.every(e=>{const r=map.items?.[e.id];return r&&r.x===e.x&&r.y===e.y&&r.w===32&&r.h===32});
}
export async function loadItemAtlas(data,{fetcher=globalThis.fetch,createImage,warn=console.warn,timeoutMs=4000}={}){
 let timer;
 try{
  const map=await Promise.race([fetcher('./assets/sprites/items.json').then(response=>{if(!response.ok)throw new Error('mapping unavailable');return response.json()}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('mapping timed out')),timeoutMs)})]);
  if(!validateItemMapping(data,map))throw new Error('invalid mapping');
  const sheet=await loadFarmerSheet({layout:{src:'./assets/sprites/items.png',width:map.width,height:map.height,frameW:32,frameH:32,cols:8,rows:map.height/32},createImage,warn,timeoutMs});
  return {...sheet,map};
 }catch(error){warn(`[PixelFarmer] Item atlas ${error.message}; using CSS and procedural item fallbacks.`);return {ready:false,image:null,map:null};}
 finally{clearTimeout(timer);}
}
