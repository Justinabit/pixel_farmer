// Manual, reproducible original-art export; never needed to run the game.
// node tools/npc-sheets.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { FakeCanvas, installFakeDOM, encodePNG } from './pixel-canvas.mjs';
import { createNpcArt, NPC_IDS } from '../src/art/npcs.js';
const root=new URL('../',import.meta.url);
const theme=Object.fromEntries([...readFileSync(new URL('styles/theme.css',root),'utf8')
  .matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map(m=>[m[1],m[2]]));
installFakeDOM(theme);
const data={npcs:JSON.parse(readFileSync(new URL('data/npcs.json',root))).npcs};
const art=createNpcArt(data,theme,t=>theme[t]||theme['--color-ink']);
for(const id of NPC_IDS){
 const canvas=new FakeCanvas();canvas.width=64;canvas.height=128;const ctx=canvas.getContext('2d');
 for(const [row,dir]of ['down','left','right','up'].entries())for(let col=0;col<4;col++)
  ctx.drawImage(art.sprite(id,dir,col),col*16,row*32);
 writeFileSync(new URL(`assets/sprites/npc_${id}.png`,root),encodePNG(64,128,canvas.data));
}
console.log('Wrote three original 64x128 villager sheets.');
