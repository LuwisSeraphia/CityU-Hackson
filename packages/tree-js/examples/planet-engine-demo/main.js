import './style.css';
import { WorldManager } from '../../src/engine/WorldManager.js';
import { ASSETS } from '../../src/engine/AssetManager.js';
import { InteractionSystem } from '../../src/editor/InteractionSystem.js';
import { WorldBridge } from '../../src/bridge/WorldBridge.js';
import { AgentChatPanel } from '../../../agent-chat/src/index.js';
import { applyPreset } from './presets.js';
const $=selector=>document.querySelector(selector),status=message=>{$('#status').textContent=message;},fail=error=>status(`${error.code||'ERROR'} · ${error.message}`);
const worldId=new URLSearchParams(location.search).get('world')||'planet-local';
const world=await WorldManager.create({worldId,container:$('#viewport')});
const command=async(name,args={})=>{const result=await world.commands.execute({name,args});status(`${name} ✓ · revision ${result.revision}`);return result.data;};
const interaction=new InteractionSystem(world,{onSelect:()=>refresh(),onSurface:s=>status(`球面 ${s.latitude.toFixed(2)}°, ${s.longitude.toFixed(2)}° · 选择资源后点击放置`),onError:fail});
const bridge=new WorldBridge(world);
const chat=new AgentChatPanel($('#agent-panel'),{worldId,subscribeEvents:handler=>world.events.subscribe(handler)});
function assetButton(id,info){const b=document.createElement('button');b.className='asset';b.dataset.asset=id;const icon=document.createElement('span');icon.className='asset-symbol';icon.style.setProperty('--asset-color',info.color);icon.textContent=info.kind==='building'?'⌂':id==='liukanshan'?'♟':id==='ball'?'●':id==='plant'?'♣':'◇';const label=document.createElement('span');label.textContent=info.label;b.append(icon,label);b.onclick=()=>{interaction.setAsset(id);document.querySelectorAll('[data-asset]').forEach(button=>button.classList.toggle('active',button===b));status(`正在放置 ${info.label} · 点击星球表面，可连续放置`);};$('#assets').append(b);}
for(const [id,info] of Object.entries(ASSETS))assetButton(id,info);
function field(label,key,value,type='number',options=null){const l=document.createElement('label');l.textContent=label;const input=document.createElement(options?'select':'input');input.dataset.key=key;input.setAttribute('aria-label',label);if(options){for(const option of options){const o=document.createElement('option');o.value=option;o.textContent=option;input.append(o);}}else{input.type=type;if(type==='number')input.step='.1';}input.value=value;l.append(input);return l;}
function refresh(){
  const state=world.state,e=state.entities.find(e=>e.id===world.selection),query=$('#search').value.trim().toLowerCase();
  $('#entity-count').textContent=state.entities.length;$('#world-name').textContent=state.planet.name;$('#play').textContent=state.paused?'▶ 运行':'Ⅱ 暂停';$('#hierarchy').replaceChildren();
  for(const [heading,kind] of [['◒ Planet','planet'],['Buildings','building'],['Characters','character'],['Objects','object'],['Roads','road']]){
    const title=document.createElement('div');title.className='tree-heading';title.textContent=heading;$('#hierarchy').append(title);
    if(kind==='planet'){const button=document.createElement('button');button.className='entity-row';button.textContent=`星球 · R ${state.planet.radius}`;button.onclick=()=>interaction.select(null);$('#hierarchy').append(button);continue;}
    for(const entity of state.entities.filter(x=>x.kind===kind&&(!query||x.name.toLowerCase().includes(query)))){const b=document.createElement('button');b.className=`entity-row ${entity.id===e?.id?'selected':''}`;b.textContent=`${entity.parentId?' ↳ ':''}${entity.name}`;b.title=entity.id;b.onclick=()=>interaction.select(entity.id);$('#hierarchy').append(b);}
  }
  if(state.map.zones.length){const z=document.createElement('div');z.className='tree-heading';z.textContent=`Functional zones · ${state.map.zones.length} · 演示功能`;$('#hierarchy').append(z);for(const zone of state.map.zones){const b=document.createElement('button');b.className='entity-row';b.textContent=`◌ ${zone.name} · ${zone.radius.toFixed(1)}m`;b.onclick=async()=>{try{const radius=prompt('区域半径（米）',zone.radius);if(radius!==null)await command('expand_zone',{id:zone.id,radius:Number(radius)});}catch(error){fail(error);}};$('#hierarchy').append(b);}}
  const root=$('#inspector');root.replaceChildren();
  if(!e){const p=document.createElement('p');p.className='empty';p.textContent='选择对象以查看组件。建筑的后端功能目前为演示绑定。';root.append(p);const fields=document.createElement('div');fields.className='fields';fields.append(field('星球半径','radius',state.planet.radius),field('重力 m/s²','gravity',state.planet.gravity));const apply=document.createElement('button');apply.textContent='更新星球';apply.onclick=async()=>{try{await command('create_planet',{radius:Number(fields.querySelector('[data-key=radius]').value),gravity:Number(fields.querySelector('[data-key=gravity]').value)});}catch(error){fail(error);}};root.append(fields,apply);return;}
  const name=field('实体名称','name',e.name,'text');name.className='inspect-name';root.append(name);const sub=document.createElement('p');sub.className='hint';sub.textContent=`${e.kind} · ${e.id.slice(0,12)} · ${e.rigidBody?.type||'visual'}`;root.append(sub);
  const fields=document.createElement('div');fields.className='fields';
  if(e.surfaceAnchor)for(const [label,key] of [['纬度','latitude'],['经度','longitude'],['朝向 °','heading']])fields.append(field(label,key,(e.surfaceAnchor[key]||0).toFixed(2)));
  for(const [i,axis] of ['X','Y','Z'].entries())fields.append(field(`位置 ${axis}`,`position${i}`,e.transform.position[i].toFixed(2)));
  for(const [i,axis] of ['X','Y','Z'].entries())fields.append(field(`缩放 ${axis}`,`scale${i}`,e.transform.scale[i]));
  for(const [i,axis] of ['X','Y','Z','W'].entries())fields.append(field(`四元数 ${axis}`,`rotation${i}`,e.transform.rotation[i].toFixed(5)));
  fields.append(field('材质颜色','color',e.material?.color||world.assets.info(e.assetId).color,'color'));
  if(e.rigidBody){fields.append(field('刚体','bodyType',e.rigidBody.type,'text',['fixed','dynamic','kinematic']),field('碰撞体','collider',e.rigidBody.collider.type,'text',['box','sphere','capsule','cylinder','compound','convex']));for(const [label,key] of [['质量','mass'],['摩擦','friction'],['弹性','restitution'],['重力系数','gravityScale']])fields.append(field(label,key,e.rigidBody[key]??1));}
  fields.append(field('Agent Binding','agentBinding',e.agentBinding?.agentId||'','text'));root.append(fields);
  if(e.character){const anim=field('视觉动作','animation',e.character.animation||'Idle','text',['Idle','Walk','Run','Sit','Work','Think','Talk','Carry','Interact','Nod','Wave']);root.append(anim);anim.onchange=()=>command('play_animation',{entityId:e.id,state:anim.querySelector('select').value}).catch(fail);const p=document.createElement('p');p.className='hint';p.textContent='动作仅为视觉状态，不代表后端任务完成。';root.append(p);}
  const apply=document.createElement('button');apply.className='primary';apply.textContent='应用组件更改';
  // Capture every field first, then execute commands; intermediate refreshes are safe.
  apply.onclick=async()=>{const values=Object.fromEntries(Array.from(root.querySelectorAll('[data-key]'),x=>[x.dataset.key,x.value]));try{
    const scale=[0,1,2].map(i=>Number(values[`scale${i}`])),position=[0,1,2].map(i=>Number(values[`position${i}`])),rotation=[0,1,2,3].map(i=>Number(values[`rotation${i}`]));
    await command('update_entity',{entityId:e.id,name:values.name,material:{color:values.color},agentBinding:{agentId:values.agentBinding}});
    await command('set_transform',{entityId:e.id,transform:{scale,position,rotation}});
    if(e.surfaceAnchor)await command('place_on_surface',{entityId:e.id,surface:{...e.surfaceAnchor,latitude:Number(values.latitude),longitude:Number(values.longitude),heading:Number(values.heading)}});
    if(e.rigidBody){const collider=structuredClone(e.rigidBody.collider);if(values.collider!==collider.type){if(['compound','convex'].includes(values.collider))throw new Error('Compound / Convex 请通过有完整形状参数的 add_collider 命令设置');Object.assign(collider,{type:values.collider,size:world.assets.info(e.assetId).size,radius:.5,halfHeight:.5});}await command('add_rigid_body',{entityId:e.id,rigidBody:{...e.rigidBody,type:values.bodyType,collider,mass:Number(values.mass),friction:Number(values.friction),restitution:Number(values.restitution),gravityScale:Number(values.gravityScale)}});}
  }catch(error){fail(error);}};root.append(apply);
}
$('#search').oninput=refresh;
async function action(name){const e=world.state.entities.find(e=>e.id===world.selection),characters=world.state.entities.filter(e=>e.character),buildings=world.state.entities.filter(e=>e.kind==='building');
  if(['undo','redo'].includes(name))await command(name);
  if(name==='new'||name==='reset'){if(confirm('重置当前星球？可通过撤销恢复。'))await command('reset_world');}
  if(name==='save'){await command('save_map');await world.serialization.save(worldId);status('地图已保存至 IndexedDB · 刷新后可恢复');}
  if(name==='load')await command('load_map',{state:await world.serialization.load(worldId)});
  if(name==='export'){const data=await command('save_map'),url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=`${worldId}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  if(name==='preset')await applyPreset(world,$('#preset').value);
  if(name==='physics')await applyPreset(world,'physics');
  if(name==='city'){const office=await command('place_building',{assetId:'office',name:'新北部办公室',surface:{latitude:72,longitude:-20}}),library=await command('place_building',{assetId:'library',name:'北部图书馆',surface:{latitude:54,longitude:-30}});await command('create_road',{fromEntityId:office.id,toEntityId:library.id});}
  if(name==='lowgravity'){await command('set_planet_gravity',{strength:9.81/6});for(let i=0;i<10;i++)await command('create_entity',{assetId:'ball',name:`低重力球 ${i+1}`,surfaceAnchor:{latitude:-60+i*13,longitude:-150+i*31,altitude:4+i*.3},rigidBody:{type:'dynamic',restitution:.6}});}
  if(name==='walk'){const actor=characters[0],library=buildings.find(e=>e.assetId==='library');if(!actor||!library)throw new Error('请先载入工作星球');await command('move_character',{entityId:actor.id,targetEntityId:library.id,speed:2});interaction.select(actor.id);world.render.focus(actor.id);world.follow=actor.id;}
  if(name==='update'){const office=buildings.find(e=>e.assetId==='office'),meeting=buildings.find(e=>e.assetId==='meeting'),zone=world.state.map.zones.find(z=>z.entityId===office?.id);if(zone)await command('expand_zone',{id:zone.id,radius:zone.radius*1.4});await command('update_map',{remove:meeting?[meeting.id]:[],upsert:[{assetId:'laboratory',kind:'building',name:'背面实验室',surfaceAnchor:{latitude:-30,longitude:-140}}]});}
  if(name==='duplicate'||name==='delete'){if(!e)throw new Error('先选择一个实体');const result=await command(name==='duplicate'?'duplicate_entity':'delete_entity',{entityId:e.id});interaction.select(name==='duplicate'?result.id:null);}
  if(name==='edit'||name==='simulate'){await command(name==='edit'?'pause_simulation':'resume_simulation');$('#mode-label').textContent=name==='edit'?'EDIT MODE':'SIMULATION';}
  if(name==='global')world.render.focus();if(name==='local'){if(!e)throw new Error('先选择一个实体');world.render.focus(e.id);}if(name==='follow'){const actor=e?.character?e:characters[0];if(!actor)throw new Error('没有角色可跟随');world.render.focus(actor.id);world.follow=actor.id;}
  if(['translate','rotate','scale'].includes(name))interaction.setMode(name);if(name==='select')interaction.setAsset(null);
  refresh();
}
for(const button of document.querySelectorAll('[data-action]'))button.onclick=async()=>{button.disabled=true;try{await action(button.dataset.action);}catch(error){fail(error);}finally{button.disabled=false;}};
$('#play').onclick=()=>command(world.state.paused?'resume_simulation':'pause_simulation').catch(fail);
$('#debug').onchange=()=>{world.render.debug.visible=$('#debug').checked;};
$('#connect').onclick=()=>bridge.connect().catch(fail);
$('#map-file').onchange=async event=>{try{const file=event.target.files[0];if(!file)return;const state=JSON.parse(await file.text());state.worldId=worldId;await command('load_map',{state});}catch(error){fail(error);}event.target.value='';};
$('#glb-file').onchange=async event=>{try{const file=event.target.files[0];if(!file)return;if(file.size>5*1024*1024)throw new Error('编辑器内嵌 GLB 最大 5MB；更大的资源请用 import_model 的 HTTP URL');const url=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(`data:model/gltf-binary;base64,${reader.result.split(',')[1]}`);reader.onerror=reject;reader.readAsDataURL(file);}),assetId=`import-${crypto.randomUUID()}`;await command('import_model',{assetId,url,name:file.name});assetButton(assetId,world.assets.info(assetId));interaction.setAsset(assetId);status('GLB 已导入 · 点击星球放置，默认使用简化 Box 碰撞体');}catch(error){fail(error);}event.target.value='';};
world.events.subscribe(event=>{if(event.type==='command:executed')refresh();if(event.type==='character:arrived')status('刘看山已实际抵达目标');if(event.type==='character:blocked')status('路径被碰撞阻挡，请调整地图或目标');if(event.type.startsWith('bridge:')){$('#bridge-status').textContent=bridge.connected?'● 世界已连接':'● 离线编辑';if(event.message)status(event.message);}});
world.start();
try{const saved=await world.serialization.load(worldId);await command('load_map',{state:saved});status('已恢复本地保存的星球');}catch(error){if(error.code==='MAP_NOT_FOUND')await applyPreset(world,'office');else fail(error);}
refresh();status('世界已就绪 · 离线编辑可用 · 选择资源并点击球面');
const statsTimer=setInterval(()=>{$('#stats').textContent=`${world.state.entities.length} ENTITIES · R ${world.state.planet.radius} · v${world.state.revision} · ${world.state.paused?'PAUSED':'60 Hz'}`;},500);
window.addEventListener('keydown',event=>{if(event.key==='Escape'){interaction.setAsset(null);document.querySelectorAll('[data-asset]').forEach(b=>b.classList.remove('active'));}});
window.addEventListener('pagehide',()=>{clearInterval(statsTimer);bridge.dispose();chat.dispose();interaction.dispose();world.dispose();},{once:true});
