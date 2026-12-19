import assert from 'node:assert/strict';
import{readFileSync}from'node:fs';
import{buildData}from'../src/config.js';
import{Game}from'../src/game.js';
import{createNewState}from'../src/state.js';
import{createItemArt,itemCatalog,worldItemId,dropItemId}from'../src/art/items.js';
import{validateItemMapping,loadItemAtlas}from'../src/art/item-atlas.js';
import{createItemToolArt,ITEM_TOOL_GRIP}from'../src/art/item-tools.js';
import{inventoryGroups,inventoryGridHTML,inventoryDetailsHTML,itemSpriteHTML}from'../src/item-ui.js';
import{installFakeDOM,decodePNG,FakeCanvas}from'../tools/pixel-canvas.mjs';
import{drawWorldScene}from'../src/renderer.js';
const read=p=>readFileSync(new URL(`../${p}`,import.meta.url));
const data=buildData(Object.fromEntries(['config','crops','items','levels','rebirth','npcs','fishing'].map(n=>[n,JSON.parse(read(`data/${n}.json`))])));
const theme=Object.fromEntries([...read('styles/theme.css').toString().matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map(m=>[m[1],m[2]]));installFakeDOM(theme);
const art=createItemArt(data,t=>theme[t]),map=JSON.parse(read('assets/sprites/items.json')),png=decodePNG(read('assets/sprites/items.png'));
let checks=0;const ok=(a,m)=>{assert.ok(a,m);checks++},eq=(a,b,m)=>{assert.deepEqual(a,b,m);checks++};
const hash=c=>{let h=2166136261;for(const b of c.data)h=Math.imul(h^b,16777619)>>>0;return h};
console.log('--- full item atlas, shared world art and inventory model ----------');
eq(art.entries.length,78,'catalog covers all 78 items/tools/upgrades/seeds/crops/sprinklers/fishing');ok(validateItemMapping(data,map),'exact catalog matches mapping');
for(const e of itemCatalog(data)){
 const icon=art.icon(e.id);eq([icon.width,icon.height],[32,32],`${e.id}: native dimensions`);
 ok(icon.data.some((v,i)=>i%4===3&&v===255),`${e.id}: nonempty`);ok(icon.data.some((v,i)=>i%4===3&&v===0),`${e.id}: transparent`);
 const slice=new FakeCanvas();slice.width=32;slice.height=32;slice.getContext('2d').drawImage(png,e.x,e.y,32,32,0,0,32,32);
 eq(slice.data,icon.data,`${e.id}: exact PNG/procedural equivalence`);
 ok([...icon.data].every((v,i)=>i%4!==3||v===0||v===255),`${e.id}: crisp hard edges`);
 const html=itemSpriteHTML(data,e.id);ok(html.includes(`--item-x:${-e.x}px`)&&html.includes(`--item-y:${-e.y}px`),`${e.id}: CSS lookup matches JSON mapping`);ok(html.includes('pixel-icon'),'CSS fallback is never empty markup');
}
for(const kind of ['seed','crop'])eq(new Set(data.crops.map(c=>hash(art.icon(`${kind}:${c.id}`)))).size,data.crops.length,`${kind}: every crop has distinct artwork`);
for(const [tool,ups]of Object.entries(data.items.toolUpgrades))eq(new Set([tool,...ups.map((_,i)=>`upgrade:${tool}:${i+1}`)].map(id=>hash(art.icon(id)))).size,3,`${tool}: upgrades are distinguishable`);
for(const [id,file]of [['axe','axe'],['wateringCan','wateringCan'],['seed:turnip','seed-turnip'],['crop:turnip','crop-turnip'],['wood','wood'],['stone','stone']])eq(art.icon(id).data,decodePNG(read(`assets/samples/items/${file}.png`)).data,'approved sample pixels preserved');
for(const mutate of [m=>m.width=32,m=>m.items.axe.x=99,m=>delete m.items.wood,m=>m.items.stone.w=31]){const bad=structuredClone(map);mutate(bad);ok(!validateItemMapping(data,bad),'malformed/stale mapping rejected');}
const imageFactory=mode=>()=>({set src(v){this.width=mode==='wrong'?32:map.width;this.height=map.height;if(mode==='error')this.onerror();else this.onload();}});
for(const mode of ['ready','wrong','error','bad-json','http','timeout','body-timeout']){
 const warnings=[];
 const fetcher=()=>mode==='timeout'?new Promise(()=>{}):Promise.resolve({ok:mode!=='http',json:()=>mode==='body-timeout'?new Promise(()=>{}):mode==='bad-json'?Promise.reject(new Error('bad JSON')):Promise.resolve(map)});
 const atlas=await loadItemAtlas(data,{fetcher,createImage:imageFactory(mode),timeoutMs:5,warn:m=>warnings.push(m)});
 eq(atlas.ready,mode==='ready',`${mode}: loader readiness`);eq(warnings.length,mode==='ready'?0:1,`${mode}: warn once/fallback safely`);
}
{
 const g=new Game(data,createNewState(data,{username:'atlas-tests',slot:0}));
 g.s.inventory.crops={turnip:1};g.s.inventory.seeds.carrot=2;g.s.inventory.forage.herb=3;g.s.inventory.energyDrinks=1;g.s.stamina=30;
 const before=structuredClone(g.s),groups=inventoryGroups(g),all=groups.flatMap(g=>g.items);
 eq(groups.map(g=>g.name),['Tools','Seed packets','Harvest basket','Resources','Forage','Fertilizer','Drinks','Bait'],'grouped inventory');
 for(const item of all){ok(!!art.icon(item.icon),`${item.key}: inventory points to real icon`);const details=inventoryDetailsHTML(g,item);ok(details.includes(item.name),'details contain accessible item name');ok(details.includes(`Quantity ${item.quantity}`),'details disclose count');}
 const view=inventoryGridHTML(g,'seed:carrot');eq(view.selectedKey,'seed:carrot','selection is a stable logical key');
 ok(view.html.includes('aria-pressed="true"')&&view.html.includes('aria-controls="inventory-details"'),'slots expose selection/details association');
 ok(view.html.includes('inventory-quantity'),'bottom-right count element exists');
 ok(inventoryDetailsHTML(g,all.find(i=>i.key==='crop:turnip')).includes('data-action="compost"'),'crop compost action retained');
 ok(inventoryDetailsHTML(g,all.find(i=>i.key==='energyDrink')).includes('data-action="drink-energy"'),'drink action retained');
 eq(g.s,before,'building inventory never mutates gameplay or saves');
 g.s.inventory.sprinklers = { basic: 1, improved: 0, advanced: 0 };
 const sprinklerGroup = inventoryGroups(g).find((group) => group.name === 'Sprinklers');
 ok(sprinklerGroup, 'an owned sprinkler appears in the inventory');
 const sprinkler = sprinklerGroup?.items.find((item) => item.key === 'sprinkler');
 ok(sprinkler && sprinkler.hotbarId === 'sprinkler:basic' && sprinkler.actions.some((a) => a.action === 'inventory-equip'),
   'the sprinkler can be equipped onto the hotbar for placement');
 ok(itemSpriteHTML(data,'sprinkler').includes('--item-x:'), 'the sprinkler has atlas art');
 g.sellCrop('turnip',1);ok(!inventoryGroups(g).flatMap(g=>g.items).some(i=>i.key==='crop:turnip'),'selling last item removes only depleted slot');
 ok(inventoryGridHTML(g,'crop:turnip').selectedKey!=='crop:turnip','depleted inspection key has a safe next selection');
 g.setSelectedSeed('carrot');eq(worldItemId(g,'seed'),'seed:carrot','world packet follows selected crop');
 g.s.upgrades.axe=2;eq(worldItemId(g,'axe'),'upgrade:axe:2','world tool follows owned tier');eq(dropItemId(data,'turnip'),'crop:turnip','crop drops resolve atlas ID');
 const tools=createItemToolArt(art);
 for(const tool of data.config.hotbar)for(const dir of ['down','up','left','right'])for(let phase=0;phase<4;phase++){
  const sprite=tools.pose(worldItemId(g,tool),tool,dir,phase);
  eq([sprite.width,sprite.height],[64,64],'shared tool raster buffer');ok(sprite.data[(ITEM_TOOL_GRIP.y*64+ITEM_TOOL_GRIP.x)*4+3]>0,`${tool}/${dir}/${phase}: transformed icon still touches exact hand grip`);
 }
 ok(tools.cache.size<=128,'world icon pose cache bounded');
 // World drop uses validated PNG rect; missing atlas uses identical source art.
 g.s.player={x:8.5,y:15.5,dir:'down'};const fx=[{kind:'drop',itemId:'turnip',x:8,y:16,z:5,life:1,maxLife:3,stage:'pop'}];
 const draw=atlas=>{const c=new FakeCanvas();c.width=128;c.height=128;drawWorldScene(c.getContext('2d'),g,data,theme,10,fx,{x:4*16,y:12*16,w:128,h:128},{itemAtlas:atlas});return c};
 eq(draw({ready:true,image:png,map}).data,draw(null).data,'world PNG drops exactly match no-image fallback');
 // The older 20x22 farmer fallback has different hands than the 16x32 sheet.
 // Verify its held icon is attached too, not just the action body-sheet path.
 for(const dir of ['down','up','left','right']){
  g.s.player.dir=dir;g.s.activeTool=0;
  const c=new FakeCanvas();c.width=128;c.height=128;const ctx=c.getContext('2d'),calls=[];
  ctx.drawImage=(...args)=>calls.push(args);
  drawWorldScene(ctx,g,data,theme,10,[],{x:4*16,y:12*16,w:128,h:128});
  const tool=calls.find(d=>d[0].width===64&&d[0].height===64),body=calls.find(d=>d[0].width===20&&d[0].height===22);
  ok(!!tool&&!!body,'all-image-missing farmer and shared tool both render');
  eq([tool[1]+32,tool[2]+32],[body[1]+(dir==='left'?3:16),body[2]+14],`${dir}: fallback standing hand remains attached`);
 }

}
console.log(`ITEM ATLAS + INVENTORY: ${checks} ASSERTIONS PASSED\n`);
