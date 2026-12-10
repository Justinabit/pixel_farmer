import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildData } from '../src/config.js';
import { createNewState, sanitizeState } from '../src/state.js';
import { Game } from '../src/game.js';
import { VILLAGER } from '../src/systems/villagers.js';
import { createCharacterArt } from '../src/art/characters.js';
import { drawWorldScene } from '../src/renderer.js';
import { FakeCanvas, installFakeDOM } from '../tools/pixel-canvas.mjs';
const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const raw = Object.fromEntries(['config','crops','items','levels','rebirth','npcs'].map(n=>[n,JSON.parse(read(`data/${n}.json`))]));
let checks=0;
const ok=(a,m)=>{assert.ok(a,m);checks++};
const eq=(a,b,m)=>{assert.deepEqual(a,b,m);checks++};
const near=(a,b,m)=>ok(Math.abs(a-b)<1e-8,`${m}: ${a}/${b}`);
function fixture(clear=true) {
  const data=buildData(raw), s=createNewState(data,{username:'villagers',slot:0});
  if(clear) {
    const terrain=[...s.terrain];
    for(let y=14;y<30;y++)for(let x=43;x<63;x++){
      const t=s.tiles[y*s.cols+x];t.object=null;t.crop=null;terrain[y*s.cols+x]='G';
    }
    s.terrain=terrain.join('');
  }
  const g=new Game(data,s);g.s.player={x:10.5,y:12.5,dir:'down'};return g;
}
const advance=(g,t,hz=60)=>{for(let i=0;i<Math.round(t*hz);i++)g.villagers.update(1/hz)};
const pose=n=>({x:n.x,y:n.y,dir:n.dir,moving:n.moving,walk:n.walk,idle:n.idle,wait:n.wait,target:n.target,decisions:n.decisions});
console.log('--- transient village wandering and live interaction --------------');
{
 const g=fixture(), before=structuredClone(g.data.npcs), state=structuredClone(g.s), seen=new Set(), moving=new Set(), resting=new Set();
 for(let i=0;i<60*60;i++){
  g.villagers.update(1/60);
  for(const n of g.npcs){
   ok(Math.hypot(n.x-n.homeX,n.y-n.homeY)<=VILLAGER.homeRadius+1e-8,`${n.id}: stays near its home anchor`);
   ok(g.villagers.canStand(n.x,n.y,n),`${n.id}: full footprint avoids structures, stations and other villagers`);
   if(n.moving){moving.add(n.id);seen.add(`${n.id}:${n.dir}`)}else resting.add(n.id);
  }
 }
 eq([...moving].sort(),['fen','mara','pip'],'every villager actually wanders');
 eq([...resting].sort(),['fen','mara','pip'],'every villager pauses');
 ok(seen.size>=8,'wandering uses varied directions');
 eq(g.data.npcs,before,'definition positions/palettes are immutable');
 eq(g.s,state,'route clocks and animation never modify save/gameplay state');
}
{
 const a=fixture(), b=fixture(), c=fixture();advance(a,20,60);advance(b,20,120);advance(c,20,144);
 eq(b.npcs.map(pose),a.npcs.map(pose),'120Hz matches 60Hz positions, decisions and animation');
 eq(c.npcs.map(pose),a.npcs.map(pose),'144Hz matches 60Hz positions, decisions and animation');
 const d=fixture();d.villagers.update(20);
 eq(d.npcs.map(pose),a.npcs.map(pose),'large elapsed step does not tunnel or discard route time');
}
// Generated overgrowth and terrain remain unchanged too, not only a clear fixture.
{
 const g=fixture(false), before=structuredClone(g.s);
 for(let i=0;i<1800;i++){
  g.villagers.update(1/60);
  for(const n of g.npcs)ok(g.villagers.canStand(n.x,n.y,n),'generated village remains navigable without clearing objects');
 }
 eq(g.s,before,'wandering never clears or changes terrain/objects');
}
for(const [dx,dy,dir] of [[-2,0,'left'],[2,0,'right'],[0,-2,'up'],[0,2,'down']]){
 const g=fixture(),n=g.npcs[0];n.wait=0;g.villagers.update(.2);
 g.s.player={x:n.x+dx,y:n.y+dy,dir:'down'};
 const at={x:n.x,y:n.y};g.villagers.update(1/60);
 eq({x:n.x,y:n.y},at,'within two tiles cancels route without snapping');
 eq(n.dir,dir,'faces nearby player in all four directions');eq(n.moving,false,'near player has idle pose');
 advance(g,2);eq({x:n.x,y:n.y},at,'stays stopped while player is nearby');
 g.s.player.x=10;g.s.player.y=12;advance(g,6);
 ok(Math.hypot(n.x-at.x,n.y-at.y)>0.1,'wandering resumes after player leaves');
}
{
 const g=fixture(),n=g.npcs[0];g.setDialogueNpc(n.id);const at=pose(n);
 advance(g,3);eq([n.x,n.y],[at.x,at.y],'active dialogue stops actor even when player is far away');
 eq(g.villagers.dialogueId,n.id,'dialogue is explicit transient state');
 g.setDialogueNpc(null);advance(g,5);ok(n.x!==at.x||n.y!==at.y,'closing dialogue releases actor');
 const paused=g.npcs.map(pose);g.villagers.update(30,{paused:true});
 eq(g.npcs.map(pose),paused,'panel pause freezes positions, idle/walk clocks and waits');
 for(const dt of [0,-1,NaN,Infinity])g.villagers.update(dt);
 eq(g.npcs.map(pose),paused,'invalid elapsed times cannot corrupt routes');
}
{
 const g=fixture();advance(g,2);g.setReducedMotion(true);const p=g.npcs.map(n=>[n.x,n.y]);advance(g,10);
 eq(g.npcs.map(n=>[n.x,n.y]),p,'reduced motion keeps autonomous villagers stationary');
 ok(g.npcs.every(n=>!n.moving&&n.walk===0),'reduced motion clears walk poses immediately');
 const n=g.npcs[0];g.s.player={x:n.x-1,y:n.y,dir:'right'};g.villagers.update(.1);eq(n.dir,'left','reduced motion still faces player');
 g.s.player={x:10,y:12,dir:'down'};g.setReducedMotion(false);advance(g,8);
 ok(g.npcs.some((n,i)=>n.x!==p[i][0]||n.y!==p[i][1]),'motion setting can resume wandering');
}
{
 const g=fixture(),n=g.npcs[0],x=Math.floor(n.x),y=Math.floor(n.y);
 for(const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]])g.tile(x+dx,y+dy).object={kind:'rock',hp:3,v:0};
 n.wait=0;advance(g,6);eq([n.x,n.y],[x+.5,y+.5],'boxed-in actor waits instead of clipping or teleporting');
 g.tile(x-1,y).object=null;advance(g,5);ok(n.x<x+.5,'retries and uses newly opened route');
}
{
 const g=fixture(),n=g.npcs[0];
 const terrain=[...g.s.terrain];terrain[25*g.s.cols+50]='W';g.s.terrain=terrain.join('');
 eq(g.villagers.canStand(50.5,25.5,n),false,'water is not walkable');
 g.tile(50,25).object={kind:'flower',hp:1};
 eq(g.villagers.canStand(50.5,25.5,n),false,'forage objects also obstruct NPC routes');
 eq(g.villagers.canStand(52.5,22.5,n),false,'buildings cannot be entered');
 eq(g.villagers.canStand(52.5,23.5,n),false,'station interaction tiles stay clear');
 eq(g.villagers.canStand(n.homeX+3.1,n.homeY,n),false,'home boundary is enforced');
 const other=g.npcs[1];other.x=n.x-1;other.y=n.y;
 eq(g.villagers.canStand(other.x,other.y,n),false,'other NPCs cannot be overlapped');
 g.s.player={x:n.x+1,y:n.y,dir:'left'};
 eq(g.villagers.canStand(g.s.player.x,g.s.player.y,n),false,'NPC avoids player footprint');
}
{
 const g=fixture(), n=g.npcs[0];
 // Old static definition must no longer be interactive/solid/drawn as the NPC.
 n.x=49.5;n.y=25.5;n.wait=10;
 eq(g.npcAt(51,25),null,'old home tile no longer targets villager');
 eq(g.npcAt(49,25),n,'live tile resolves villager');
 g.s.player={x:49.5,y:24.5,dir:'down'};
 eq(g.hint(),'E  Talk to Mara','hint follows current position');
 let target=null;g.on('dialogue',e=>target=e.npc);g.requestInteractAt(49,25);
 eq(target,n,'mouse/touch live-tile action opens correct dialogue');eq(g.toolAction,null,'talking never queues a tool');
 eq(n.dir,'up','dialogue turns actor toward player immediately');
 eq(g.villagers.dialogueId,n.id,'talking holds current actor');g.setDialogueNpc(null);
 g.s.player={x:48.5,y:25.5,dir:'right'};g.move(1,0,1);
 ok(g.s.player.x<n.x,'large player step cannot tunnel through NPC');
 ok(Math.hypot(g.s.player.x-n.x,g.s.player.y-n.y)>=VILLAGER.radius*2-1e-8,'player/NPC bodies do not overlap');
 eq(g.blocked(51.5,25.5),false,'old home tile is no longer a ghost collision');
}
{
 const g=fixture();advance(g,5);g.setDialogueNpc('mara');
 const saved=JSON.parse(JSON.stringify(g.toJSON()));
 for(const key of ['npcs','villagers','dialogueId','actors'])ok(!(key in saved),`${key} does not enter save data`);
 const loaded=new Game(g.data,sanitizeState(g.data,saved));
 eq(loaded.npcs.map(n=>[n.x,n.y]),g.data.npcs.map(n=>[n.x+.5,n.y+.5]),'reload reconstructs villagers from home anchors');
 eq(loaded.villagers.dialogueId,null,'reload never restores stuck dialogue');
 eq(loaded.s.resources,g.s.resources,'wandering leaves saved rewards unchanged');
}
// A route already in progress is revalidated against changing world objects.
{
 const g=fixture(),n=g.npcs[0];n.wait=0;n.target={x:n.x-1,y:n.y};
 g.villagers.update(.1);const before=[n.x,n.y];g.tile(50,25).object={kind:'rock',hp:3,v:0};
 for(let i=0;i<180;i++){
  const old=[n.x,n.y];g.villagers.update(1/60);
  ok(Math.hypot(n.x-old[0],n.y-old[1])<=n.speed/60+1e-8,'dynamic obstruction never causes snapping');
  ok(g.villagers.canStand(n.x,n.y,n),'route rechecks footprint after obstacle is added');
 }
 ok(n.x>51,'actor does not walk through newly added rock');
}
// Two routes competing for the same narrow space cannot overlap.
{
 const g=fixture(),a=g.npcs[0],b=g.npcs[1];
 a.x=50.5;a.y=25.5;a.homeX=50.5;a.homeY=25.5;a.wait=0;a.target={x:51.5,y:25.5};
 b.x=52.5;b.y=25.5;b.homeX=52.5;b.homeY=25.5;b.wait=0;b.target={x:51.5,y:25.5};
 for(let i=0;i<300;i++){
  g.villagers.update(1/60);
  ok(Math.hypot(a.x-b.x,a.y-b.y)>=VILLAGER.radius*2-1e-8,'head-on villagers yield instead of overlapping');
 }
}
// Original procedural art, without images, has four facings and walk frames.
const theme=Object.fromEntries([...read('styles/theme.css').matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map(m=>[m[1],m[2]]));
installFakeDOM(theme);const C=t=>theme[t]||theme['--color-ink'];
const g=fixture(),art=createCharacterArt(g.data,theme,C);
const hash=c=>{let h=2166136261;for(const b of c.data)h=Math.imul(h^b,16777619)>>>0;return h};
for(const n of g.npcs)for(const dir of ['up','down','left','right']){
 const frames=[0,1,2,3].map(f=>hash(art.sprite({...n,moving:true},dir,f,0,null,false)));
 eq(new Set(frames).size,4,`${n.id}/${dir}: four distinguishable procedural walk poses`);
 eq(hash(art.sprite({...n,moving:true},dir,3,1,null,true)),hash(art.sprite({...n,moving:false},dir,0,0,null,true)),`${n.id}/${dir}: reduced motion uses static stance`);
}
{
 const n=g.npcs[0];n.x=49.75;n.y=25.5;n.moving=true;n.walk=.26;
 const canvas=new FakeCanvas();canvas.width=192;canvas.height=144;
 const ctx=canvas.getContext('2d'),draw=ctx.drawImage.bind(ctx),calls=[];
 ctx.drawImage=(im,...a)=>{if(im.width===20&&im.height===22)calls.push([im,...a]);draw(im,...a)};
 g.s.player={x:48.5,y:26.5,dir:'up'};const state=structuredClone(g.s), actors=g.npcs.map(pose);
 drawWorldScene(ctx,g,g.data,theme,10,[],{x:44*16,y:20*16,w:192,h:144});
 ok(calls.some(c=>c[1]===Math.round(n.x*16-10)&&c[2]===Math.round(n.y*16-11)),'renderer draws rounded live position, not definition tile');
 ok(calls.every(c=>c.slice(1).every(Number.isInteger)),'NPC destinations are whole pixels');
 eq(g.npcs.map(pose),actors,'rendering never advances NPC simulation');eq(g.s,state,'headless scene cannot mutate gameplay');
}
console.log(`VILLAGERS: ${checks} ASSERTIONS PASSED\n`);
