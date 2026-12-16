// Approval checkpoint only: transparent samples are not installed in the UI.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createItemSampleArt,ITEM_SAMPLES} from '../tools/item-sample-art.mjs';
import {installFakeDOM,decodePNG} from '../tools/pixel-canvas.mjs';
const read=p=>readFileSync(new URL(`../${p}`,import.meta.url));
const theme=Object.fromEntries([...read('styles/theme.css').toString().matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map(m=>[m[1],m[2]]));
installFakeDOM(theme);const art=createItemSampleArt(t=>theme[t]);
let checks=0;const ok=(v,m)=>{assert.ok(v,m);checks++},eq=(a,b,m)=>{assert.deepEqual(a,b,m);checks++};
const manifest=JSON.parse(read('assets/samples/items/manifest.json'));
eq(manifest.items.map(i=>i.id),ITEM_SAMPLES.map(i=>i.id),'exactly the six requested samples');
eq(manifest.frameWidth,32,'sample width');eq(manifest.frameHeight,32,'sample height');
const palette=new Set(Object.values(theme).map(s=>s.slice(1).toLowerCase()));
const hashes=[];
for(const item of manifest.items){
 const png=decodePNG(read(`assets/samples/items/${item.src}`));
 eq([png.width,png.height],[32,32],`${item.id}: native transparent 32px PNG`);
 eq(png.data,art.icon(item.id).data,`${item.id}: reproducible original authoring`);
 let pixels=0,h=2166136261;
 for(let i=0;i<png.data.length;i+=4){
  const alpha=png.data[i+3];ok(alpha===0||alpha===255,`${item.id}: hard pixel alpha only`);
  if(alpha){
   pixels++;const hex=[...png.data.slice(i,i+3)].map(v=>v.toString(16).padStart(2,'0')).join('');
   ok(palette.has(hex),`${item.id}: every drawing colour comes from theme.css`);
  }
  for(const b of png.data.slice(i,i+4))h=Math.imul(h^b,16777619)>>>0;
 }
 hashes.push(h);ok(pixels>120&&pixels<700,`${item.id}: clear nonempty silhouette with transparent space`);
 for(let i=0;i<32;i++)eq([png.data[i*4+3],png.data[(31*32+i)*4+3],png.data[(i*32)*4+3],png.data[(i*32+31)*4+3]],[0,0,0,0],`${item.id}: transparent safety margin`);
}
eq(new Set(hashes).size,6,'six different original icons');eq(art.icon('unknown'),null,'unknown sample does not invent a generic icon');
const html=read('docs/screenshots/phase7/samples.html').toString();
eq((html.match(/width="32" height="32"/g)||[]).length,6,'six actual-size images');
eq((html.match(/width="128" height="128"/g)||[]).length,6,'six whole-number 4x images');
eq((html.match(/alt="[^"]+"/g)||[]).length,12,'all preview images have accessible labels');
ok(html.includes('image-rendering:pixelated'),'preview enlargement uses nearest-neighbour rendering');
ok(!read('src/ui.js').toString().includes('assets/samples'),'approval samples are not installed as game UI icons');
console.log(`ITEM SAMPLES: ${checks} ASSERTIONS PASSED`);
