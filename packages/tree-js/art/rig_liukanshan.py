"""Run with Blender --background --factory-startup --python art/rig_liukanshan.py.
Creates a first-pass, explicitly weighted rig for the supplied Liu Kanshan mesh.
Keeps original reference asset untouched. Blender coordinates: Z up, -Y forward.
"""
import bpy
import bmesh
import json
import math
from array import array
from pathlib import Path
from mathutils import Vector, Quaternion

PACKAGE = Path(__file__).resolve().parent.parent
SOURCE = PACKAGE / '刘看山素材/45cee7f10c6c998a92d26ec713a292a2.glb'
ART = PACKAGE / 'art'
OUTPUT = PACKAGE / 'assets/models/liukanshan-rigged.glb'
PREVIEWS = ART / 'previews'
OUTPUT.parent.mkdir(parents=True, exist_ok=True)
PREVIEWS.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(SOURCE))
mesh = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
mesh.name = 'LiuKanshan_Body'
bpy.context.view_layer.objects.active = mesh
bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
# The GLB splits vertices at UV seams. Weld coincident vertices while preserving
# per-face UVs, so skinning cannot open those seams.
bm = bmesh.new()
bm.from_mesh(mesh.data)
bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.00001)
bm.to_mesh(mesh.data)
bm.free()
mesh.data.update()

# Use the actual base-color texture to distinguish black arms from white torso.
# Spatial limits exclude the nose, eyes and feet. No texture is altered.
material = mesh.data.materials[0]
principled = next(n for n in material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
base_node = principled.inputs['Base Color'].links[0].from_node
image = base_node.image
width, height = image.size
pixels = array('f', [0.0]) * (width * height * 4)
image.pixels.foreach_get(pixels)
lightness = [[] for _ in mesh.data.vertices]
uvs = mesh.data.uv_layers.active.data
for loop in mesh.data.loops:
    uv = uvs[loop.index].uv
    x = min(width - 1, max(0, int((uv.x % 1) * width)))
    y = min(height - 1, max(0, int((uv.y % 1) * height)))
    offset = (y * width + x) * 4
    lightness[loop.vertex_index].append(sum(pixels[offset:offset + 3]) / 3)

def smooth(a, b, value):
    t = max(0.0, min(1.0, (value - a) / (b - a)))
    return t * t * (3 - 2 * t)

# Separate the reconstructed black arm surfaces from the torso, and close the
# cut boundaries. The original reconstruction fuses the arms to the white body;
# smoothing weights across that connection drags white texture into a raised arm.
# Preserve original UVs on the torso, use a stable matte black on arm surfaces,
# and plain white on newly closed torso patches.
black = bpy.data.materials.new('LiuKanshan Arm Matte Black')
black.diffuse_color = (.009, .011, .014, 1)
black.use_nodes = True
black_shader = black.node_tree.nodes.get('Principled BSDF')
black_shader.inputs['Base Color'].default_value = black.diffuse_color
black_shader.inputs['Roughness'].default_value = .72
black_shader.inputs['Metallic'].default_value = 0
black_shader.inputs['Specular IOR Level'].default_value = .2
white = bpy.data.materials.new('LiuKanshan Shoulder White')
white.diffuse_color = (.87, .87, .85, 1)
white.use_nodes = True
white_shader = white.node_tree.nodes.get('Principled BSDF')
white_shader.inputs['Base Color'].default_value = white.diffuse_color
white_shader.inputs['Roughness'].default_value = .8
black_index = len(mesh.data.materials)
mesh.data.materials.append(black)
white_index = len(mesh.data.materials)
mesh.data.materials.append(white)
source_bm = bmesh.new()
source_bm.from_mesh(mesh.data)
source_bm.verts.ensure_lookup_table()
source_bm.faces.ensure_lookup_table()
face_parts = source_bm.faces.layers.int.new('arm_surface')
vertex_parts = source_bm.verts.layers.int.new('arm_part')
for face in source_bm.faces:
    center = face.calc_center_median()
    samples = [value for v in face.verts for value in lightness[v.index]]
    samples.sort()
    shade = samples[len(samples)//2] if samples else 1
    is_arm = abs(center.x)>.20 and .282<center.z<.705 and -.17<center.y<.15 and shade<.43
    face[face_parts] = (1 if center.x>0 else -1) if is_arm else 0
combined = bmesh.new()
part_summary = {}
for part in [0,1,-1]:
    piece = source_bm.copy()
    label = piece.faces.layers.int.get('arm_surface')
    tag = piece.verts.layers.int.get('arm_part')
    bmesh.ops.delete(piece, geom=[f for f in piece.faces if f[label]!=part], context='FACES')
    bmesh.ops.delete(piece, geom=[v for v in piece.verts if not v.link_faces], context='VERTS')
    for vertex in piece.verts:
        vertex[tag] = part
    for face in piece.faces:
        center = face.calc_center_median()
        if part:
            face.material_index = black_index
        face.smooth = True
    boundary = [e for e in piece.edges if len(e.link_faces)==1]
    caps = bmesh.ops.holes_fill(piece, edges=boundary, sides=0).get('faces', []) if boundary else []
    for face in caps:
        face.material_index = black_index if part else white_index
        face.smooth = True
    bmesh.ops.recalc_face_normals(piece, faces=list(piece.faces))
    part_summary[str(part)] = {'vertices':len(piece.verts), 'caps':len(caps)}
    temporary = bpy.data.meshes.new('Temporary Skin Part')
    piece.to_mesh(temporary)
    combined.from_mesh(temporary)
    bpy.data.meshes.remove(temporary)
    piece.free()
source_bm.free()
combined.to_mesh(mesh.data)
combined.free()
mesh.data.update()
arm_labels = [value.value for value in mesh.data.attributes['arm_part'].data]
print('DETACHED_ARM_SURFACES', json.dumps(part_summary))

armature = bpy.data.armatures.new('LiuKanshan_Skeleton')
rig = bpy.data.objects.new('LiuKanshan_Rig', armature)
bpy.context.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
rig.select_set(True)
mesh.select_set(False)
rig.show_in_front = True
armature.display_type = 'OCTAHEDRAL'
bpy.ops.object.mode_set(mode='EDIT')

def bone(name, head, tail, parent=None):
    b = armature.edit_bones.new(name)
    b.head, b.tail = head, tail
    if parent:
        b.parent = armature.edit_bones[parent]
    return b

bone('root', (0, 0, 0), (0, 0, .15))
bone('pelvis', (0, 0, .29), (0, 0, .43), 'root')
bone('spine', (0, 0, .43), (0, 0, .72), 'pelvis')
bone('head', (0, 0, .72), (0, 0, 1.06), 'spine')
for side, sign in [('L', 1), ('R', -1)]:
    bone(f'upper_arm.{side}', (sign*.267, 0, .61), (sign*.325, 0, .49), 'spine')
    bone(f'forearm.{side}', (sign*.325, 0, .49), (sign*.338, -.015, .365), f'upper_arm.{side}')
    bone(f'hand.{side}', (sign*.338, -.015, .365), (sign*.338, -.025, .31), f'forearm.{side}')
    bone(f'thigh.{side}', (sign*.112, 0, .29), (sign*.112, 0, .16), 'pelvis')
    bone(f'shin.{side}', (sign*.112, 0, .16), (sign*.112, 0, .055), f'thigh.{side}')
    bone(f'foot.{side}', (sign*.112, 0, .055), (sign*.112, -.11, .035), f'shin.{side}')
bone('tail', (0, .20, .39), (0, .38, .41), 'pelvis')
bpy.ops.object.mode_set(mode='OBJECT')
mesh.parent = rig
modifier = mesh.modifiers.new('LiuKanshan Skin', 'ARMATURE')
modifier.object = rig
# Linear skinning matches glTF's runtime deformation.
modifier.use_deform_preserve_volume = False
groups = {b.name: mesh.vertex_groups.new(name=b.name) for b in armature.bones}
counts = {name: 0 for name in groups}
max_sum_error = 0.0
for vertex in mesh.data.vertices:
    x, y, z = vertex.co
    side = 'L' if x >= 0 else 'R'
    weights = {}
    # The arms lie close to the torso. Restrict arm influence using the texture
    # rather than allowing automatic heat weights to drag the white belly.
    arm = arm_labels[vertex.index] != 0
    if arm:
        body = 0.0
        hand = 1 - smooth(.35, .405, z)
        upper = smooth(.46, .54, z)
        fore = max(0.0, 1 - upper - hand)
        weights = {f'upper_arm.{side}': upper*(1-body), f'forearm.{side}': fore*(1-body), f'hand.{side}': hand*(1-body), 'spine': body}
    elif z < .285 and abs(x) > .035:
        pelvis = smooth(.235, .285, z)
        foot = 1 - smooth(.045, .09, z)
        thigh = smooth(.12, .19, z)
        shin = max(0.0, 1 - foot - thigh)
        weights = {f'foot.{side}': foot*(1-pelvis), f'shin.{side}': shin*(1-pelvis), f'thigh.{side}': thigh*(1-pelvis), 'pelvis': pelvis}
    elif y > .265 and .30 < z < .54:
        tail = smooth(.265, .32, y)
        weights = {'tail': tail, 'pelvis': 1-tail}
    else:
        head = smooth(.65, .79, z)
        pelvis = (1-smooth(.36, .52, z)) * (1-head)
        weights = {'head': head, 'pelvis': pelvis, 'spine': max(0.0, 1-head-pelvis)}
    weights = {name: weight for name, weight in weights.items() if weight > .00001}
    total = sum(weights.values())
    assert total > 0, f'Unweighted vertex {vertex.index}'
    for name, weight in weights.items():
        groups[name].add([vertex.index], weight/total, 'REPLACE')
        counts[name] += 1
    max_sum_error = max(max_sum_error, abs(sum(weight/total for weight in weights.values()) - 1))

# Smooth the initial masks over actual mesh edges. The reconstructed mesh joins
# arms and torso, so a hard texture threshold would stretch isolated triangles.
import numpy as np
names = list(groups)
weights_array = np.zeros((len(mesh.data.vertices), len(names)), dtype=np.float64)
for vertex in mesh.data.vertices:
    for assignment in vertex.groups:
        weights_array[vertex.index, assignment.group] = assignment.weight
edges = np.empty(len(mesh.data.edges)*2, dtype=np.int32)
mesh.data.edges.foreach_get('vertices', edges)
edges = edges.reshape((-1,2))
a, b = edges[:,0], edges[:,1]
degree = np.bincount(np.concatenate([a,b]), minlength=len(mesh.data.vertices)).astype(float)
locked = np.array([arm_labels[v.index]==0 for v in mesh.data.vertices])
for iteration in range(45):
    average = np.zeros_like(weights_array)
    np.add.at(average, a, weights_array[b])
    np.add.at(average, b, weights_array[a])
    average /= np.maximum(degree[:,None],1)
    weights_array[~locked] = .3*weights_array[~locked] + .7*average[~locked]
# glTF supports four weights per vertex. Prune and normalize before export.
for index, row in enumerate(weights_array):
    largest = np.argsort(row)[-4:]
    keep = {int(k): float(row[k]) for k in largest if row[k]>.0001}
    total = sum(keep.values())
    for name in names:
        groups[name].remove([index])
    for k, weight in keep.items():
        groups[names[k]].add([index], weight/total, 'REPLACE')

scene = bpy.context.scene
scene.render.fps = 24
scene.frame_start, scene.frame_end = 1, 73
for pose in rig.pose.bones:
    pose.rotation_mode = 'QUATERNION'

def rotate(name, axis, degrees):
    pose = rig.pose.bones[name]
    local_axis = armature.bones[name].matrix_local.to_3x3().inverted() @ Vector(axis)
    pose.rotation_quaternion = Quaternion(local_axis.normalized(), math.radians(degrees))

def key(name, frame):
    rig.pose.bones[name].keyframe_insert(data_path='rotation_quaternion', frame=frame, group=name)

wave_keys = [(1,0,0,0), (16,-50,-60,0), (24,-50,-75,8), (32,-50,-50,-8), (40,-50,-75,8), (48,-50,-50,-8), (56,-50,-65,0), (73,0,0,0)]
for frame, upper, fore, hand in wave_keys:
    rotate('upper_arm.L', (0,1,0), upper)
    rotate('forearm.L', (0,1,0), fore)
    rotate('hand.L', (0,1,0), hand)
    rotate('head', (0,1,0), 0 if frame in (1,73) else -4)
    for name in ['upper_arm.L','forearm.L','hand.L','head']:
        key(name, frame)
action = rig.animation_data.action
action.name = 'Wave'

# Numerical skinning checks: posing must move the left arm, not the belly.
def evaluated_positions(frame):
    scene.frame_set(frame)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    evaluated = mesh.evaluated_get(depsgraph)
    temporary = evaluated.to_mesh()
    points = [v.co.copy() for v in temporary.vertices]
    evaluated.to_mesh_clear()
    return points

rest = evaluated_positions(1)
posed = evaluated_positions(24)
hand_indices = [v.index for v in mesh.data.vertices if v.co.x > .29 and .30 < v.co.z < .41]
belly_indices = [v.index for v in mesh.data.vertices if abs(v.co.x) < .12 and .42 < v.co.z < .58 and v.co.y < -.10]
hand_delta = max((posed[i]-rest[i]).length for i in hand_indices)
belly_delta = max((posed[i]-rest[i]).length for i in belly_indices)
assert hand_delta > .25, f'Wave too small: {hand_delta}'
assert belly_delta < .005, f'Belly deforms with arm: {belly_delta}'
white_torso = [v.index for v in mesh.data.vertices if arm_labels[v.index]==0 and .30<v.co.z<.60]
white_torso_delta = max((posed[i]-rest[i]).length for i in white_torso)
assert white_torso_delta < .005, f'Arm pulls white torso: {white_torso_delta}'
# Independent nod: keep arms at rest and pitch only the head bone.
wave_action = action
wave_action.use_fake_user = True
rig.animation_data.action = None
for pose in rig.pose.bones:
    pose.rotation_quaternion = Quaternion((1,0,0,0))
for frame, angle in [(1,0), (10,7), (18,0), (28,7), (38,0), (49,0)]:
    rotate('head', (1,0,0), angle)
    key('head', frame)
nod_action = rig.animation_data.action
nod_action.name = 'Nod'
nod_action.use_fake_user = True
nod_rest = evaluated_positions(1)
nod_pose = evaluated_positions(10)
head_indices = [v.index for v in mesh.data.vertices if v.co.z>.85]
nod_head_delta = max((nod_pose[i]-nod_rest[i]).length for i in head_indices)
nod_torso_delta = max((nod_pose[i]-nod_rest[i]).length for i in white_torso)
assert nod_head_delta > .04, f'Nod too small: {nod_head_delta}'
assert nod_torso_delta < .005, f'Nod pulls lower body: {nod_torso_delta}'
# Clamp Bezier handles so sampled glTF animation never overshoots the authored
# head/elbow angles between keys.
for authored_action in [wave_action, nod_action]:
    for layer in authored_action.layers:
        for strip in layer.strips:
            for channelbag in strip.channelbags:
                for curve in channelbag.fcurves:
                    for point in curve.keyframe_points:
                        point.handle_left_type = 'AUTO_CLAMPED'
                        point.handle_right_type = 'AUTO_CLAMPED'
scene.frame_set(1)
mesh.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
export_options = dict(filepath=str(OUTPUT), export_format='GLB', use_selection=True, export_animations=True, export_skins=True, export_animation_mode='ACTIONS', export_force_sampling=True, export_frame_range=True, export_yup=True)
properties = {p.identifier for p in bpy.ops.export_scene.gltf.get_rna_type().properties}
bpy.ops.export_scene.gltf(**{k:v for k,v in export_options.items() if k in properties})

# Save an editable .blend with camera and lighting for reviewing rest/wave poses.
world = bpy.data.worlds.new('Studio World') if not scene.world else scene.world
scene.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs[0].default_value = (.72,.76,.82,1)
world.node_tree.nodes['Background'].inputs[1].default_value = .45

def area(name, location, energy, size):
    data = bpy.data.lights.new(name, 'AREA');data.energy = energy;data.shape = 'DISK';data.size = size
    obj = bpy.data.objects.new(name,data);scene.collection.objects.link(obj);obj.location=location
    obj.rotation_euler = (Vector((0,0,.6))-obj.location).to_track_quat('-Z','Y').to_euler()
area('Key', (2,-3,4), 200, 3)
area('Fill', (-3,-1,2), 130, 3)
area('Rim', (0,3,3), 200, 2)
cam_data = bpy.data.cameras.new('Review Camera');cam = bpy.data.objects.new('Review Camera',cam_data);scene.collection.objects.link(cam)
cam.location = (1.7,-4,1.7);cam.rotation_euler=(Vector((0,0,.61))-cam.location).to_track_quat('-Z','Y').to_euler()
cam_data.type='ORTHO';cam_data.ortho_scale=1.65;scene.camera=cam
scene.render.engine='CYCLES';scene.cycles.device='CPU';scene.cycles.samples=16
scene.render.resolution_x=720;scene.render.resolution_y=720;scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
scene.view_settings.view_transform='AgX'
bpy.ops.file.pack_all()
# Open the editable file in material preview, with the mesh and rig selected.
for screen in bpy.data.screens:
    for space_area in screen.areas:
        if space_area.type=='VIEW_3D':
            space_area.spaces.active.region_3d.view_distance=2.3
            space_area.spaces.active.region_3d.view_location=Vector((0,0,.6))
            space_area.spaces.active.region_3d.view_rotation=cam.rotation_euler.to_quaternion()
scene.frame_set(1)
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ART/'liukanshan-rigged.blend'))
summary = dict(source=SOURCE.name, output=OUTPUT.name, bones=len(armature.bones), vertices=len(mesh.data.vertices), animation='Wave', animations=['Wave','Nod'], nod_head_movement=nod_head_delta, nod_torso_movement=nod_torso_delta, duration_seconds=73/24, initial_weighted_vertices=counts, maximum_weight_sum_error=max_sum_error, hand_movement=hand_delta, belly_movement=belly_delta, white_torso_movement=white_torso_delta, shoulder_height=.61, arm_surface_parts=part_summary)
(ART/'rig-report.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2)+'\n')
print('RIG_REPORT',json.dumps(summary))
for name,frame,clip in [('rest',1,wave_action),('wave',24,wave_action),('nod',10,nod_action)]:
    rig.animation_data.action = clip
    for pose in rig.pose.bones:
        pose.rotation_quaternion = Quaternion((1,0,0,0))
    scene.frame_set(frame);scene.render.filepath=str(PREVIEWS/f'{name}.png');bpy.ops.render.render(write_still=True)
print('RIG_COMPLETE',str(OUTPUT))
