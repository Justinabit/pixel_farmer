import {itemCatalog,itemAlias} from './art/items.js';
import * as Animals from './systems/animals.js';
import * as Sprinklers from './systems/sprinklers.js';
import {esc} from './util.js';
const catalogs=new WeakMap();
let atlasReady=false;
let atlasValidIds=new Set();

/** Called once the optional atlas has finished validating at boot. */
export function setItemAtlasStatus(atlas){
 atlasReady=!!atlas?.ready;
 atlasValidIds=atlas?.validIds instanceof Set
  ? atlas.validIds
  : new Set(Array.isArray(atlas?.validIds)?atlas.validIds:[]);
}

/** Every logical item ID that an item-specific UI may render. */
export function displayableItemIds(data){
 return [...new Set([
  ...itemCatalog(data).map(entry=>entry.id),
  ...Animals.list(data).map(animal=>animal.product?.id).filter(Boolean)
 ])];
}
/** A tool upgrade's swing area, drawn facing down. The dot is the farmer. */
export function swingGridHTML(upgrade){
 const {w,h}=upgrade.area;
 const cells=[];
 for(let y=-1;y<=1;y++)for(let x=-1;x<=1;x++){
  const cut=Math.abs(x)<=(w-1)/2&&Math.abs(y)<=(h-1)/2;
  const farmer=x===0&&y===-1;
  cells.push(`<span class="sw-cell${cut?' sw-cut':''}${farmer?' sw-farmer':''}"></span>`);
 }
 const label=`${upgrade.name} swing: ${w} across, ${h} deep, starting in front of you`;
 return `<span class="swing-grid" role="img" aria-label="${esc(label)}">${cells.join('')}</span>`;
}
export function sprinklerGridHTML(data,tier='basic'){
 const def=Sprinklers.getTierDef(data,tier);
 const offsets=new Set((def?.offsets||[]).map(([dx,dy])=>`${dx},${dy}`));
 const cells=[];
 for(let y=-2;y<=2;y++)for(let x=-2;x<=2;x++){
  const cls=x===0&&y===0?'sp-cell sp-center':offsets.has(`${x},${y}`)?'sp-cell sp-wet':'sp-cell sp-dry';
  cells.push(`<span class="${cls}"></span>`);
 }
 const label=def?`${def.name} coverage: ${def.patternLabel}`:'Sprinkler coverage';
 return `<span class="sprinkler-grid tier-${esc(def?.id||'basic')}" role="img" aria-label="${esc(label)}">${cells.join('')}</span>`;
}
function fallbackItemClass(entry,id){
 if(!entry){
  if(id==='egg'||id==='milk')return id;
  return 'animal-good';
 }
 if(entry.kind==='seed')return 'seed';
 if(entry.kind==='crop')return 'crop';
 if(entry.kind==='upgrade')return entry.tool==='wateringCan'?'watering-can':entry.tool||'fertilizer';
 if(entry.kind==='fertilizer')return 'fertilizer';
 if(entry.kind==='rod')return 'rod';
 if(entry.kind==='bait')return 'bait';
 if(entry.kind==='fish')return 'fish';
 if(entry.kind==='animalGood')return id;
 if(id==='wateringCan')return 'watering-can';
 if(id==='energyDrink')return 'energy-drink';
 if(id==='sprinkler:improved')return 'sprinkler-improved';
 if(id==='sprinkler:advanced')return 'sprinkler-advanced';
 if(entry.kind==='resource'&&!['wood','stone','fiber'].includes(id))return 'crop';
 return id;
}

export function itemSpriteHTML(data,id){
 id=itemAlias(id);let map=catalogs.get(data);if(!map){map=new Map(itemCatalog(data).map(e=>[e.id,e]));catalogs.set(data,map);}
 const entry=map.get(id),animal=entry?null:Animals.goodDef(data,id);
 if(!entry&&!animal)return '';
 const fallback=fallbackItemClass(entry,id);
 const useAtlas=!!entry&&atlasReady&&atlasValidIds.has(id);
 const coords=entry?` style="--item-x:${-entry.x}px;--item-y:${-entry.y}px"`:'';
 return `<span class="item-sprite${useAtlas?' atlas-ready':''}" data-item-id="${esc(id)}"${coords} aria-hidden="true"><span class="pixel-icon icon-${esc(fallback)}"></span></span>`;
}
function slotIndexOf(g,hotbarId){
 if(!hotbarId||!Array.isArray(g.s.hotbar))return -1;
 return g.s.hotbar.indexOf(hotbarId);
}
export function inventoryGroups(g){
 const {s,data}=g;const groups=[];
 const add=(name,items)=>groups.push({name,items});
 const action=(label,action,attrs='',disabled=false)=>({label,action,attrs,disabled});
 const activeId=s.activeTool===null||s.activeTool===undefined?null:s.hotbar?.[s.activeTool]??null;
 add('Tools',[...data.config.hotbar,...(s.shovelOwned?['shovel']:[])].map((tool,index)=>{
  const tier=s.upgrades[tool]||0,up=data.items.toolUpgrades[tool]?.[tier-1];
  const equipped=activeId===tool;
  return {key:`tool:${tool}`,icon:tier?`upgrade:${tool}:${tier}`:tool,hotbarId:tool,name:up?.name||data.items.toolLabels[tool],quantity:1,equipped,
   description:up?.note||data.items[tool]?.note||'Reusable farm tool. Equip, close inventory, then use E on the facing tile.',actions:[action(equipped?'Unequip':'Equip','inventory-equip',`data-index="${index}" data-hotbar-id="${tool}"`)]};
 }));
 if(s.compostUpgraded)groups[0].items.push({key:'compostUpgrade',icon:'compostUpgrade',name:data.items.compostUpgrade.name,quantity:1,description:data.items.compostUpgrade.note,actions:[]});
 const sprinklerItems=[];
 for(const tierId of Sprinklers.tierOrder(data)){
  const qty=Sprinklers.countOwned(s,tierId);
  if(qty<=0)continue;
  const def=Sprinklers.getTierDef(data,tierId);
  const hotbarId=`sprinkler:${tierId}`;
  const icon=tierId==='basic'?'sprinkler':hotbarId;
  const equipped=activeId===hotbarId;
  const acts=[action(equipped?'Unequip':'Equip','inventory-equip',`data-hotbar-id="${hotbarId}"`)];
  const nextId=Sprinklers.nextTierId(data,tierId);
  let upgradeNote='Highest sprinkler tier.';
  if(nextId){
   const next=Sprinklers.getTierDef(data,nextId);
   const costStr=Sprinklers.formatCost(data,next.upgradeCost,next.upgradeMaterials);
   const canLv=s.level>=next.requiredLevel;
   const canGold=s.cash>=next.upgradeCost;
   const missing=Sprinklers.missingMaterials(s,data,next.upgradeMaterials);
   const canUpgrade=canLv&&canGold&&!missing.length;
   acts.push(action(`Upgrade to ${next.shortName}`,'upgrade-sprinkler-inv',`data-tier="${tierId}"`,!canUpgrade));
   upgradeNote=canLv
    ? `Upgrade to ${next.name} (${next.patternLabel}): ${costStr}.${canUpgrade?' Ready!':(!canGold?` Need ${next.upgradeCost}g.`:` Missing ${missing.map(m=>`${m.need-m.have} ${m.name}`).join(', ')}.`)}`
    : `Upgrade to ${next.name} unlocks at LV ${next.requiredLevel} (${costStr}).`;
  }
  const buyCost=Sprinklers.formatCost(data,def.cost,def.materials);
  sprinklerItems.push({
   key:tierId==='basic'?'sprinkler':hotbarId,
   icon,hotbarId,name:def.name,quantity:qty,equipped,
   description:`Tier ${def.tier} · ${def.patternLabel}. ${def.note} Market price: ${buyCost} (LV ${def.requiredLevel}).`,
   extraHTML:`<div class="sprinkler-detail-extra">${sprinklerGridHTML(data,tierId)}<div><b>${esc(def.patternLabel)}</b><small>${esc(upgradeNote)}</small></div></div>`,
   actions:acts
  });
 }
 if(sprinklerItems.length)add('Sprinklers',sprinklerItems);
 add('Seed packets',Object.entries(s.inventory.seeds).filter(([id,n])=>n>0&&data.cropsById[id]).map(([id,n])=>{
  const c=data.cropsById[id];return {key:`seed:${id}`,icon:`seed:${id}`,hotbarId:`seed:${id}`,name:`${c.name} seeds`,quantity:n,equipped:s.selectedSeed===id||activeId===`seed:${id}`,
   description:`${c.seasons.join(' / ')} · ${c.daysToMature} days${c.regrow ? ` · regrows every ${c.regrow} days` : ''} · Seed cost ${c.seedCost}g · ${c.blurb}`,
   actions:[action('Select seeds','select-seed',`data-id="${id}"`)]};
 }));
 add('Harvest basket',Object.entries(s.inventory.crops).filter(([id,n])=>n>0&&data.cropsById[id]).map(([id,n])=>{
  const c=data.cropsById[id],q=g.getSellQuote(id);return {key:`crop:${id}`,icon:`crop:${id}`,name:c.name,quantity:n,description:`${c.blurb} Today ${q.today}g · You receive ${q.unit}g each · Compost yield ${c.compostYield}.`,
   actions:[action('Sell 1','sell',`data-id="${id}" data-qty="1"`),action('Compost 1','compost',`data-id="${id}" data-qty="1"`)]};
 }));
 add('Resources',['wood','stone','fiber'].map(id=>({key:id,icon:id,name:data.items.resources[id].name,quantity:s.resources[id]||0,description:`Gathered by clearing the land. Market base price ${data.items.resources[id].price}g each.`,actions:[action('Sell 1','sell-resource',`data-id="${id}" data-qty="1"`,!(s.resources[id]>0))]})));
 add('Forage',Object.entries(s.inventory.forage).filter(([id,n])=>n>0&&data.items.resources[id]).map(([id,n])=>({key:id,icon:id,name:data.items.resources[id].name,quantity:n,description:`Foraged in the wild. Base price ${data.items.resources[id].price}g each.`,actions:[action('Sell 1','sell-resource',`data-id="${id}" data-qty="1"`)]})));
 const animalGoods=Object.entries(s.inventory.goods||{}).filter(([id,n])=>n>0&&Animals.goodDef(data,id)).map(([id,n])=>{
  const animal=Animals.goodDef(data,id);
  return {key:`good:${id}`,icon:id,name:animal.product.name,quantity:n,
   description:`Produced by your ${animal.name.toLowerCase()}s. Sell from Market → Sell.`,actions:[]};
 });
 if(animalGoods.length)add('Animal goods',animalGoods);
 add('Fertilizer',Object.entries(data.items.fertilizers).map(([tier,f])=>({key:`fertilizer:${tier}`,icon:`fertilizer:${tier}`,hotbarId:`fertilizer:${tier}`,name:f.name,quantity:s.inventory.fertilizer[tier]||0,equipped:s.selectedFertilizer===tier||activeId===`fertilizer:${tier}`,description:`${f.note} Apply with the fertilizer tool after selecting.`,actions:[action('Select fertilizer','select-fert',`data-tier="${tier}"`)]})));
 add('Drinks',[{key:'energyDrink',icon:'energyDrink',hotbarId:'energyDrink',name:data.items.energyDrink.name,quantity:s.inventory.energyDrinks||0,equipped:activeId==='energyDrink',description:`Restores up to ${data.items.energyDrink.energy} energy, capped at your maximum. ${s.energyDrinkPurchases||0}/${data.items.energyDrink.maxPerDay} bought today.`,actions:[action('Drink','drink-energy','',!(s.inventory.energyDrinks>0)||s.stamina>=g.maxEnergy())]}]);
 // Phase 15: rods (equippable), bait (selected per cast) and the catch itself.
 const rodItems=(data.fishing?.rods||[]).filter(r=>(s.fishing?.rods||[]).includes(r.id)).map(r=>{
  const hotbarId=`rod:${r.id}`;
  return {key:hotbarId,icon:hotbarId,hotbarId,name:r.name,quantity:1,equipped:activeId===hotbarId,
   description:`${r.note} Zone +${Math.round(r.zoneBonus*100)}% · bites ${Math.round((1-r.biteMult)*100)}% sooner${r.legendMult>1?` · legends ×${r.legendMult}`:''}. Stand at the shore and press E to cast.`,
   actions:[action(activeId===hotbarId?'Unequip':'Equip','inventory-equip',`data-hotbar-id="${hotbarId}"`)]};
 });
 if(rodItems.length)add('Fishing rods',rodItems);
 add('Bait',(data.fishing?.baits||[]).map(b=>{
  const have=s.inventory.bait?.[b.id]||0;
  return {key:`bait:${b.id}`,icon:`bait:${b.id}`,name:b.name,quantity:have,
   description:`${b.note} Market price ${b.cost}g. One bait is spent per cast; the selected bait is used first.`,
   actions:[action(s.selectedBait===b.id?'Selected':'Use this bait','select-bait',`data-id="${b.id}"`)]};
 }));
 const fishItems=Object.entries(s.inventory.fish||{}).filter(([id,st])=>(st.n||0)+(st.s||0)+(st.g||0)>0).map(([id,st])=>{
  const f=data.fishing?.fish?.find(x=>x.id===id); if(!f)return null;
  const q=g.getFishQuote?g.getFishQuote(id):null;
  const counts=[`${st.n||0} normal`,st.s?`${st.s} silver`:'',st.g?`${st.g} gold`:''].filter(Boolean).join(' · ');
  return {key:`fish:${id}`,icon:`fish:${id}`,name:f.name,quantity:(st.n||0)+(st.s||0)+(st.g||0),
   description:`${f.blurb} ${counts}. You get ${q?`${q.normal}g normal / ${q.silver}g silver / ${q.gold}g gold`:''} each.`,
   actions:[action('Sell all','sell-fish',`data-id="${id}" data-qty="all"`)]};
 }).filter(Boolean);
 if(fishItems.length)add('Fresh catch',fishItems);
 return groups;
}
function slotFallbackIcon(slot){
 if(!slot.iconId)return '<span class="pixel-icon icon-empty" aria-hidden="true"></span>';
 return `<span class="pixel-icon icon-${esc(slot.iconId.replace(/[^a-z0-9-]/gi,'-').toLowerCase())}" aria-hidden="true"></span>`;
}
export function inventoryHotbarStripHTML(g,opts={}){
 const slots=g.getHotbar();
 const pickingFor=opts.pickingFor||null;
 return `<section class="inventory-hotbar-strip" aria-label="Hotbar slots">
  <div class="inventory-hotbar-head">
   <h3>${pickingFor?'Pick a hotbar slot (1-9)':'Hotbar (1-9) — drag or click to rearrange'}</h3>
   <div class="inventory-hotbar-tools">
    ${pickingFor?'<button class="btn small" type="button" data-action="cancel-hotbar-pick">Cancel</button>':''}
    <button class="btn small" type="button" data-action="reset-hotbar">Reset default</button>
   </div>
  </div>
  <div class="hotbar-picker" role="group" aria-label="Hotbar slot list">
   ${slots.map(slot=>{
    const sprite=(slot.iconId&&itemSpriteHTML(g.data,slot.iconId))||slotFallbackIcon(slot);
    const isActive=g.s.activeTool===slot.index;
    const isSwapSource=opts.swapSource===slot.index;
    const cls=['picker-slot',slot.empty?'empty':'',slot.depleted?'depleted':'',isActive?'active':'',isSwapSource?'edit-selected':''].filter(Boolean).join(' ');
    const act=pickingFor?'assign-hotbar-slot':'inventory-hotbar-click';
    return `<div class="picker-slot-wrap">
     <button class="${cls}" type="button" data-action="${act}" data-slot-index="${slot.index}" ${pickingFor?`data-hotbar-id="${esc(pickingFor)}"`:''} data-drop-slot="${slot.index}" ${slot.empty?'':'draggable="true"'} title="Slot ${slot.index+1}: ${esc(slot.fullLabel)}${slot.depleted?' (empty stock)':''}" aria-label="Slot ${slot.index+1}: ${esc(slot.fullLabel)}${slot.count!==null?`, quantity ${slot.count}`:''}${slot.depleted?', out of stock':''}">
      <span class="slot-num">${slot.index+1}</span>
      ${sprite}
      <span class="slot-label">${esc(slot.empty?'Empty':slot.label)}</span>
      ${slot.count!==null?`<span class="slot-count">${slot.count}</span>`:''}
     </button>
     ${slot.empty?'':`<button class="picker-clear" type="button" data-action="clear-hotbar-slot" data-slot-index="${slot.index}" title="Clear slot ${slot.index+1}" aria-label="Clear slot ${slot.index+1}">x</button>`}
    </div>`;
   }).join('')}
  </div>
 </section>`;
}
export function inventoryDetailsHTML(g,item,opts={}){
 if(!item)return '<p>No items.</p>';
 const slotIdx=item.hotbarId?slotIndexOf(g,item.hotbarId):-1;
 const hasFree=Array.isArray(g.s.hotbar)&&g.s.hotbar.some(s=>!s);
 const hotbarButtons=[];
 if(item.hotbarId){
  const picking=opts.pickingFor===item.hotbarId;
  hotbarButtons.push(`<button class="btn small${picking?' primary':''}" type="button" data-action="toggle-hotbar-pick" data-hotbar-id="${esc(item.hotbarId)}">${picking?'Pick a slot below':'Put in hotbar'}</button>`);
  if(slotIdx<0){
   hotbarButtons.push(`<button class="btn small" type="button" data-action="assign-next-free" data-hotbar-id="${esc(item.hotbarId)}" ${hasFree?'':'disabled'}>Next free slot</button>`);
  }else{
   hotbarButtons.push(`<button class="btn small" type="button" data-action="clear-hotbar-slot" data-slot-index="${slotIdx}">Remove from slot ${slotIdx+1}</button>`);
  }
 }
 const meta=[`Quantity ${item.quantity}`,item.equipped?'Selected for use':'',slotIdx>=0?`Hotbar slot ${slotIdx+1}`:''].filter(Boolean).join(' · ');
 return `<div class="inventory-detail-title">${itemSpriteHTML(g.data,item.icon)}<div><h3>${esc(item.name)}</h3><span>${esc(meta)}</span></div></div><p id="inventory-description">${esc(item.description)}</p><div class="inventory-actions">${item.actions.map(a=>`<button class="btn small" type="button" data-action="${a.action}" ${a.attrs} ${a.disabled?'disabled':''}>${esc(a.label)}</button>`).join('')}${hotbarButtons.join('')}</div>${item.extraHTML||''}`;
}
export function inventoryGridHTML(g,selectedKey,opts={}){
 const groups=inventoryGroups(g),all=groups.flatMap(group=>group.items),selected=all.find(i=>i.key===selectedKey)||all[0];
 const html=`<p class="hint-line">Hover to preview; click, focus or tap to pin details and actions. Drag usable items onto the hotbar strip below, or use Put in hotbar to pick a slot.</p><section class="inventory-details" id="inventory-details" aria-label="Item details" aria-live="polite">${inventoryDetailsHTML(g,selected,opts)}</section>${inventoryHotbarStripHTML(g,opts)}${groups.map((group,i)=>`<section class="inventory-group" aria-labelledby="inventory-group-${i}"><h3 id="inventory-group-${i}">${group.name}</h3><div class="inventory-grid" role="group" aria-label="${group.name}">${group.items.length?group.items.map(item=>{const hs=item.hotbarId?slotIndexOf(g,item.hotbarId):-1;return `<button class="inventory-slot ${selected?.key===item.key?'inspected':''} ${item.equipped?'equipped':''}" type="button" data-action="inspect-item" data-inventory-key="${item.key}" ${item.hotbarId?`draggable="true" data-hotbar-id="${esc(item.hotbarId)}"`:''} aria-label="${esc(item.name)}, quantity ${item.quantity}${item.equipped?', selected for use':''}${hs>=0?`, in hotbar slot ${hs+1}`:''}" aria-pressed="${selected?.key===item.key}" aria-controls="inventory-details">${itemSpriteHTML(g.data,item.icon)}${hs>=0?`<span class="inventory-hotbar-badge" aria-hidden="true">${hs+1}</span>`:''}<span class="inventory-quantity" aria-hidden="true">${item.quantity}</span>${item.equipped?'<span class="inventory-equipped" aria-hidden="true">*</span>':''}</button>`;}).join(''):'<p class="empty">None yet.</p>'}</div></section>`).join('')}`;
 return {html,selectedKey:selected?.key};
}
