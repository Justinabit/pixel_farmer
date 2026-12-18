// Optional original-art export, not a build/runtime dependency.
import{readFileSync,writeFileSync,mkdirSync}from'node:fs';
import{FakeCanvas,installFakeDOM,encodePNG}from'./pixel-canvas.mjs';
import{buildData}from'../src/config.js';
import{createItemArt,ITEM_COLS}from'../src/art/items.js';
const root=new URL('../',import.meta.url),read=p=>readFileSync(new URL(p,root),'utf8');
const theme=Object.fromEntries([...read('styles/theme.css').matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map(m=>[m[1],m[2]]));installFakeDOM(theme);
const data=buildData(Object.fromEntries(['config','crops','items','levels','rebirth','npcs','fishing'].map(n=>[n,JSON.parse(read(`data/${n}.json`))])));
const art=createItemArt(data,t=>theme[t]),canvas=new FakeCanvas();canvas.width=ITEM_COLS*32;canvas.height=Math.ceil(art.entries.length/ITEM_COLS)*32;
const ctx=canvas.getContext('2d'),items={};
const preview=new FakeCanvas();preview.width=8*112;preview.height=Math.ceil(art.entries.length/8)*94;const pc=preview.getContext('2d');pc.fillStyle=theme['--color-cream'];pc.fillRect(0,0,preview.width,preview.height);pc.font='7px monospace';pc.textBaseline='top';
for(const [i,e]of art.entries.entries()){
 const icon=art.icon(e.id);ctx.drawImage(icon,e.x,e.y);items[e.id]={x:e.x,y:e.y,w:32,h:32,name:e.name};
 const x=i%8*112,y=Math.floor(i/8)*94;pc.drawImage(icon,0,0,32,32,x+24,y+3,64,64);pc.fillStyle=theme['--color-ink'];pc.fillText(e.name.slice(0,25),x+2,y+70);pc.fillText(e.id.slice(0,26),x+2,y+81);
}
writeFileSync(new URL('assets/sprites/items.png',root),encodePNG(canvas.width,canvas.height,canvas.data));
writeFileSync(new URL('assets/sprites/items.json',root),JSON.stringify({width:canvas.width,height:canvas.height,frameWidth:32,frameHeight:32,items},null,2)+'\n');
mkdirSync(new URL('docs/screenshots/phase7/',root),{recursive:true});writeFileSync(new URL('docs/screenshots/phase7/full-atlas.png',root),encodePNG(preview.width,preview.height,preview.data));
console.log(`Exported ${art.entries.length} original item icons and JSON mapping.`);
