// Original transparent 32px item vocabulary. Catalog order is the atlas order;
// namespaced IDs distinguish seeds/crops and upgrades without save-format edits.
import {createSpriteCache} from './surface.js';
import {ramp,OUTLINE_TOKEN} from './palette.js';
import {createItemSampleArt} from './item-samples.js';
import {createPhase20Art} from './phase20-items.js';
export const ITEM_SIZE=32, ITEM_COLS=8;
// Upgrade lines added after the atlas shipped are listed at the very end, so
// every earlier icon keeps its atlas rectangle.
const APPENDED_UPGRADES=new Set(['scythe','shovel']);
export function itemCatalog(data){
 const entries=[];const add=(id,name,kind,extra={})=>entries.push({id,name,kind,...extra});
 const addUpgrades=(appended)=>{
  for(const [tool,list]of Object.entries(data.items.toolUpgrades)){
   if(APPENDED_UPGRADES.has(tool)!==appended)continue;
   for(const [i,up]of list.entries())add(`upgrade:${tool}:${i+1}`,up.name,'upgrade',{tool,tier:i+1});
  }
 };
 for(const tool of data.config.hotbar)add(tool,data.items.toolLabels[tool],'tool',{tool});
 addUpgrades(false);
 add('compostUpgrade',data.items.compostUpgrade.name,'upgrade');
 for(const crop of data.crops){add(`seed:${crop.id}`,`${crop.name} seeds`,'seed',{crop});add(`crop:${crop.id}`,crop.name,'crop',{crop});}
 for(const [tier,f]of Object.entries(data.items.fertilizers))add(`fertilizer:${tier}`,f.name,'fertilizer',{tier});
 for(const [id,r]of Object.entries(data.items.resources))add(id,r.name,'resource');
 add('energyDrink',data.items.energyDrink.name,'drink');
 add('sprinkler',data.items.sprinklers?.basic?.name||data.items.sprinkler.name,'placeable',{tier:'basic'});
 for(const tierId of (data.items.sprinklerOrder||[])){
  if(tierId==='basic')continue;
  const sp=data.items.sprinklers?.[tierId];
  if(sp)add(`sprinkler:${tierId}`,sp.name,'placeable',{tier:tierId});
 }
 for(const rod of(data.fishing?.rods||[]))add(`rod:${rod.id}`,rod.name,'rod',{rod});
 for(const bait of(data.fishing?.baits||[]))add(`bait:${bait.id}`,bait.name,'bait',{bait});
 for(const fish of(data.fishing?.fish||[]))add(`fish:${fish.id}`,fish.name,'fish',{fish});
 // Animal products retain their logical IDs; appending them preserves every
 // existing atlas rectangle and fills the two remaining cells of the tenth row.
 for(const animal of(data.animals?.animals||[])){
  const product=animal.product;
  if(product?.id&&product.name)add(product.id,product.name,'animalGood',{animal,product});
 }
 addUpgrades(true);
 // The Shovel is bought, not part of the starting hotbar, so it is listed last too.
 if(data.items.shovel)add('shovel',data.items.toolLabels.shovel,'tool',{tool:'shovel'});
 return entries.map((e,i)=>({...e,x:i%ITEM_COLS*32,y:Math.floor(i/ITEM_COLS)*32,w:32,h:32}));
}
export function itemAlias(id){return ({'watering-can':'wateringCan','energy-drink':'energyDrink','sprinkler:basic':'sprinkler','sprinkler-basic':'sprinkler','sprinkler-improved':'sprinkler:improved','sprinkler-advanced':'sprinkler:advanced'})[id]||id;}
export function worldItemId(game,tool){
 if(!tool)return null;
 const resolved=game.resolveTool?game.resolveTool():null;
 if(tool==='seed')return `seed:${(resolved?.tool==='seed'&&resolved.seedId)||game.s.selectedSeed}`;
 if(tool==='fertilizer')return `fertilizer:${(resolved?.tool==='fertilizer'&&resolved.fertilizerTier)||game.s.selectedFertilizer}`;
 if(tool==='sprinkler'){const tier=resolved?.sprinklerTier||'basic';return tier==='basic'?'sprinkler':`sprinkler:${tier}`;}
 if(tool==='energyDrink')return 'energyDrink';
 if(tool==='rod'){const tier=resolved?.rodTier||'bamboo';return `rod:${tier}`;}
 const tier=game.s.upgrades[tool]||0;return tier?`upgrade:${tool}:${tier}`:tool;
}
export function dropItemId(data,id){return data.cropsById[id]?`crop:${id}`:id;}
export function createItemArt(data,C){
 const entries=itemCatalog(data),byId=new Map(entries.map(e=>[e.id,e]));
 const approved=createItemSampleArt(C),phase20=createPhase20Art(C),cache=createSpriteCache(128),ink=C(OUTLINE_TOKEN),R=(m,i)=>ramp(C,m,i);
 function icon(id){
  id=itemAlias(id);const e=byId.get(id);if(!e)return null;
  const sample=approved.icon(id)||phase20.icon(id);if(sample)return sample;
  return cache.get(`item|${id}`,32,32,(px,outline,ctx)=>{
   const ellipse=(x,y,rx,ry,color)=>{for(let yy=-ry;yy<=ry;yy++)for(let xx=-rx;xx<=rx;xx++)if(xx*xx/(rx*rx)+yy*yy/(ry*ry)<=1)px(x+xx,y+yy,1,1,color)};
   const line=(x0,y0,x1,y1,color,w=1)=>{const n=Math.max(Math.abs(x1-x0),Math.abs(y1-y0),1);for(let i=0;i<=n;i++)px(Math.round(x0+(x1-x0)*i/n),Math.round(y0+(y1-y0)*i/n),w,w,color)};
   // One-sided hooked blade from the top of the handle to a point. Each entry is
   // [x, spine y, cutting-edge y]; `broad` thickens it for the top tier. It stays
   // high so the held tool does not cover the farmer's face.
   const scytheBlade=(broad)=>{
    const cols=[[3,9,9],[4,8,9],[5,7,8],[6,6,8],[7,5,7],[8,5,7],[9,4,7],[10,4,7],[11,3,6],[12,3,6],[13,3,6],[14,3,6],[15,3,6],[16,3,6],[17,3,6],[18,3,7],[19,3,7],[20,4,8],[21,4,8],[22,5,8],[23,6,8]]
     .map(([x,top,edge])=>[x,top,broad&&x>=5&&x<=19?edge+1:edge]);
    for(const [x,top,edge]of cols){px(x-1,top,3,edge-top+1,ink);px(x,top-1,1,edge-top+3,ink);}
    for(const [x,top,edge]of cols){
     px(x,top,1,edge-top+1,R('stone',3));px(x,top,1,1,R('stone',2));px(x,edge,1,1,R('stone',5));
    }
    px(20,5,3,5,ink);px(21,6,1,3,R('wood',2));
   };
   // Spade head on the top end of the diagonal shaft; `broad` widens it for the top tier.
   const shovelBlade=(broad)=>{
    const w=broad?2:0;
    polygon([[14-w,12],[19-w,5],[25,2],[30,2],[30,7],[27,13+w],[20,18+w]],ink);
    polygon([[16-w,12],[20-w,7],[25,4],[28,4],[28,7],[25,12+w],[20,16+w]],R('stone',3));
    polygon([[16-w,12],[20-w,7],[25,4],[27,4],[20,11],[18,13]],R('stone',4));
    line(20,13,25,8,R('stone',2));px(25,5,2,1,C(broad?'--color-frost':'--color-stone-5'));
    px(14,14,5,5,ink);px(15,15,3,3,R('stone',2));
   };
   const polygon=(points,color)=>{for(let y=1;y<31;y++)for(let x=1;x<31;x++){
    let inside=false;for(let i=0,j=points.length-1;i<points.length;j=i++){
     const [xi,yi]=points[i],[xj,yj]=points[j];
     if((yi>y+.5)!==(yj>y+.5)&&x+.5<(xj-xi)*(y+.5-yi)/(yj-yi)+xi)inside=!inside;
    }if(inside)px(x,y,1,1,color);
   }};
   const leaf=(x,y,dx,dy)=>{line(x,y,x+dx,y+dy,ink,4);line(x+1,y,x+dx+1,y+dy,R('foliage',2),2);line(x+1,y,x+dx,y+dy,R('foliage',4));};
   const fruit=(x,y,rx,ry,body,light,shadow)=>{ellipse(x,y,rx,ry,ink);ellipse(x,y-1,rx-1,ry-1,body);ellipse(x-2,y-2,Math.max(1,rx-3),Math.max(1,ry-3),light);line(x+rx-2,y,x+rx-3,y+ry-3,shadow);};
   if(e.kind==='seed'){
    // Same folded/crimped packet family as the approved turnip sample, with
    // each crop's miniature silhouette rather than a shared generic sprout.
    px(6,3,20,26,ink);px(7,4,18,24,C('--color-cream'));px(7,4,2,23,C('--color-white'));
    px(23,8,2,19,R('stone',3));px(7,7,16,1,R('wood',3));
    for(let i=0;i<4;i++)px(9+i*3,5,1,1,R('wood',3));
    // Crop miniature is an exact integer 2:1 raster reduction, authored into
    // a 16px label; the finished packet is always displayed at native 32px.
    ctx.drawImage(icon(`crop:${e.crop.id}`),0,0,32,32,8,8,16,16);
    px(8,25,15,2,R('foliage',1));px(9,25,13,1,R('foliage',3));
    px(20,3,6,6,ink);px(20,4,4,3,R('stone',3));px(21,4,2,1,C('--color-white'));
   }else if(e.kind==='crop'){
    const c=e.crop,body=C(c.palette.fruit),light=C('--color-cream'),dark=R('wood',1);
    if(['potato','winterRoot','carrot'].includes(c.id)){
     if(c.id==='carrot'){
      leaf(16,10,-6,-6);leaf(17,10,4,-7);leaf(16,10,0,-8);
      for(let y=11;y<29;y++){const w=Math.max(1,6-Math.floor((y-11)/3));px(16-w,y,w*2+1,1,ink);if(w>1){px(17-w,y,w*2-1,1,body);px(17-w,y,1,1,C('--color-hay'));}}
      for(const y of [15,20,24])px(17,y,3-(y>20?1:0),1,R('roof',1));
     }else if(c.id==='potato'){
      fruit(15,18,11,9,body,C('--color-cream'),R('wood',2));
      for(const [x,y]of [[10,14],[19,17],[14,23]]){px(x,y,2,1,R('wood',1));px(x,y+1,1,1,R('wood',4));}
      px(18,9,3,2,R('wood',0));
     }else{
      leaf(15,10,-4,-5);leaf(17,10,4,-6);fruit(16,19,7,10,body,C('--color-white'),R('stone',2));
      px(13,15,4,1,R('stone',4));px(17,20,4,1,R('water',4));px(16,28,1,2,R('stone',4));
     }
    }else if(c.id==='strawberry'){
     for(let y=9;y<28;y++){const w=Math.max(1,10-Math.max(0,y-15));px(16-w,y,w*2+1,1,ink);if(w>1){px(17-w,y,w*2-1,1,body);px(17-w,y,Math.max(1,Math.floor(w/2)),1,C('--color-berry'));px(15+w,y,1,1,R('roof',1));}}
     for(const [x,y]of [[10,12],[16,12],[21,13],[13,17],[19,18],[16,23]])px(x,y,1,2,C('--color-hay'));
     leaf(16,10,-6,-2);leaf(16,10,6,-3);leaf(16,9,0,-5);
    }else if(['tomato','pumpkin','melon','blueberry'].includes(c.id)){
     if(c.id==='blueberry'){
      leaf(16,8,-5,-3);leaf(17,8,5,-3);
      for(const [x,y]of [[10,16],[21,16],[16,24]]){fruit(x,y,7,6,body,R('water',4),R('water',0));px(x-2,y-2,4,1,R('water',0));px(x,y-3,1,3,R('water',0));}
     }else{
      fruit(16,19,12,10,body,c.id==='tomato'?R('roof',4):c.id==='melon'?R('foliage',4):C('--color-hay'),dark);
      if(c.id==='tomato'){leaf(16,11,-5,-2);leaf(16,11,5,-3);px(15,6,2,5,R('foliage',0));}
      else{px(15,5,4,6,R('wood',0));px(16,5,2,5,R('wood',3));
       for(const x of [10,16,22]){line(x,12,x-1,24,c.id==='melon'?R('foliage',1):R('roof',2));line(x+1,13,x,23,c.id==='melon'?R('foliage',3):C('--color-orange'));}
       if(c.id==='melon')for(let y=14;y<25;y+=4)line(7,y,24,y+1,R('foliage',4));
      }
     }
    }else if(c.id==='corn'){
     ellipse(16,15,7,12,ink);ellipse(16,15,5,10,body);
     for(let y=7;y<24;y+=3)for(let x=13;x<21;x+=3){px(x,y,2,2,C('--color-hay'));px(x,y,1,1,C('--color-cream'));}
     leaf(16,27,-10,-11);leaf(17,27,9,-14);line(16,27,16,29,R('foliage',0),2);
    }else if(c.id==='emberPepper'){
     leaf(17,8,3,-4);line(16,8,19,5,R('wood',0),2);
     for(let y=9;y<28;y++){const x=13+Math.floor(Math.max(0,y-18)/2),w=y<18?8:Math.max(2,8-(y-18));px(x,y,w,2,ink);px(x+1,y,Math.max(1,w-2),1,body);if(y<21)px(x+2,y,1,1,C('--color-orange'));if(w>3)px(x+w-2,y,1,1,R('roof',1));}
    }else if(c.id==='starfruit'){
     const pts=[[16,3],[20,11],[29,12],[23,19],[25,28],[16,24],[7,28],[9,19],[3,12],[12,11]];
     polygon(pts,ink);
     polygon([[16,5],[19,12],[27,13],[22,19],[23,26],[16,22],[9,26],[10,19],[5,13],[13,12]],body);
     polygon([[16,7],[15,17],[7,13],[13,13]],C('--color-cream'));
     polygon([[16,17],[22,25],[21,19],[26,14]],R('wood',3));
     line(16,6,16,23,C('--color-hay'),2);line(7,13,14,15,C('--color-cream'));
    }else if(c.id==='moonbloom'){
     line(16,15,15,29,R('foliage',0),2);leaf(15,26,-5,-4);leaf(16,23,6,-3);
     for(const [x,y]of [[16,7],[10,12],[22,12],[12,18],[20,18]])fruit(x,y,5,6,body,C('--color-white'),R('water',2));
     ellipse(16,13,3,3,C('--color-gold'));px(15,12,2,1,C('--color-cream'));
    }else if(c.id==='frostPea'){
     leaf(10,9,4,-5);line(10,10,23,23,ink,7);line(10,10,23,23,R('foliage',2),5);
     for(const [x,y]of [[11,12],[16,18],[22,24]]){ellipse(x,y,3,3,R('foliage',0));ellipse(x,y-1,2,2,body);px(x-1,y-2,1,1,C('--color-white'));}
    }
   }else if(e.kind==='upgrade'&&e.tool){
    const copper=e.tool==='wateringCan'&&e.tier===1;
    const remap=token=>{
      if(copper&&token.startsWith('--color-water-'))return C(token.replace('water','wood'));
      return C(token);
    };
    ctx.drawImage(copper?createItemSampleArt(remap).icon(e.tool):icon(e.tool),0,0);
    if(e.tool==='hoe'&&e.tier===2){px(18,5,12,7,ink);px(19,6,10,4,R('stone',3));px(19,6,9,1,R('stone',4));}
    if(e.tool==='scythe'&&e.tier===2)scytheBlade(true);
    if(e.tool==='shovel'&&e.tier===2)shovelBlade(true);
    // Metal wraps and tier stars distinguish upgrades without obscuring tool.
    const wrap=e.tier===1?R('stone',3):C('--color-frost');
    // The Shovel's grip is where other tools are wrapped, so its band sits on the shaft.
    if(e.tool==='shovel'){line(10,18,12,20,wrap,2);px(10,18,2,1,C('--color-white'));}
    else{px(4,22,5,3,wrap);px(4,22,3,1,C('--color-white'));}
    for(let i=0;i<e.tier;i++){const x=21+i*6;px(x,24,3,5,ink);px(x-1,25,5,3,ink);px(x,25,3,3,C('--color-gold'));px(x,25,1,1,C('--color-cream'));}
   }else if(id==='shovel'){
    line(8,22,16,14,ink,4);line(9,22,17,14,R('wood',2),2);line(9,21,16,14,R('wood',4));
    // D-grip: a fork and crossbar on the low end of the shaft.
    line(3,23,8,28,ink,3);line(3,23,9,21,ink,3);line(8,28,10,23,ink,3);
    line(4,24,9,29,R('wood',3));line(4,24,10,22,R('wood',3));line(9,29,11,24,R('wood',2));
    shovelBlade(false);
   }else if(id==='scythe'){
    line(7,26,20,6,ink,4);line(8,26,21,6,R('wood',2),2);line(8,25,20,7,R('wood',4));
    scytheBlade(false);
   }else if(['pickaxe','hoe'].includes(id)){
    line(7,26,20,6,ink,4);line(8,26,21,6,R('wood',2),2);line(8,25,20,7,R('wood',4));
    if(id==='pickaxe'){
     line(10,7,20,5,ink,4);line(20,5,28,12,ink,3);line(11,7,20,6,R('stone',4),2);line(20,6,27,11,R('stone',2),2);px(17,6,3,3,R('wood',1));
    }else{
     px(17,5,11,6,ink);px(19,6,8,3,R('stone',3));px(19,6,7,1,R('stone',4));px(24,10,4,6,ink);px(25,10,2,5,R('stone',2));
    }
   }else if(id==='seed'){
    // The generic Seed Bag tool is a gathered handful, distinct from crop packets.
    polygon([[7,15],[10,12],[22,12],[25,15],[24,25],[21,29],[11,29],[8,26]],ink);
    polygon([[9,16],[11,14],[21,14],[23,16],[22,24],[20,27],[12,27],[10,25]],R('soil',3));
    px(10,15,11,2,R('wood',3));px(11,15,8,1,R('wood',4));
    ellipse(15,21,5,3,R('soil',0));
    for(const [x,y]of [[12,20],[15,19],[18,21],[14,23],[18,23]]){px(x,y,2,1,C('--color-hay'));px(x,y,1,1,C('--color-cream'));}
    line(16,14,16,8,R('foliage',0),2);line(16,11,12,8,R('foliage',0),2);line(16,10,20,7,R('foliage',0),2);
    px(10,9,3,1,R('foliage',4));px(19,7,2,1,R('foliage',4));
   }else if(id==='fertilizer'){
    // The equipped fertilizer tool is a soil scoop, not a duplicate supply sack.
    line(7,26,17,17,ink,4);line(8,25,17,18,R('wood',2),2);line(8,24,16,18,R('wood',4));
    polygon([[14,12],[19,5],[27,6],[29,10],[27,17],[22,20],[16,17]],ink);
    polygon([[16,12],[20,7],[26,7],[27,10],[25,15],[21,17],[17,15]],R('stone',3));
    polygon([[17,12],[20,8],[25,8],[26,10],[23,13],[18,14]],R('stone',4));
    ellipse(21,13,4,2,R('soil',0));px(19,12,3,1,R('soil',3));
    for(const [x,y]of [[14,8],[11,6],[13,3]]){px(x,y,2,2,ink);px(x,y,1,1,R('soil',3));}
    px(17,18,3,2,R('wood',0));
   }else if(e.kind==='fertilizer'){
    px(8,7,17,22,ink);px(9,9,15,18,e.tier==='quality'?C('--color-hay'):R('soil',3));px(10,9,3,17,e.tier==='quality'?C('--color-cream'):R('soil',4));
    px(9,4,14,5,ink);px(10,5,12,2,R('wood',3));px(11,12,11,10,C('--color-cream'));
    ellipse(16,17,4,3,R('soil',0));px(14,15,3,1,R('soil',3));
    if(e.tier==='quality'){
     px(15,11,2,5,C('--color-gold'));px(13,13,6,1,C('--color-gold'));px(15,12,2,2,C('--color-cream'));
    }else{
     line(16,19,16,14,R('foliage',0),2);line(16,16,13,14,R('foliage',0),2);line(16,16,19,13,R('foliage',0),2);
     px(12,13,3,1,R('foliage',4));px(18,12,2,1,R('foliage',4));
    }
   }else if(id==='energyDrink'){
    px(11,3,10,4,ink);px(12,4,8,2,R('stone',4));px(10,7,12,3,ink);px(8,10,16,18,ink);px(9,11,14,16,R('water',2));px(10,12,3,13,R('water',4));px(20,12,2,14,R('water',0));px(9,16,14,9,C('--color-hay'));
    line(18,15,13,20,ink,2);line(13,20,17,20,ink,2);line(17,20,14,24,ink,2);
   }else if(id==='fiber'){
    for(const [x,y]of [[7,8],[12,4],[17,7],[22,5]]){line(x,y,x-1,27,ink,3);line(x,y,x,26,R('foliage',3));line(x+1,y+2,x+1,25,R('foliage',1));}
    px(5,20,20,5,R('wood',0));px(6,21,18,2,C('--color-hay'));px(14,19,3,7,R('wood',1));px(15,20,1,5,R('wood',4));
   }else if(id==='wildFlower'||id==='herb'){
    line(16,12,14,29,R('foliage',0),2);leaf(15,24,-6,-5);leaf(16,20,7,-5);
    if(id==='wildFlower'){
     for(const [x,y]of [[16,6],[10,11],[22,11],[12,17],[20,17]])fruit(x,y,4,4,C('--color-berry'),C('--color-cream'),R('roof',1));ellipse(16,12,3,3,C('--color-gold'));px(15,11,2,1,C('--color-white'));
    }else{leaf(16,13,-6,-6);leaf(17,12,5,-7);leaf(16,18,-9,-4);leaf(16,8,0,-4);px(13,26,5,2,C('--color-hay'));}
   }else if(id==='berries'){
    leaf(15,8,-4,-4);leaf(17,9,6,-5);
    for(const [x,y]of [[10,16],[22,16],[16,24]])fruit(x,y,6,6,C('--color-red'),C('--color-berry'),R('roof',0));
   }else if(id==='compostUpgrade'){
    px(4,10,24,18,ink);px(5,11,22,15,R('wood',2));for(let y=12;y<27;y+=5){px(5,y,22,1,R('wood',0));px(6,y+1,20,1,R('wood',4));}
    px(3,7,26,5,ink);px(4,8,24,2,R('wood',4));leaf(16,7,-5,-3);leaf(17,7,5,-4);px(21,19,5,6,C('--color-gold'));px(20,21,7,2,C('--color-gold'));
   }else if(id==='sprinkler'){
    // Tier 1 (Basic, cross): narrow base plate, single straight post, T-bar head.
    px(8,26,16,4,ink);px(9,27,14,2,R('stone',3));px(10,27,5,1,R('stone',4));
    px(14,12,4,15,ink);px(15,12,1,14,R('water',4));px(16,12,1,14,R('stone',3));
    px(10,9,12,4,ink);px(11,10,10,2,R('water',5));px(14,5,4,4,ink);px(15,6,2,3,R('water',4));
    px(6,13,2,2,R('water',4));px(24,13,2,2,R('water',4));
    px(4,18,2,2,R('water',5));px(26,18,2,2,R('water',5));
   }else if(id==='sprinkler:improved'){
    // Tier 2 (Improved, 3x3): stepped pedestal, flanged wood-copper column, 4-nozzle cross-arm head + 2 pips.
    px(5,26,22,4,ink);px(6,27,20,2,R('wood',1));px(7,27,7,1,R('wood',3));
    px(8,23,16,4,ink);px(9,24,14,2,R('stone',2));px(10,24,5,1,R('stone',4));
    px(12,11,8,13,ink);px(13,12,6,11,R('wood',3));px(13,12,2,11,R('wood',4));
    px(11,16,10,3,ink);px(12,17,8,1,C('--color-gold'));
    px(5,8,22,5,ink);px(6,9,20,3,R('water',3));px(6,9,20,1,R('water',5));
    px(3,6,4,5,ink);px(4,7,2,3,R('wood',4));
    px(25,6,4,5,ink);px(26,7,2,3,R('wood',4));
    px(13,3,6,5,ink);px(14,4,4,3,C('--color-gold'));px(15,4,2,1,C('--color-cream'));
    px(2,14,2,2,R('water',5));px(28,14,2,2,R('water',5));
    px(3,19,2,2,R('water',4));px(27,19,2,2,R('water',4));
    px(9,4,2,2,R('water',4));px(21,4,2,2,R('water',4));
    for(let i=0;i<2;i++){const x=21+i*5;px(x,25,3,5,ink);px(x-1,26,5,3,ink);px(x,26,3,3,C('--color-gold'));px(x,26,1,1,C('--color-cream'));}
   }else if(id==='sprinkler:advanced'){
    // Tier 3 (Advanced, 5x5): wide tripod pedestal, stout ringed barrel, crowned multi-ring turret + 3 pips.
    px(3,25,6,5,ink);px(4,26,4,3,R('stone',3));px(4,26,2,1,R('stone',4));
    px(23,25,6,5,ink);px(24,26,4,3,R('stone',3));px(24,26,2,1,R('stone',4));
    px(12,26,8,4,ink);px(13,27,6,2,R('stone',4));
    px(7,22,18,4,ink);px(8,23,16,2,R('stone',2));px(9,23,6,1,R('stone',4));
    px(10,12,12,11,ink);px(11,13,10,9,R('stone',2));px(11,13,3,9,R('stone',4));
    px(9,14,14,3,ink);px(10,15,12,1,C('--color-gold'));
    px(9,19,14,3,ink);px(10,20,12,1,C('--color-gold'));
    // Crowned 3-prong turret + frost crystal cap.
    px(4,7,24,6,ink);px(5,8,22,4,C('--color-gold'));px(5,8,22,1,C('--color-cream'));
    px(4,3,5,5,ink);px(5,4,3,4,C('--color-gold'));px(5,4,1,2,C('--color-cream'));
    px(23,3,5,5,ink);px(24,4,3,4,C('--color-gold'));px(24,4,1,2,C('--color-cream'));
    px(12,2,8,6,ink);px(13,3,6,4,C('--color-frost'));px(14,3,2,2,C('--color-white'));
    px(1,11,2,2,R('water',5));px(29,11,2,2,R('water',5));
    px(1,16,2,2,R('water',4));px(29,16,2,2,R('water',4));
    px(2,21,2,2,R('water',5));px(28,21,2,2,R('water',5));
    for(let i=0;i<3;i++){const x=16+i*5;px(x,25,3,5,ink);px(x-1,26,5,3,ink);px(x,26,3,3,C('--color-gold'));px(x,26,1,1,C('--color-cream'));}
   }else if(e.kind==='fish'){
    // Species-specific silhouettes and markings: shape carries the identity;
    // each fish still follows the same left-tail / right-facing light direction.
    const a=e.fish.art||{},fishId=e.fish.id;
    const body=R(a.body||'water',a.shade??2);
    const shadow=R(a.body||'water',Math.max(0,(a.shade??2)-1));
    const belly=R(a.body||'water',Math.min(4,(a.shade??2)+1));
    const glint=R(a.body||'water',Math.min(4,(a.shade??2)+2));
    const fin=R(a.fin||'roof',a.finShade??4);
    const fishShape=(outer,inner,color=body)=>{polygon(outer,ink);polygon(inner,color);};
    const finShape=(outer,inner,color=fin)=>{polygon(outer,ink);polygon(inner,color);};
    const eyeAt=(x,y)=>{ellipse(x,y,2,2,ink);ellipse(x,y,1,1,C('--color-white'));px(x+1,y,1,1,ink);};
    if(fishId==='silverDace'){
     // Slim minnow, forked tail, bright coin-flash stripe.
     finShape([[8,15],[3,10],[4,15],[3,20],[8,17]],[[7,15],[4,12],[5,15],[4,18],[7,17]]);
     fishShape([[7,15],[10,12],[15,11],[21,12],[26,13],[29,15],[26,17],[21,19],[14,19],[9,17]],[[8,15],[11,13],[16,12],[21,13],[27,14],[28,15],[25,16],[20,18],[14,18],[9,17]]);
     finShape([[14,12],[16,8],[19,12]],[[15,12],[16,10],[18,12]]);
     finShape([[16,18],[19,22],[21,18]],[[17,18],[19,20],[20,18]]);
     line(9,15,26,15,C('--color-white'));line(12,16,23,16,R('stone',4));eyeAt(25,14);px(13,13,1,1,C('--color-white'));
    }else if(fishId==='mudCarp'){
     // Deep-bodied bottom feeder with blunt snout, thick lips and mottled back.
     finShape([[9,16],[3,11],[4,16],[3,21],[9,18]],[[8,16],[5,13],[5,16],[5,19],[8,18]]);
     fishShape([[7,15],[9,10],[14,7],[20,7],[25,10],[28,13],[29,16],[27,20],[23,23],[15,24],[9,21],[7,18]],[[8,15],[10,11],[15,8],[20,8],[24,11],[27,14],[28,16],[26,19],[22,22],[15,23],[10,20],[8,18]]);
     finShape([[13,9],[16,5],[20,8],[23,10]],[[15,9],[16,7],[20,9],[21,10]]);
     finShape([[14,22],[18,27],[21,22]],[[15,22],[18,25],[20,22]]);
     ellipse(20,18,5,2,belly);line(27,17,30,18,ink);line(27,18,30,19,shadow);
     for(const [x,y]of [[12,14],[17,12],[21,14],[15,18],[22,19]])px(x,y,1,1,R('soil',4));
     eyeAt(25,14);
    }else if(fishId==='bullhead'){
     // Stocky whiskered fish with a rounded back, broad pectorals and barbels.
     finShape([[8,16],[3,11],[4,16],[3,21],[8,18]],[[7,16],[5,13],[5,16],[5,19],[7,18]]);
     fishShape([[7,15],[10,11],[15,9],[20,9],[24,11],[27,13],[29,15],[27,18],[23,21],[16,22],[10,20],[7,18]],[[8,15],[11,12],[15,10],[20,10],[24,12],[27,14],[28,15],[26,17],[22,20],[16,21],[11,19],[8,17]]);
     finShape([[12,11],[15,6],[19,10]],[[14,10],[15,8],[17,10]]);
     finShape([[16,20],[20,25],[22,20]],[[17,20],[20,23],[21,20]]);
     line(27,15,30,12,ink);line(27,16,30,16,ink);line(27,17,30,20,ink);
     line(10,17,7,20,fin);line(15,12,19,12,belly);eyeAt(25,14);
    }else if(fishId==='slipperLoach'){
     // Low, ribbon-like loach with a wavy belly and twin feeler whiskers.
     fishShape([[3,16],[6,13],[10,13],[13,11],[17,12],[20,10],[24,12],[28,11],[30,14],[29,16],[25,17],[21,16],[17,19],[13,17],[9,20],[5,18]],[[4,16],[7,14],[10,14],[13,12],[17,13],[20,11],[24,13],[28,12],[29,14],[28,15],[24,16],[21,15],[17,18],[13,16],[9,19],[5,17]]);
     finShape([[12,12],[15,9],[19,11]],[[14,12],[15,10],[18,11]]);
     line(5,16,27,14,fin);line(9,16,25,15,R('foliage',4));
     for(const [x,y]of [[8,14],[13,14],[18,13],[23,14]])px(x,y,1,1,C('--color-cream'));
     line(28,15,30,17,ink);line(28,16,30,19,ink);eyeAt(27,13);
    }else if(fishId==='catfish'){
     // Flattened shovel head, oversized whiskers and a low ventral fin.
     finShape([[8,16],[3,10],[4,16],[3,22],[8,18]],[[7,16],[5,12],[5,16],[5,20],[7,18]]);
     fishShape([[7,15],[10,11],[15,9],[21,9],[25,11],[28,13],[30,15],[29,17],[26,18],[23,21],[16,22],[10,20],[7,18]],[[8,15],[11,12],[15,10],[21,10],[25,12],[28,14],[29,15],[28,16],[25,17],[22,20],[16,21],[11,19],[8,17]]);
     finShape([[14,11],[17,6],[20,10]],[[16,10],[17,8],[19,10]]);
     finShape([[11,19],[14,24],[17,20]],[[12,19],[14,22],[16,20]]);
     line(28,15,30,11,ink);line(28,16,30,16,ink);line(28,17,30,21,ink);
     line(23,12,26,13,belly);eyeAt(27,14);
    }else if(fishId==='perch'){
     // Tall sunfish silhouette, saw-tooth dorsal and five dark bars.
     finShape([[9,16],[3,11],[4,16],[3,21],[9,18]],[[8,16],[5,13],[5,16],[5,19],[8,18]]);
     fishShape([[8,15],[10,11],[15,9],[21,10],[26,12],[29,15],[27,19],[22,22],[15,22],[10,20],[8,18]],[[9,15],[11,12],[15,10],[21,11],[25,13],[28,15],[26,18],[22,21],[15,21],[11,19],[9,17]]);
     finShape([[10,12],[12,7],[14,10],[16,5],[18,10],[21,7],[23,11]],[[11,11],[12,9],[14,11],[16,7],[18,11],[21,9],[22,11]]);
     finShape([[16,21],[19,26],[22,21]],[[17,21],[19,24],[21,21]]);
     for(const x of [12,16,20,24])line(x,12,x-1,19,shadow);
     line(12,14,22,13,glint);eyeAt(26,14);
    }else if(fishId==='trout'){
     // Fast, narrow river shape, forked tail and dark dorsal speckles.
     finShape([[8,16],[3,11],[5,15],[3,20],[8,18]],[[7,16],[5,13],[6,16],[5,18]]);
     fishShape([[7,15],[10,12],[15,10],[21,11],[26,13],[29,15],[26,17],[21,19],[15,19],[10,18]],[[8,15],[11,13],[15,11],[21,12],[26,14],[28,15],[25,16],[21,18],[15,18],[10,17]]);
     finShape([[13,11],[17,7],[20,11]],[[14,11],[17,9],[19,11]]);
     finShape([[17,18],[20,22],[22,18]],[[18,18],[20,20],[21,18]]);
     finShape([[12,17],[15,21],[17,18]],[[13,17],[15,19],[16,18]],belly);
     for(const [x,y]of [[11,14],[15,13],[19,14],[23,14],[17,16],[21,17]])px(x,y,1,1,R('roof',1));
     line(10,16,24,16,glint);eyeAt(26,14);
    }else if(fishId==='lakeBass'){
     // Heavy bass with a lifted dorsal, broken lateral stripe and jaw line.
     finShape([[8,16],[3,11],[4,16],[3,21],[8,18]],[[7,16],[5,13],[5,16],[5,19],[7,18]]);
     fishShape([[7,15],[10,10],[15,7],[21,8],[25,11],[28,13],[29,15],[27,18],[29,20],[25,21],[22,19],[15,22],[10,20],[7,18]],[[8,15],[11,11],[15,8],[21,9],[24,12],[27,14],[28,15],[26,17],[27,19],[24,20],[21,18],[15,21],[11,19],[8,17]]);
     finShape([[10,11],[12,6],[15,9],[18,5],[20,9],[24,9],[26,12]],[[11,10],[12,8],[15,10],[18,7],[20,10],[24,10],[25,12]]);
     finShape([[15,21],[18,26],[22,21]],[[16,21],[18,24],[21,21]]);
     line(10,16,24,16,belly);line(23,18,29,20,ink);px(29,17,1,1,C('--color-white'));eyeAt(26,14);
    }else if(fishId==='whitefish'){
     // Pale torpedo body, forked caudal fin and a clean silver flank.
     finShape([[8,16],[3,11],[5,15],[3,21],[8,18]],[[7,16],[5,13],[6,16],[5,19]]);
     fishShape([[7,15],[11,12],[16,10],[22,11],[27,13],[30,15],[27,17],[22,19],[16,20],[10,18]],[[8,15],[12,13],[16,11],[22,12],[27,14],[29,15],[26,16],[22,18],[16,19],[11,17]]);
     finShape([[15,12],[18,8],[21,12]],[[16,12],[18,10],[20,12]]);
     finShape([[17,19],[20,23],[22,19]],[[18,19],[20,21],[21,19]]);
     line(11,15,27,15,C('--color-white'));line(13,17,24,17,R('stone',4));
     px(16,13,1,1,C('--color-white'));eyeAt(27,14);
    }else if(fishId==='northernPike'||fishId==='thunderPike'){
     // Long ambush predator; legends carry a forked lightning mark instead of spots.
     const thunder=fishId==='thunderPike';
     finShape([[8,16],[3,11],[4,16],[3,21],[8,18]],[[7,16],[5,13],[5,16],[5,19],[7,18]]);
     fishShape([[7,15],[10,12],[16,10],[22,11],[25,13],[30,14],[30,16],[25,17],[22,19],[16,20],[10,18],[7,17]],[[8,15],[11,13],[16,11],[22,12],[25,14],[29,14],[29,15],[25,16],[22,18],[16,19],[11,17],[8,16]]);
     finShape([[12,12],[16,8],[19,11]],[[14,12],[16,10],[18,11]]);
     finShape([[18,19],[21,23],[23,19]],[[19,19],[21,21],[22,19]]);
     if(thunder){
      polygon([[12,13],[16,13],[14,16],[19,16],[13,20],[15,17],[11,17]],C('--color-gold'));
      px(20,12,C('--color-white'));px(22,17,C('--color-gold'));px(8,14,C('--color-white'));
     }else{
      for(const [x,y]of [[13,14],[17,13],[21,14],[15,17],[20,17]])px(x,y,R('foliage',5));
      line(11,16,24,16,R('foliage',4));
     }
     line(28,17,30,18,ink);eyeAt(26,14);
    }else if(fishId==='eel'||fishId==='emberEel'){
     // Sinuous ribbon body, tapering tail and a raised fin ridge.
     const ember=fishId==='emberEel';
     const eelBody=ember?R('roof',4):body;
     const eelLight=ember?C('--color-orange'):belly;
     fishShape([[3,14],[7,11],[11,12],[15,15],[19,17],[23,16],[27,12],[30,13],[29,16],[25,20],[21,21],[16,19],[12,16],[8,15],[4,18]],[[4,14],[7,12],[11,13],[15,16],[19,18],[23,17],[27,13],[29,14],[28,16],[25,19],[21,20],[17,18],[13,15],[9,14],[5,17]],eelBody);
     polygon([[8,12],[11,11],[15,14],[19,16],[23,15],[27,11],[28,12],[24,17],[20,18],[16,16],[12,14]],fin);
     line(5,15,12,14,eelLight);line(13,16,19,18,eelLight);line(20,18,27,14,eelLight);
     if(ember){
      for(const [x,y]of [[9,13],[15,16],[22,18],[27,14]])px(x,y,C('--color-gold'));
      polygon([[11,13],[13,10],[14,14]],C('--color-orange'));
      px(5,12,C('--color-gold'));px(18,20,C('--color-gold'));
     }else{
      for(const [x,y]of [[10,13],[16,16],[23,16]])px(x,y,R('water',4));
      line(28,14,30,13,ink);line(28,16,30,17,ink);
     }
     eyeAt(28,14);
    }else if(fishId==='frostSturgeon'){
     // Ancient armored bottom fish with long snout, plated back and whiskers.
     finShape([[8,16],[3,11],[4,16],[3,21],[8,18]],[[7,16],[5,13],[5,16],[5,19],[7,18]]);
     fishShape([[6,15],[10,12],[14,10],[20,10],[25,12],[28,14],[30,15],[28,17],[24,19],[19,21],[12,20],[8,18]],[[7,15],[11,13],[14,11],[20,11],[24,13],[27,15],[29,15],[27,16],[23,18],[19,20],[12,19],[8,17]],body);
     finShape([[13,11],[15,7],[17,11]],[[14,11],[15,9],[16,11]]);
     finShape([[18,20],[21,24],[23,19]],[[19,20],[21,22],[22,19]]);
     for(const x of [11,15,19,23]){polygon([[x,12],[x+2,13],[x+1,15],[x,14]],R('water',4));}
     line(27,17,30,18,ink);line(27,18,29,20,ink);eyeAt(27,14);
     line(9,15,22,15,C('--color-white'));
    }else{
     // Safe distinct fallback for data-added fish: body palette + varied fin.
     finShape([[8,16],[3,11],[4,16],[3,21],[8,18]],[[7,16],[5,13],[5,16],[5,19],[7,18]]);
     fishShape([[7,15],[10,11],[16,9],[22,10],[27,13],[29,15],[27,18],[22,20],[16,21],[10,19],[7,17]],[[8,15],[11,12],[16,10],[22,11],[26,14],[28,15],[26,17],[22,19],[16,20],[11,18],[8,17]]);
     finShape([[13,11],[17,6],[21,11]],[[14,11],[17,8],[20,11]]);ellipse(19,17,6,2,belly);eyeAt(26,14);
    }
   }else if(e.kind==='rod'){
    // Fiberglass and carbon rods keep individual shaft, grip, reel and tip art;
    // the approved bamboo rod is supplied by Phase 20's sample source above.
    if(e.rod?.id==='carbon'){
     line(5,26,8,22,ink,5);line(6,25,8,22,R('wood',0),3);line(6,24,8,22,R('wood',2),1);
     line(7,23,22,5,ink,4);line(8,22,22,6,R('stone',1),2);line(8,21,22,6,R('water',3));
     for(const [x,y]of [[12,18],[16,13],[20,8]]){px(x,y,2,1,ink);px(x+1,y,1,1,R('water',5));}
     ellipse(11,19,4,4,ink);ellipse(11,19,3,3,R('stone',3));ellipse(11,18,1,1,C('--color-white'));
     line(23,5,26,10,R('stone',4));line(26,10,26,17,R('water',2));line(26,17,25,20,ink);line(25,20,23,21,ink);line(23,21,22,20,ink);
     px(25,18,R('stone',5));px(24,7,C('--color-white'));
    }else{
     line(4,26,8,22,ink,5);line(5,25,8,22,R('wood',3),3);line(6,24,8,22,C('--color-cream'),1);
     line(7,23,22,5,ink,4);line(8,22,22,6,R('water',2),2);line(8,21,21,6,R('water',5));
     for(const [x,y]of [[13,17],[17,12],[21,7]]){px(x,y,2,1,ink);px(x,y,1,1,R('stone',5));}
     ellipse(11,19,4,4,ink);ellipse(11,19,3,3,R('stone',4));px(10,18,2,1,C('--color-white'));
     line(23,5,26,10,R('water',4));line(26,10,26,17,R('water',1));line(26,17,25,20,ink);line(25,20,23,21,ink);line(23,21,22,20,ink);
     px(25,18,C('--color-gold'));px(24,7,C('--color-white'));
    }
   }else if(e.kind==='bait'){
    if(e.bait?.id==='worm'){
     line(7,22,14,12,ink,6);line(8,22,14,13,R('soil',3),4);line(9,21,13,15,R('soil',4),1);
     px(13,11,3,3,ink);px(14,12,1,1,R('soil',4));
    }else if(e.bait?.id==='cricket'){
     ellipse(14,18,7,4,ink);ellipse(14,18,6,3,R('foliage',2));
     ellipse(22,15,4,4,ink);ellipse(22,15,3,3,R('foliage',3));
     line(24,12,27,8,ink,1);line(23,12,24,7,ink,1);
     line(10,21,7,25,ink,1);line(14,22,13,26,ink,1);line(17,21,19,25,ink,1);
     px(23,14,1,1,C('--color-white'));
    }else{
     ellipse(16,15,5,6,ink);ellipse(16,15,4,5,R('water',5));px(15,13,2,2,C('--color-white'));
     line(16,21,16,25,ink,2);line(16,25,19,25,ink,2);line(19,25,19,23,ink,2);
     px(7,8,2,2,R('water',5));px(24,9,1,1,C('--color-white'));px(8,7,1,1,C('--color-white'));
    }
   }
  });
 }
 return {icon,entries,cache};
}
