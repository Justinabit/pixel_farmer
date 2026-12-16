// Manual Phase 7 approved samples. Does not generate or install the final atlas.
// node tools/item-samples.mjs
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {FakeCanvas,installFakeDOM,encodePNG} from './pixel-canvas.mjs';
import {createItemSampleArt,ITEM_SAMPLES} from './item-sample-art.mjs';
const root=new URL('../',import.meta.url);
const theme=Object.fromEntries([...readFileSync(new URL('styles/theme.css',root),'utf8')
 .matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map(m=>[m[1],m[2]]));
installFakeDOM(theme);const C=t=>theme[t]||theme['--color-ink'],art=createItemSampleArt(C);
mkdirSync(new URL('assets/samples/items/',root),{recursive:true});
mkdirSync(new URL('docs/screenshots/phase7/',root),{recursive:true});
const canvas=new FakeCanvas();canvas.width=768;canvas.height=450;const ctx=canvas.getContext('2d');
ctx.fillStyle=C('--color-wood-1');ctx.fillRect(0,0,768,450);ctx.font='7px monospace';ctx.textBaseline='top';
const label=(text,x,y)=>{ctx.fillStyle=C('--color-cream');ctx.fillText(text,x,y)};
label('PHASE 7 - SIX ORIGINAL SAMPLES - STYLE APPROVED',16,12);
label('32X32 TRANSPARENT ICONS - NATIVE SIZE AND 4X - APPROVED ART',16,25);
const entries=[];
for(const [i,item]of ITEM_SAMPLES.entries()){
 const icon=art.icon(item.id),file=`${item.id.replace(':','-')}.png`;
 writeFileSync(new URL(`assets/samples/items/${file}`,root),encodePNG(32,32,icon.data));
 entries.push({...item,src:file,width:32,height:32});
 const x=12+(i%3)*252,y=46+Math.floor(i/3)*200;
 ctx.fillStyle=C('--color-outline');ctx.fillRect(x,y,240,188);
 ctx.fillStyle=C('--color-cream');ctx.fillRect(x+2,y+22,236,164);
 label(item.name.toUpperCase(),x+8,y+8);
 ctx.drawImage(icon,x+24,y+72,32,32);ctx.drawImage(icon,x+98,y+30,128,128);
 ctx.fillStyle=C('--color-wood-1');ctx.fillText('1X - 32PX',x+12,y+132);ctx.fillText('4X - 128PX',x+114,y+168);
}
writeFileSync(new URL('assets/samples/items/manifest.json',root),JSON.stringify({status:'approved',frameWidth:32,frameHeight:32,items:entries},null,2)+'\n');
writeFileSync(new URL('docs/screenshots/phase7/item-samples.png',root),encodePNG(768,450,canvas.data));
const cards=entries.map(item=>`<article><h2>${item.name}</h2><div class="sizes"><figure><img src="../../../assets/samples/items/${item.src}" width="32" height="32" alt="${item.name} at native 32 pixel size"><figcaption>1× · 32×32</figcaption></figure><figure><img src="../../../assets/samples/items/${item.src}" width="128" height="128" alt="${item.name} enlarged four times"><figcaption>4× · 128×128</figcaption></figure></div></article>`).join('\n');
writeFileSync(new URL('docs/screenshots/phase7/samples.html',root),`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Phase 7 approved item samples</title>
<link rel="stylesheet" href="../../../styles/theme.css"><style>
*{box-sizing:border-box}body{margin:0;padding:24px;background:var(--color-wood-1);color:var(--color-cream);font:16px/1.5 monospace}h1{font-size:22px;margin:0 0 8px}p{max-width:800px}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px;max-width:900px}article{border:2px solid var(--color-outline);background:var(--color-cream);color:var(--color-ink)}h2{font-size:16px;background:var(--color-outline);color:var(--color-cream);margin:0;padding:8px}.sizes{display:flex;align-items:center;justify-content:space-around;min-height:186px;gap:8px}figure{margin:8px 0;text-align:center}img{display:block;margin:0 auto;image-rendering:pixelated}figcaption{font-size:12px;margin-top:8px}a{color:var(--color-hay)}
</style></head><body><h1>Phase 7 — approved samples</h1><p>Six original transparent icons, shown at native 32×32 and enlarged 4×. Dark outlines, top-left light, and the existing game palette. These six approved samples are preserved in the full atlas. The preview files themselves are not runtime dependencies.</p><main>${cards}</main><p>Style approved. The full atlas and inventory grid are now implemented.</p></body></html>\n`);
console.log('Wrote six transparent approved samples, manifest, native/4x PNG and HTML previews. Approved icon pixels preserved.');
