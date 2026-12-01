"""Create a looping greeting for the complete-hand humanoid and export Wave GLB."""
import bpy,json,math
from pathlib import Path
from mathutils import Vector,Quaternion
BASE=Path(__file__).resolve().parent
rig=bpy.data.objects['Character_Rig'];scene=bpy.context.scene
for window in bpy.context.window_manager.windows:
    if window.screen.is_animation_playing:
        with bpy.context.temp_override(window=window):bpy.ops.screen.animation_cancel(restore_frame=False)
rig.animation_data_create();rig.animation_data.action=None
for bone in rig.pose.bones:
    bone.rotation_mode='QUATERNION';bone.rotation_quaternion=(1,0,0,0);bone.location=(0,0,0);bone.scale=(1,1,1)
# Key every bone once per pose so switching from Rig_Test restores a neutral body.
keys=[(1,0,0,0),(18,-70,-62,0),(27,-74,-66,-18),(36,-74,-66,18),(45,-74,-66,-18),(54,-74,-66,18),(63,-74,-66,-18),(72,-70,-62,0),(90,0,0,0)]
for frame,upper,lower,wrist in keys:
    for bone in rig.pose.bones:bone.rotation_quaternion=(1,0,0,0)
    for name,axis,degrees in [('LeftUpperArm',(0,1,0),upper),('LeftLowerArm',(0,1,0),lower),('LeftHand',(0,1,0),wrist)]:
        local=rig.data.bones[name].matrix_local.to_3x3().inverted()@Vector(axis)
        rig.pose.bones[name].rotation_quaternion=Quaternion(local.normalized(),math.radians(degrees))
    for bone in rig.pose.bones:bone.keyframe_insert(data_path='rotation_quaternion',frame=frame,group=bone.name)
action=rig.animation_data.action;action.name='LiuKanshan_Wave';action.use_fake_user=True
for layer in action.layers:
    for strip in layer.strips:
        for bag in strip.channelbags:
            for curve in bag.fcurves:
                for key in curve.keyframe_points:key.interpolation='BEZIER';key.handle_left_type='AUTO_CLAMPED';key.handle_right_type='AUTO_CLAMPED'
scene.render.fps=24;scene.frame_start=1;scene.frame_end=90

def points(obj,frame):
    scene.frame_set(frame);bpy.context.view_layer.update()
    evaluated=obj.evaluated_get(bpy.context.evaluated_depsgraph_get());mesh=evaluated.to_mesh()
    result=[evaluated.matrix_world@v.co for v in mesh.vertices];evaluated.to_mesh_clear();return result
hand=bpy.data.objects['Left_Hand'];body=bpy.data.objects['Character_Body']
hand_rest=points(hand,1);body_rest=points(body,1)
hand_up=points(hand,27);body_up=points(body,27)
hand_delta=max((a-b).length for a,b in zip(hand_rest,hand_up))
body_delta=max((a-b).length for a,b in zip(body_rest,body_up))
hand_swing=points(hand,36)
wrist_delta=max((a-b).length for a,b in zip(hand_up,hand_swing))
assert hand_delta>.3 and body_delta<1e-5 and wrist_delta>.02,(hand_delta,body_delta,wrist_delta)
scene.frame_set(1);bpy.context.view_layer.update()
for window in bpy.context.window_manager.windows:
    for area in window.screen.areas:
        if area.type=='VIEW_3D':
            space=area.spaces.active;space.overlay.show_bones=False;space.overlay.show_relationship_lines=False
            space.region_3d.view_location=Vector((.04,0,.56));space.region_3d.view_distance=1.9
            space.region_3d.view_rotation=Vector((.35,-3,.55)).to_track_quat('Z','Y')
bpy.ops.object.select_all(action='DESELECT')
for obj in bpy.data.collections['LiuKanshan Humanoid'].objects:obj.select_set(True)
bpy.context.view_layer.objects.active=rig
bpy.ops.export_scene.gltf(filepath=str(BASE/'LiuKanshan_wave.glb'),export_format='GLB',use_selection=True,export_animations=True,export_animation_mode='ACTIVE_ACTIONS',export_nla_strips_merged_animation_name='Wave',export_skins=True,export_yup=True,export_extras=True,export_apply=False,export_def_bones=True)
bpy.ops.object.select_all(action='DESELECT')
bpy.ops.wm.save_as_mainfile(filepath=str(BASE/'LiuKanshan_rigged.blend'))
report={'passed':True,'action':action.name,'exported_clip':'Wave','frames':[1,90],'fps':24,'hand_raise_movement':hand_delta,'torso_movement':body_delta,'wrist_wave_movement':wrist_delta}
(BASE/'wave_test_report.json').write_text(json.dumps(report,indent=2))
scene.frame_set(27)
print(json.dumps(report))
