import {itemCatalog,itemAlias} from './art/items.js';
import {esc} from './util.js';
const catalogs=new WeakMap();
export function itemSpriteHTML(data,id){
 id=itemAlias(id);let map=catalogs.get(data);if(!map){map=new Map(itemCatalog(data).map(e=>[e.id,e]));catalogs.set(data,map);}
 const e=map.get(id);if(!e)return '';
 const fallback=e.kind==='seed'?'seed':e.kind==='crop'?'crop':e.kind==='upgrade'?(e.tool==='wateringCan'?'watering-can':e.tool||'fertilizer'):e.kind==='fertilizer'?'fertilizer':id==='wateringCan'?'watering-can':id==='energyDrink'?'energy-drink':e.kind==='resource'&&!['wood','stone','fiber'].includes(id)?'crop':id;
 return `<span class="item-sprite" style="--item-x:${-e.x}px;--item-y:${-e.y}px" aria-hidden="true"><span class="pixel-icon icon-${esc(fallback)}"></span></span>`;
}
export function inventoryGroups(g){
 const {s,data}=g;const groups=[];
 const add=(name,items)=>groups.push({name,items});
 const action=(label,action,attrs='',disabled=false)=>({label,action,attrs,disabled});
 add('Tools',data.config.hotbar.map((tool,index)=>{
  const tier=s.upgrades[tool]||0,up=data.items.toolUpgrades[tool]?.[tier-1];
  return {key:`tool:${tool}`,icon:tier?`upgrade:${tool}:${tier}`:tool,name:up?.name||data.items.toolLabels[tool],quantity:1,equipped:s.activeTool===index,
   description:up?.note||'Reusable farm tool. Equip, close inventory, then use E on the facing tile.',actions:[action('Equip','inventory-equip',`data-index="${index}"`)]};
 }));
 if(s.compostUpgraded)groups[0].items.push({key:'compostUpgrade',icon:'compostUpgrade',name:data.items.compostUpgrade.name,quantity:1,description:data.items.compostUpgrade.note,actions:[]});
 if((s.inventory.sprinklers||0)>0)add('Sprinklers',[{key:'sprinkler',icon:'sprinkler',name:data.items.sprinkler.name,quantity:s.inventory.sprinklers,description:`${data.items.sprinkler.note} Buy it for ${data.items.sprinkler.cost}g + ${data.items.sprinkler.stoneCost} stone.`,actions:[action('Select to place','select-sprinkler')]}]);
 add('Seed packets',Object.entries(s.inventory.seeds).filter(([id,n])=>n>0&&data.cropsById[id]).map(([id,n])=>{
  const c=data.cropsById[id];return {key:`seed:${id}`,icon:`seed:${id}`,name:`${c.name} seeds`,quantity:n,equipped:s.selectedSeed===id,
   description:`${c.seasons.join(' / ')} · ${c.daysToMature} days${c.regrow ? ` · regrows every ${c.regrow} days` : ''} · Seed cost ${c.seedCost}g · ${c.blurb}`,
   actions:[action('Select seeds','select-seed',`data-id="${id}"`)]};
 }));
 add('Harvest basket',Object.entries(s.inventory.crops).filter(([id,n])=>n>0&&data.cropsById[id]).map(([id,n])=>{
  const c=data.cropsById[id],q=g.getSellQuote(id);return {key:`crop:${id}`,icon:`crop:${id}`,name:c.name,quantity:n,description:`${c.blurb} Today ${q.today}g · You receive ${q.unit}g each · Compost yield ${c.compostYield}.`,
   actions:[action('Sell 1','sell',`data-id="${id}" data-qty="1"`),action('Compost 1','compost',`data-id="${id}" data-qty="1"`)]};
 }));
 add('Resources',['wood','stone','fiber'].map(id=>({key:id,icon:id,name:data.items.resources[id].name,quantity:s.resources[id]||0,description:`Gathered by clearing the land. Market base price ${data.items.resources[id].price}g each.`,actions:[action('Sell 1','sell-resource',`data-id="${id}" data-qty="1"`,!(s.resources[id]>0))]})));
 add('Forage',Object.entries(s.inventory.forage).filter(([id,n])=>n>0&&data.items.resources[id]).map(([id,n])=>({key:id,icon:id,name:data.items.resources[id].name,quantity:n,description:`Foraged in the wild. Base price ${data.items.resources[id].price}g each.`,actions:[action('Sell 1','sell-resource',`data-id="${id}" data-qty="1"`)]})));
 add('Fertilizer',Object.entries(data.items.fertilizers).map(([tier,f])=>({key:`fertilizer:${tier}`,icon:`fertilizer:${tier}`,name:f.name,quantity:s.inventory.fertilizer[tier]||0,equipped:s.selectedFertilizer===tier,description:`${f.note} Apply with the fertilizer tool after selecting.`,actions:[action('Select fertilizer','select-fert',`data-tier="${tier}"`)]})));
 add('Drinks',[{key:'energyDrink',icon:'energyDrink',name:data.items.energyDrink.name,quantity:s.inventory.energyDrinks||0,description:`Restores up to ${data.items.energyDrink.energy} energy, capped at your maximum. ${s.energyDrinkPurchases||0}/${data.items.energyDrink.maxPerDay} bought today.`,actions:[action('Drink','drink-energy','',!(s.inventory.energyDrinks>0)||s.stamina>=g.maxEnergy())]}]);
 return groups;
}
export function inventoryDetailsHTML(g,item){
 if(!item)return '<p>No items.</p>';
 return `<div class="inventory-detail-title">${itemSpriteHTML(g.data,item.icon)}<div><h3>${esc(item.name)}</h3><span>Quantity ${item.quantity}${item.equipped?' · Selected for use':''}</span></div></div><p id="inventory-description">${esc(item.description)}</p><div class="inventory-actions">${item.actions.map(a=>`<button class="btn small" data-action="${a.action}" ${a.attrs} ${a.disabled?'disabled':''}>${esc(a.label)}</button>`).join('')}</div>`;
}
export function inventoryGridHTML(g,selectedKey){
 const groups=inventoryGroups(g),all=groups.flatMap(group=>group.items),selected=all.find(i=>i.key===selectedKey)||all[0];
 const html=`<p class="hint-line">Hover to preview; click, focus or tap to pin details and actions. Use Tab or arrow keys to browse; Enter or Space selects. Quantities are at the lower right.</p><section class="inventory-details" id="inventory-details" aria-label="Item details" aria-live="polite">${inventoryDetailsHTML(g,selected)}</section>${groups.map((group,i)=>`<section class="inventory-group" aria-labelledby="inventory-group-${i}"><h3 id="inventory-group-${i}">${group.name}</h3><div class="inventory-grid" role="group" aria-label="${group.name}">${group.items.length?group.items.map(item=>`<button class="inventory-slot ${selected?.key===item.key?'inspected':''} ${item.equipped?'equipped':''}" type="button" data-action="inspect-item" data-inventory-key="${item.key}" aria-label="${esc(item.name)}, quantity ${item.quantity}${item.equipped?', selected for use':''}" aria-pressed="${selected?.key===item.key}" aria-controls="inventory-details">${itemSpriteHTML(g.data,item.icon)}<span class="inventory-quantity" aria-hidden="true">${item.quantity}</span>${item.equipped?'<span class="inventory-equipped" aria-hidden="true">*</span>':''}</button>`).join(''):'<p class="empty">None yet.</p>'}</div></section>`).join('')}`;
 return {html,selectedKey:selected?.key};
}
