// Phase 6: original assets, identical fallback, optional loading and unchanged
// world geometry. Headless checks never require Image or browser dependencies.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildData} from '../src/config.js';
import {Game} from '../src/game.js';
import {createNewState} from '../src/state.js';
import {createNpcArt, NPC_IDS, NPC_LAYOUT, npcFrame, npcLayout, loadNpcSheets} from '../src/art/npcs.js';
import {loadFarmerSheet, canopyFadeAlpha} from '../src/art/sheets.js';
import {createArtSprites} from '../src/art/sprites.js';
import {createBuildingArt} from '../src/art/buildings.js';
import {createFallingTreeArt} from '../src/art/falling-trees.js';
import {drawWorldScene} from '../src/renderer.js';
import {FakeCanvas,installFakeDOM,decodePNG} from '../tools/pixel-canvas.mjs';
const read=p=>readFileSync(new URL(`../${p}`,import.meta.url));
const theme=Object.fromEntries([...read('styles/theme.css').toString().matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map(m=>[m[1],m[2]]));
installFakeDOM(theme);const C=t=>theme[t]||theme['--color-ink'];
const data=buildData(Object.fromEntries(['config','crops','items','levels','rebirth','npcs'].map(n=>[n,JSON.parse(read(`data/${n}.json`))])));
let checks=0;const ok=(v,m)=>{assert.ok(v,m);checks++},eq=(a,b,m)=>{assert.deepEqual(a,b,m);checks++};
const hash=c=>{let h=2166136261;for(const b of c.data)h=Math.imul(h^b,16777619)>>>0;return h};
const slice=(c,x,y,w,h)=>{const o=new FakeCanvas();o.width=w;o.height=h;o.getContext('2d').drawImage(c,x,y,w,h,0,0,w,h);return o};
const art=createNpcArt(data,theme,C),sheets={};
console.log('--- original village sheets and detailed scenery ------------------');
for(const id of NPC_IDS){
 const image=decodePNG(read(`assets/sprites/npc_${id}.png`));sheets[id]={...npcLayout(id),ready:true,image};
 eq([image.width,image.height],[64,128],`${id}: four by four 16x32 sheet`);
 const faces=[];
 for(const [row,dir] of ['down','left','right','up'].entries()){
  const frames=[];
  for(let col=0;col<4;col++){
   const frame=slice(image,col*16,row*32,16,32),procedural=art.sprite(id,dir,col);
   eq(frame.data,procedural.data,`${id}/${dir}/${col}: original PNG exactly matches procedural fallback`);
   frames.push(hash(frame));
   ok(frame.data.some((v,i)=>i%4===3&&v===255),`${id}/${dir}/${col}: visible original pixels`);
   ok(frame.data.some((v,i)=>i%4===3&&v===0),`${id}/${dir}/${col}: transparent background`);
   ok([...frame.data].every((v,i)=>i%4!==3||v===0||v===255),`${id}/${dir}/${col}: no antialiased fringes`);
   // No sprite can bleed into adjacent frames.
   for(let y=0;y<32;y++)eq([frame.data[(y*16)*4+3],frame.data[(y*16+15)*4+3]],[0,0],`${id}: frame sides remain transparent`);
   const f=npcFrame({dir,moving:true,walk:(col+.1)/8});
   eq(f,{sx:col*16,sy:row*32,sw:16,sh:32},`${id}: runtime source rectangle for ${dir}/${col}`);
   eq(npcFrame({dir,moving:true,walk:(col+.1)/8},true).sx,0,'reduced motion uses standing column');
  }
  eq(new Set(frames).size,4,`${id}/${dir}: all four walk poses are distinct`);
  faces.push(frames[0]);
  const idle=art.sprite(id,dir,0,1),standing=art.sprite(id,dir,0,0);
  ok(hash(idle)!==hash(standing),`${id}/${dir}: original idle breathing pose`);
  eq(slice(idle,0,27,16,5).data,slice(standing,0,27,16,5).data,`${id}/${dir}: idle boots do not bob`);
 }
 eq(new Set(faces).size,4,`${id}: four recognizable facings`);
}
eq(new Set(NPC_IDS.map(id=>hash(art.sprite(id,'down',0)))).size,3,'villagers have distinct identities, not duplicate recolours');
for(const n of data.npcs){
 const sprite=art.sprite(n.id,'down',0),rgb=token=>theme[token].slice(1).match(/../g).map(c=>parseInt(c,16));
 const has=token=>{const c=rgb(token);return sprite.data.some((v,i)=>i%4===0&&v===c[0]&&sprite.data[i+1]===c[1]&&sprite.data[i+2]===c[2]&&sprite.data[i+3]===255)};
 ok(has(n.palette.hair),`${n.id}: original hair identity retained`);ok(has(n.palette.shirt),`${n.id}: original shirt identity retained`);ok(has(n.palette.hat),`${n.id}: original hat identity retained`);
}
for(const walk of [NaN,Infinity,-Infinity,-1])eq(npcFrame({dir:'bad',moving:true,walk}),{sx:0,sy:0,sw:16,sh:32},'invalid pose clocks/facing fall back safely');
// Loader failures remain local to each NPC, warn once, and never reject.
{
 const warnings=[];
 const result=await loadNpcSheets({createImage:()=>null,warn:m=>warnings.push(m)});
 ok(Object.values(result).every(s=>!s.ready&&s.status==='unavailable'),'headless NPC loader does not require Image');eq(warnings,[],'no headless warning noise');
}
for(const mode of ['ready','wrong','error','throw','timeout']){
 const warnings=[];
 const result=await loadNpcSheets({timeoutMs:5,warn:m=>warnings.push(m),createImage:()=>({
  set src(value){
   if(mode==='throw')throw new Error('missing');
   this.width=mode==='wrong'?16:64;this.height=128;
   if(mode==='ready'||mode==='wrong')this.onload();
   if(mode==='error'){this.onerror();this.onerror();this.onload();}
  }
 })});
 eq(Object.keys(result),NPC_IDS,`${mode}: all NPC results settle`);
 ok(Object.values(result).every(s=>s.ready===(mode==='ready')),`${mode}: readiness validated`);
 eq(warnings.length,mode==='ready'?0:3,`${mode}: exactly one warning per failed asset`);
 if(warnings.length)ok(warnings.every(m=>m.includes('built-in villager')),`${mode}: actionable NPC-specific fallback warning`);
}
{
 const warnings=[];const good=await loadFarmerSheet({layout:npcLayout('mara'),warn:m=>warnings.push(m),createImage:()=>({set src(v){this.width=64;this.height=128;this.onload()}})});
 eq(good.ready,true,'relative NPC layout loads through existing optional loader');eq(warnings,[],'valid sheet does not warn');
}
{
 const warnings=[];
 const mixed=await loadNpcSheets({warn:m=>warnings.push(m),createImage:()=>({set src(value){
  this.width=value.includes('pip')?32:64;this.height=128;
  if(value.includes('mara'))this.onerror();else this.onload();
 }})});
 eq([mixed.mara.ready,mixed.fen.ready,mixed.pip.ready],[false,true,false],'one missing/wrong sheet cannot disable a valid villager sheet');
 eq(warnings.length,2,'mixed load failures each warn once');
}
const sprites=createArtSprites(data,theme,C),buildings=createBuildingArt(data,theme,C),falling=createFallingTreeArt(sprites);
for(const season of ['Spring','Summer','Autumn','Winter']){
 const crowns=[];
 for(let v=0;v<3;v++){
  const p=sprites.objectParts('tree',v,false,season);crowns.push(hash(p.canopy));
  eq([p.base.width,p.base.height,p.canopy.width,p.canopy.height,p.ox,p.oy],[32,48,32,34,-8,-32],'tree dimensions/offsets and canopy fade bounds unchanged');
  const p2=createArtSprites(data,theme,C).objectParts('tree',v,false,season);
  eq(p2.base.data,p.base.data,'new bark/root detail deterministic');eq(p2.canopy.data,p.canopy.data,'new crown/leaf clusters deterministic');
  for(const dir of ['down','up','left','right'])ok(falling.frame(v,season,dir,10).canvas.data.some((v,i)=>i%4===3&&v),'new tree art also works in falling snapshots');
 }
 eq(new Set(crowns).size,3,`${season}: oak/fir/birch silhouettes remain distinct`);
}
const house=data.structures.find(s=>s.id==='house');
eq(buildings.boundsFor(house),{w:128,h:128,ox:-8,oy:-16},'farmhouse original draw footprint unchanged');
eq(buildings.windowRects(house),[{x:173,y:111,w:16,h:12,kind:'window'},{x:243,y:111,w:16,h:12,kind:'window'}],'original window light anchors unchanged');
eq(buildings.porchLanterns(house),[{x:195,y:151,w:2,h:5,kind:'lantern'},{x:235,y:151,w:2,h:5,kind:'lantern'}],'original porch light anchors unchanged');
for(const season of ['Spring','Summer','Autumn','Winter']){
 const day=buildings.structure(house,season,false).canvas,night=buildings.structure(house,season,true).canvas;
 ok(hash(day)!==hash(night),`${season}: lit windows differ at night`);
 eq(day.data,createBuildingArt(data,theme,C).structure(house,season,false).canvas.data,'farmhouse detail deterministic');
 ok(day.data.some((v,i)=>i%4===3&&v===0),'farmhouse retains transparent exterior');
}
eq(canopyFadeAlpha({x:0,y:0,w:16,h:32},{x:8,y:8,w:32,h:34}),.42,'full-height canopy overlap rule unchanged');
// Exact sheet/fallback scene equivalence and no geometry/state mutations.
{
 const g=new Game(data,createNewState(data,{username:'phase6',slot:0}));
 g.s.player={x:49.5,y:25.5,dir:'down'};
 for(const [i,n]of g.npcs.entries()){n.moving=true;n.walk=(i+.1)/8;n.idle=0;}
 const before=structuredClone(g.s),positions=g.npcs.map(n=>[n.x,n.y]);
 const draw=opts=>{const c=new FakeCanvas();c.width=256;c.height=192;drawWorldScene(c.getContext('2d'),g,data,theme,10,[],{x:42*16,y:15*16,w:256,h:192},opts);return c};
 eq(draw({npcSheets:sheets}).data,draw({}).data,'headless scene pixels identical with sheets present or entirely missing');
 eq(draw({npcSheets:sheets,reducedMotion:true}).data,draw({reducedMotion:true}).data,'reduced-motion sheet and fallback are pixel-identical');
 for(const n of g.npcs){n.moving=false;n.idle=3;}
 eq(draw({npcSheets:sheets}).data,draw({}).data,'idle breathing stays identical with and without sheets');
 for(const [i,n]of g.npcs.entries()){n.moving=true;n.walk=(i+.1)/8;n.idle=0;}
 eq(g.s,before,'scenery/character drawing never mutates saves or collision');eq(g.npcs.map(n=>[n.x,n.y]),positions,'new art never advances or moves actors');
 for(let y=5;y<11;y++)for(let x=10;x<17;x++)eq(g.blocked(x+.5,y+.5),true,'farmhouse collision footprint unchanged');
 const c=new FakeCanvas();c.width=256;c.height=192;const ctx=c.getContext('2d'),original=ctx.drawImage.bind(ctx),seen=[];
 ctx.drawImage=(im,...a)=>{if(Object.values(sheets).some(s=>s.image===im))seen.push(a);original(im,...a)};
 drawWorldScene(ctx,g,data,theme,11,[],{x:42*16,y:15*16,w:256,h:192},{npcSheets:sheets});
 eq(seen.length,3,'renderer uses each optional NPC sheet');ok(seen.every(a=>a.every(Number.isInteger)),'NPC source/destination rectangles are whole pixels');
 eq(seen.map(a=>a.slice(2,4)),[[16,32],[16,32],[16,32]],'native 16x32 source frames only');
 const bad=Object.fromEntries(NPC_IDS.map(id=>[id,{ready:false,image:null}]));
 eq(draw({npcSheets:bad}).data,draw({}).data,'failed/malformed image states use complete fallback scene');
}
console.log(`VILLAGE ART: ${checks} ASSERTIONS PASSED\n`);
