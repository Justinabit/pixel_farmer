// Manual Phase 6 art evidence: exact pixels at whole integer enlargements.
import {readFileSync,writeFileSync,mkdirSync}from'node:fs';
import{FakeCanvas,installFakeDOM,encodePNG}from'./pixel-canvas.mjs';
import{buildData}from'../src/config.js';
import{createNpcArt}from'../src/art/npcs.js';
import{createArtSprites}from'../src/art/sprites.js';
import{createBuildingArt}from'../src/art/buildings.js';
const root=new URL('../',import.meta.url),read=p=>readFileSync(new URL(p,root),'utf8');
const theme=Object.fromEntries([...read('styles/theme.css').matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map(m=>[m[1],m[2]]));
installFakeDOM(theme);const C=t=>theme[t]||theme['--color-ink'];
const data=buildData(Object.fromEntries(['config','crops','items','levels','rebirth','npcs'].map(n=>[n,JSON.parse(read(`data/${n}.json`))])));
const npc=createNpcArt(data,theme,C),trees=createArtSprites(data,theme,C),buildings=createBuildingArt(data,theme,C);
const canvas=new FakeCanvas();canvas.width=1040;canvas.height=860;const ctx=canvas.getContext('2d');
ctx.fillStyle=C('--color-grass-dark');ctx.fillRect(0,0,canvas.width,canvas.height);ctx.font='7px monospace';ctx.textBaseline='top';
const label=(text,x,y)=>{ctx.fillStyle=C('--color-cream');ctx.fillText(text,x,y)};
label('ORIGINAL VILLAGERS - ROWS DOWN LEFT RIGHT UP - FOUR WALK POSES',12,8);
for(const [i,n]of data.npcs.entries()){
 label(n.name.toUpperCase(),12+i*200,22);
 for(const [row,dir]of ['down','left','right','up'].entries())for(let col=0;col<4;col++)
  ctx.drawImage(npc.sprite(n.id,dir,col),0,0,16,32,12+i*200+col*44,38+row*76,32,64);
}
const house=data.structures.find(s=>s.id==='house');
label('FARMHOUSE DAY',644,22);ctx.drawImage(buildings.structure(house,'Spring',false).canvas,644,38,384,384);
label('ORIGINAL TREES - OAK / FIR / BIRCH',12,364);
for(const [row,season]of ['Spring','Summer','Autumn','Winter'].entries()){
 label(season.toUpperCase(),12,394+row*108);
 for(let v=0;v<3;v++){
  const p=trees.objectParts('tree',v,false,season),x=84+v*80,y=380+row*108;
  ctx.drawImage(p.base,x,y,64,96);ctx.drawImage(p.canopy,x,y,64,68);
 }
}
label('NIGHT + WINTER',644,480);ctx.drawImage(buildings.structure(house,'Winter',true).canvas,644,500,256,256);
mkdirSync(new URL('docs/screenshots/phase6/',root),{recursive:true});
writeFileSync(new URL('docs/screenshots/phase6/original-art.png',root),encodePNG(canvas.width,canvas.height,canvas.data));
