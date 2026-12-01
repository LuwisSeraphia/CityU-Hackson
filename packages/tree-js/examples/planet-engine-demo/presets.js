/** Local, explicitly labelled command demonstrations. No simulated Agent results. */
export async function applyPreset(world,name) {
  const run=(name,args={})=>world.commands.execute({name,args,source:'demo'});
  await run('reset_world');
  if(name==='empty')return;
  if(name==='physics') {
    for(const [latitude,longitude] of [[55,30],[0,90],[-50,-140],[0,180]]){
      await run('create_entity',{assetId:'ball',name:`径向落球 ${latitude}°`,surfaceAnchor:{latitude,longitude,altitude:5},rigidBody:{type:'dynamic',mass:2,restitution:.55}});
      for(let i=0;i<3;i++)await run('create_entity',{assetId:'box',name:`堆叠箱 ${i+1}`,surfaceAnchor:{latitude:latitude+5,longitude,altitude:.6+i*1.05},rigidBody:{type:'dynamic',friction:.9,restitution:0}});
    }
    return;
  }
  await run('place_building',{assetId:'office',name:'北部办公室',surface:{latitude:45,longitude:35}});
  await run('place_building',{assetId:'library',name:'星球图书馆',surface:{latitude:37,longitude:69}});
  await run('place_building',{assetId:'meeting',name:'协作会议室',surface:{latitude:19,longitude:39}});
  await run('place_building',{assetId:'laboratory',name:'实验室',surface:{latitude:19,longitude:5}});
  await run('spawn_character',{name:'刘看山',surface:{latitude:45,longitude:49}});
  for(const [latitude,longitude] of [[56,10],[30,89],[4,54],[-22,100],[-45,-80],[20,-70],[65,-100],[-15,170],[5,-145],[55,85]])await run('create_entity',{assetId:'plant',name:'星球植物',surfaceAnchor:{latitude,longitude,altitude:.35},rigidBody:{type:'fixed'}});
  const buildings=world.state.entities.filter(e=>e.kind==='building');await run('create_road',{fromEntityId:buildings[0].id,toEntityId:buildings[1].id});
}
