"""Validate the humanoid rig and author a Three.js-compatible Rig_Test clip.
Run in LiuKanshan_rigged.blend: blender ... --background --python rig_test.py
With a GUI, also writes seven pose screenshots under previews/.
"""
import bpy,json,math,os
from pathlib import Path
from mathutils import Vector,Quaternion,Matrix
OUT=Path(os.environ.get('LIUKANSHAN_RIG_OUTPUT',str(Path(__file__).resolve().parent)))
rig=bpy.data.objects['Character_Rig']
parts=[o for o in bpy.data.collections['LiuKanshan Humanoid'].objects if o.type=='MESH']
scene=bpy.context.scene
TESTS=[
 ('Spine',{'Spine':((1,0,0),10)}),
 ('Head',{'Head':((0,0,1),16)}),
 ('LeftArm',{'LeftUpperArm':((0,1,0),-55),'LeftLowerArm':((0,1,0),-35)}),
 ('RightArm',{'RightUpperArm':((0,1,0),55),'RightLowerArm':((0,1,0),35)}),
 ('Knees',{'LeftUpperLeg':((1,0,0),-18),'RightUpperLeg':((1,0,0),-18),'LeftLowerLeg':((1,0,0),42),'RightLowerLeg':((1,0,0),42)}),
 ('Feet',{'LeftFoot':((1,0,0),-16),'RightFoot':((1,0,0),16)}),
 ('Hierarchy',{'Spine':((1,0,0),6),'Head':((0,0,1),10),'LeftUpperArm':((0,1,0),-45),'RightUpperArm':((0,1,0),35),'LeftLowerArm':((0,1,0),-28),'RightLowerArm':((0,1,0),22),'LeftUpperLeg':((1,0,0),-15),'RightUpperLeg':((1,0,0),15),'LeftLowerLeg':((1,0,0),30),'RightLowerLeg':((1,0,0),22),'LeftFoot':((1,0,0),-10),'RightFoot':((1,0,0),-10)})
]

def reset():
 for b in rig.pose.bones:
  b.rotation_mode='QUATERNION';b.rotation_quaternion=(1,0,0,0);b.location=(0,0,0);b.scale=(1,1,1)
 bpy.context.view_layer.update()

def pose(values):
 reset()
 for name,(axis,degrees) in values.items():
  local=rig.data.bones[name].matrix_local.to_3x3().inverted()@Vector(axis)
  rig.pose.bones[name].rotation_quaternion=Quaternion(local.normalized(),math.radians(degrees))
 bpy.context.view_layer.update()

def points(obj):
 e=obj.evaluated_get(bpy.context.evaluated_depsgraph_get());m=e.to_mesh()
 result=[e.matrix_world@v.co for v in m.vertices];e.to_mesh_clear();return result

def capture(name,side=False):
 windows=[w for w in bpy.context.window_manager.windows if any(a.type=='VIEW_3D' for a in w.screen.areas)]
 if not windows or bpy.app.background:return None
 bpy.ops.object.select_all(action='DESELECT')
 import gpu,numpy as np
 window=windows[0];area=next(a for a in window.screen.areas if a.type=='VIEW_3D')
 region=next(r for r in area.regions if r.type=='WINDOW');space=area.spaces.active
 space.overlay.show_bones=False;space.overlay.show_relationship_lines=False
 direction=Vector((2.8,-1.1,.65) if side else (.6,-3,.65)).normalized()
 camera=direction.to_track_quat('Z','Y').to_matrix().to_4x4();camera.translation=Vector((0,0,.57))+direction*1.85
 width=1000;height=round(width*region.height/region.width)
 with bpy.context.temp_override(window=window,area=area,region=region):
  off=gpu.types.GPUOffScreen(width,height)
  try:
   off.draw_view3d(scene,bpy.context.view_layer,space,region,camera.inverted(),space.region_3d.window_matrix,do_color_management=True)
   buf=off.texture_color.read();buf.dimensions=width*height*4;pixels=np.asarray(buf,dtype=np.float32)/255.
  finally:off.free()
 image=bpy.data.images.new('Rig Test Preview',width,height,alpha=True)
 image.pixels.foreach_set(pixels.ravel());image.filepath_raw=str(OUT/'previews'/name);image.file_format='PNG';image.save();bpy.data.images.remove(image)
 return str(OUT/'previews'/name)

for w in bpy.context.window_manager.windows:
 if w.screen.is_animation_playing:
  with bpy.context.temp_override(window=w):bpy.ops.screen.animation_cancel(restore_frame=False)
rig.animation_data_create();rig.animation_data.action=None
rig.data.pose_position='POSE';rig.hide_set(False)
reset()
rest={o.name:points(o) for o in parts}
for obj in parts:
 if 'rest_origin' in obj:
  assert (obj.matrix_world.translation-Vector(obj['rest_origin'])).length<1e-5,('Rest origin shifted',obj.name)
report={'bone_count':len(rig.data.bones),'mesh_count':len(parts),'checks':[],'poses':[]}
expected={'Root':None,'Hips':'Root','Spine':'Hips','Neck':'Spine','Head':'Neck'}
for side in ('Left','Right'):
 expected.update({side+'Shoulder':'Spine',side+'UpperArm':side+'Shoulder',side+'LowerArm':side+'UpperArm',side+'Hand':side+'LowerArm',side+'UpperLeg':'Hips',side+'LowerLeg':side+'UpperLeg',side+'Foot':side+'LowerLeg'})
assert {b.name:(b.parent.name if b.parent else None) for b in rig.data.bones}==expected
report['checks'].append('Exact 19-bone hierarchy and left/right parent relationships')
for obj in parts:
 if obj.get('binding')=='normalized armature weights':
  assert all(abs(sum(g.weight for g in v.groups)-1)<1e-5 for v in obj.data.vertices),obj.name
  assert all(g.name in rig.data.bones for g in obj.vertex_groups),obj.name
 else:
  assert obj.parent==rig and obj.parent_type=='BONE' and obj.parent_bone in rig.data.bones,obj.name
report['checks'].append('All mesh bindings reference valid bones; skin weights sum to one')
# Confirm the rigid parts follow the exact bone transform, and unrelated parts stay still.
for index,(name,values) in enumerate(TESTS):
 pose(values)
 movement={o.name:max((a-b).length for a,b in zip(rest[o.name],points(o))) for o in parts}
 rigid_error=0
 for o in parts:
  if o.parent_type=='BONE':
   transform=rig.pose.bones[o.parent_bone].matrix@rig.data.bones[o.parent_bone].matrix_local.inverted()
   predicted=[rig.matrix_world@transform@rig.matrix_world.inverted()@p for p in rest[o.name]]
   rigid_error=max(rigid_error,max((a-b).length for a,b in zip(predicted,points(o))))
 assert rigid_error<1e-5,(name,rigid_error)
 if name=='Head':assert movement['Character_Head']>.02 and movement['Character_Body']<1e-6
 if name in ('LeftArm','RightArm'):
  side='Left' if name=='LeftArm' else 'Right';other='Right' if side=='Left' else 'Left'
  assert movement[side+'_UpperArm']>.15 and movement['Character_Body']<1e-6 and movement[other+'_UpperArm']<1e-6
 if name=='Knees':assert movement['Left_UpperLeg']>.02 and movement['Right_UpperLeg']>.02
 if name=='Feet':assert movement['Left_Foot']>.01 and movement['Right_Foot']>.01
 screenshot=capture(f'05-{index+1:02d}-{name.lower()}.png',side=name in ('Knees','Feet'))
 report['poses'].append({'name':name,'max_rigid_transform_error':rigid_error,'movement':movement,'screenshot':screenshot})
reset()
rig.pose.bones['Root'].location=rig.data.bones['Root'].matrix_local.to_3x3().inverted()@Vector((.08,0,.12));bpy.context.view_layer.update()
expected_delta=Vector((.08,0,.12));error=0
for obj in parts:
 error=max(error,max(((p-b)-expected_delta).length for p,b in zip(points(obj),rest[obj.name])))
assert error<1e-5,error
report['checks'].append('Root translation propagates to every mesh with error below 1e-5')

reset()
left_hand=bpy.data.objects['Left_Hand'];right_hand=bpy.data.objects['Right_Hand']
left_rest=points(left_hand);right_rest=points(right_hand)
pose({'LeftHand':((0,0,1),20),'RightHand':((0,0,1),-20)})
left_delta=max((a-b).length for a,b in zip(left_rest,points(left_hand)))
right_delta=max((a-b).length for a,b in zip(right_rest,points(right_hand)))
assert left_delta>.02 and right_delta>.02,(left_delta,right_delta)
report['wrist_test']={'passed':True,'left_movement':left_delta,'right_movement':right_delta,'degrees':20}
capture('08-wrist-test.png')
report['checks'].append('Both wrists rotate complete hands independently')

# Reusable test clip, neutral between each test. No old rig actions are changed.
reset();scene.render.fps=24
for case,(name,values) in enumerate(TESTS):
 start=1+case*48
 for frame,configuration in [(start,{}),(start+12,values),(start+30,values),(start+47,{})]:
  pose(configuration)
  for bone in rig.pose.bones:
   bone.keyframe_insert(data_path='rotation_quaternion',frame=frame,group=bone.name)
rig.animation_data.action.name='Rig_Test'
rig.animation_data.action.use_fake_user=True
scene.frame_start=1;scene.frame_end=len(TESTS)*48;scene.frame_set(1)
for layer in rig.animation_data.action.layers:
 for strip in layer.strips:
  for bag in strip.channelbags:
   for curve in bag.fcurves:
    for point in curve.keyframe_points:point.interpolation='LINEAR'
reset()
report['root_translation_error']=error;report['animation']='Rig_Test';report['passed']=True
(OUT/'rig_test_report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print(json.dumps({'passed':True,'poses':len(TESTS),'bone_count':len(rig.data.bones),'mesh_count':len(parts),'root_translation_error':error,'clip':'Rig_Test'}))
