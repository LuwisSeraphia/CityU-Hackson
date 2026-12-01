"""Build the LiuKanshan humanoid from the inspected scene, preserving source objects.
Blender 5.1: blender LiuKanshan_original_backup.blend --background --python create_rig.py
Set RIG_PHASE to separate, skeleton, bind, or export when executing incrementally.
Coordinates: Z up, -Y forward; +X is character left. Units preserve the source.
"""
import bpy, bmesh, json, math, os
from pathlib import Path
from array import array
from mathutils import Vector, Matrix
SCRIPT_DIR=Path(__file__).resolve().parent
OUT=Path(os.environ.get('LIUKANSHAN_RIG_OUTPUT',str(SCRIPT_DIR)))
(OUT/'previews').mkdir(parents=True,exist_ok=True)
COLLECTION='LiuKanshan Humanoid'
RIG='Character_Rig'

def pause():
    for w in bpy.context.window_manager.windows:
        if w.screen.is_animation_playing:
            with bpy.context.temp_override(window=w):bpy.ops.screen.animation_cancel(restore_frame=False)

def dump(name,data):
    (OUT/name).write_text(json.dumps(data,ensure_ascii=False,indent=2))

def view(bones=False):
    for w in bpy.context.window_manager.windows:
        for area in w.screen.areas:
            if area.type=='VIEW_3D':
                s=area.spaces.active;s.shading.type='MATERIAL';s.overlay.show_bones=bones;s.overlay.show_relationship_lines=False
                s.region_3d.view_rotation=Vector((.6,-3,.65)).to_track_quat('Z','Y')
                s.region_3d.view_location=Vector((0,0,.56));s.region_3d.view_distance=1.85

def new_object(name, bm, materials):
    layer=bm.verts.layers.deform.active
    if layer is not None:bm.verts.layers.deform.remove(layer)
    mesh=bpy.data.meshes.new(name+' Mesh');bm.to_mesh(mesh);mesh.update()
    for mat in materials:mesh.materials.append(mat)
    obj=bpy.data.objects.new(name,mesh);bpy.data.collections[COLLECTION].objects.link(obj)
    if not mesh.vertices:raise RuntimeError('Empty part: '+name)
    # Explicit origins, without changing any world-space surface coordinates.
    center=sum((v.co for v in mesh.vertices),Vector())/len(mesh.vertices)
    mesh.transform(Matrix.Translation(-center));obj.location=center
    obj['rest_origin']=list(center)
    return obj

def source_bmesh(name):
    source=bpy.data.objects[name]
    bm=bmesh.new();bm.from_mesh(source.data)
    for v in bm.verts:v.co=source.matrix_world@v.co
    return bm,list(source.data.materials)

def cap(bm,edges,material):
    if edges:
        for f in bmesh.ops.holes_fill(bm,edges=edges,sides=0).get('faces',[]):
            f.material_index=material;f.smooth=False
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))

def clip(source,low=None,high=None,cap_index=0):
    bm=source.copy()
    for z,lower in [(low,True),(high,False)]:
        if z is None:continue
        bmesh.ops.bisect_plane(bm,geom=list(bm.verts)+list(bm.edges)+list(bm.faces),dist=1e-7,plane_co=(0,0,z),plane_no=(0,0,1),clear_inner=lower,clear_outer=not lower)
        cut=[e for e in bm.edges if len(e.link_faces)==1 and all(abs(v.co.z-z)<2e-6 for v in e.verts)]
        cap(bm,cut,cap_index)
    return bm

def preserve_surface_normals():
    bpy.context.view_layer.update()
    from mathutils.kdtree import KDTree
    mapping={'Character_Body':'LiuKanshan_Torso','Character_Neck':'LiuKanshan_Torso','Character_Head':'LiuKanshan_Torso','Character_Nose':'LiuKanshan_Torso','Left_Eye':'LiuKanshan_Torso','Right_Eye':'LiuKanshan_Torso','Left_UpperLeg':'LiuKanshan_Leg.L','Left_Foot':'LiuKanshan_Leg.L','Right_UpperLeg':'LiuKanshan_Leg.R','Right_Foot':'LiuKanshan_Leg.R','Left_Ankle':'LiuKanshan_Leg.L','Right_Ankle':'LiuKanshan_Leg.R'}
    for name,src in mapping.items():
        obj=bpy.data.objects[name];source=bpy.data.objects[src];source.data.update()
        kd=KDTree(len(source.data.vertices))
        for v in source.data.vertices:kd.insert(source.matrix_world@v.co,v.index)
        kd.balance();normals=[]
        for poly in obj.data.polygons:
            if len(poly.vertices)>4:poly.use_smooth=False
            if not poly.use_smooth and name in {'Character_Nose','Left_Eye','Right_Eye'}:poly.material_index=1
        for loop in obj.data.loops:
            v=obj.data.vertices[loop.vertex_index];_,i,_=kd.find(obj.matrix_world@v.co)
            normals.append(tuple(source.data.vertices[i].normal))
        obj.data.normals_split_custom_set(normals);obj.data.update()

def separate():
    pause()
    if bpy.data.collections.get(COLLECTION):raise RuntimeError('Humanoid collection already exists; open the original backup to rebuild.')
    oldrig=bpy.data.objects['LiuKanshan_Rig']
    oldrig.animation_data.action=None;oldrig.data.pose_position='REST'
    bpy.context.scene.frame_set(1);bpy.context.view_layer.update()
    col=bpy.data.collections.new(COLLECTION);bpy.context.scene.collection.children.link(col)
    torso=bpy.data.objects['LiuKanshan_Torso'];mesh=torso.data
    image=next(n.image for n in mesh.materials[0].node_tree.nodes if n.type=='TEX_IMAGE' and n.image)
    w,h=image.size;pixels=array('f',[0.])*(w*h*4);image.pixels.foreach_get(pixels)
    uvs=mesh.uv_layers.active.data
    labels=[]
    for poly in mesh.polygons:
        c=poly.center;label=0
        if c.z>.70 and c.y<-.12:
            values=[]
            for li in poly.loop_indices:
                uv=uvs[li].uv
                offset=(min(h-1,int((uv.y%1)*h))*w+min(w-1,int((uv.x%1)*w)))*4
                values.append(sum(pixels[offset:offset+3])/3)
            shade=sum(values)/len(values)
            if shade<.40:
                if abs(c.x)<.13 and c.y<-.285:label=1
                elif .14<c.x<.205 and .80<c.z<.92:label=2
                elif -.205<c.x<-.14 and .80<c.z<.92:label=3
        labels.append(label)
    bm,mats=source_bmesh(torso.name);bm.faces.ensure_lookup_table()
    feature=bm.faces.layers.int.new('feature')
    for face in bm.faces:face[feature]=labels[face.index]
    for index,name in [(1,'Character_Nose'),(2,'Left_Eye'),(3,'Right_Eye')]:
        piece=bm.copy();tag=piece.faces.layers.int['feature']
        bmesh.ops.delete(piece,geom=[f for f in piece.faces if f[tag]!=index],context='FACES')
        bmesh.ops.delete(piece,geom=[v for v in piece.verts if not v.link_faces],context='VERTS')
        cap(piece,[e for e in piece.edges if len(e.link_faces)==1],0)
        new_object(name,piece,mats);piece.free()
    bmesh.ops.delete(bm,geom=[f for f in bm.faces if f[feature]!=0],context='FACES')
    bmesh.ops.delete(bm,geom=[v for v in bm.verts if not v.link_faces],context='VERTS')
    cap(bm,[e for e in bm.edges if len(e.link_faces)==1],2)
    for name,low,high in [('Character_Body',None,.67),('Character_Neck',.67,.75),('Character_Head',.75,None)]:
        part=clip(bm,low,high,2);new_object(name,part,mats);part.free()
    bm.free()
    mapping=[('LiuKanshan_Arm.L','Left_UpperArm'),('LiuKanshan_Arm.R','Right_UpperArm'),('LiuKanshan_Hand.L','Left_Hand'),('LiuKanshan_Hand.R','Right_Hand')]
    for src,name in mapping:
        bm,mats=source_bmesh(src);obj=new_object(name,bm,mats);bm.free()
        if 'UpperArm' in name:
            sub=obj.modifiers.new('Round arm surface','SUBSURF');sub.levels=1;sub.render_levels=2
    for side,src in [('Left','LiuKanshan_Leg.L'),('Right','LiuKanshan_Leg.R')]:
        bm,mats=source_bmesh(src)
        for name,low,high in [(side+'_UpperLeg',.085,None),(side+'_Ankle',.05,.085),(side+'_Foot',None,.05)]:
            piece=clip(bm,low,high,1);new_object(name,piece,mats);piece.free()
        bm.free()
    # Every preexisting object is preserved in place, only its visibility changes.
    for obj in bpy.context.scene.objects:
        if obj.type in {'MESH','ARMATURE'} and obj.name not in col.objects:
            obj.hide_set(True);obj.hide_render=True
    for obj in col.objects:obj['source_preserved']=True
    preserve_surface_normals()
    bpy.ops.object.select_all(action='DESELECT')
    view()
    report=[{'name':o.name,'vertices':len(o.data.vertices),'dimensions':list(o.dimensions),'origin':list(o.location),'materials':[m.name for m in o.data.materials]} for o in col.objects]
    dump('separation.json',report)
    bpy.context.scene['humanoid_phase']='separated'
    print(json.dumps({'phase':'separation','objects':report},ensure_ascii=False))

BONES=[('Root',None,(0,0,0),(0,0,.12)),('Hips','Root',(0,0,.285),(0,0,.43)),('Spine','Hips',(0,0,.43),(0,0,.67)),('Neck','Spine',(0,0,.67),(0,0,.71)),('Head','Neck',(0,0,.71),(0,0,1.06))]
for side,sign in [('Left',1),('Right',-1)]:
    BONES.extend([(side+'Shoulder','Spine',(sign*.09,0,.615),(sign*.267,.005,.615)),(side+'UpperArm',side+'Shoulder',(sign*.267,.005,.615),(sign*.341,-.006,.49)),(side+'LowerArm',side+'UpperArm',(sign*.341,-.006,.49),(sign*.368,-.027,.37)),(side+'Hand',side+'LowerArm',(sign*.368,-.027,.37),(sign*.368,-.04,.32)),(side+'UpperLeg','Hips',(sign*.112,0,.265),(sign*.122,0,.16)),(side+'LowerLeg',side+'UpperLeg',(sign*.122,0,.16),(sign*.124,-.01,.068)),(side+'Foot',side+'LowerLeg',(sign*.124,-.01,.068),(sign*.124,-.12,.025))])

def skeleton():
    pause()
    if bpy.data.objects.get(RIG):raise RuntimeError('Character_Rig already exists')
    data=bpy.data.armatures.new('Character Skeleton');rig=bpy.data.objects.new(RIG,data)
    bpy.data.collections[COLLECTION].objects.link(rig)
    bpy.ops.object.select_all(action='DESELECT');rig.select_set(True);bpy.context.view_layer.objects.active=rig
    bpy.ops.object.mode_set(mode='EDIT')
    for name,parent,head,tail in BONES:
        bone=data.edit_bones.new(name);bone.head=head;bone.tail=tail
        if parent:bone.parent=data.edit_bones[parent]
        bone.use_connect=False
        bone.align_roll(Vector((0,-1,0)))
    bpy.ops.object.mode_set(mode='OBJECT')
    rig.show_in_front=True;data.display_type='OCTAHEDRAL';rig['forward_axis']='-Y';rig['up_axis']='Z'
    view(True);bpy.context.scene['humanoid_phase']='skeleton'
    dump('skeleton.json',[{'name':b.name,'parent':b.parent.name if b.parent else None,'head':list(b.head_local),'tail':list(b.tail_local)} for b in data.bones])
    print(json.dumps({'phase':'skeleton','bones':len(data.bones)}))

def smooth(a,b,x):
    t=max(0,min(1,(x-a)/(b-a)));return t*t*(3-2*t)

def rigid(obj,bone,rig):
    bpy.context.view_layer.update()
    world=obj.matrix_world.copy();obj.parent=rig;obj.parent_type='BONE';obj.parent_bone=bone
    bpy.context.view_layer.update();obj.matrix_world=world
    obj['binding']='rigid bone parent';obj['bone']=bone

def skin(obj,rig,weights):
    bpy.context.view_layer.update()
    world=obj.matrix_world.copy();obj.parent=rig;obj.matrix_world=world
    # New objects start without vertex groups. Build explicit names and weights.
    for vertex in obj.data.vertices:
        co=obj.matrix_world@vertex.co
        values={name:w for name,w in weights(co).items() if w>1e-8};total=sum(values.values())
        if total<=0:raise RuntimeError('Unweighted vertex')
        for name,weight in values.items():
            group=obj.vertex_groups.get(name) or obj.vertex_groups.new(name=name)
            group.add([vertex.index],weight/total,'REPLACE')
    mod=obj.modifiers.new('Humanoid Skin','ARMATURE');mod.object=rig;mod.use_deform_preserve_volume=False
    # Deform before smoothing so the exported vertex positions match Blender.
    if len(obj.modifiers)>1:
        bpy.context.view_layer.objects.active=obj
        bpy.ops.object.modifier_move_up(modifier=mod.name)
    obj['binding']='normalized armature weights'

def bind():
    rig=bpy.data.objects[RIG];col=bpy.data.collections[COLLECTION]
    rigid_map={'Character_Body':'Spine','Character_Head':'Head','Left_Eye':'Head','Right_Eye':'Head','Character_Nose':'Head','Left_Hand':'LeftHand','Right_Hand':'RightHand','Left_Foot':'LeftFoot','Right_Foot':'RightFoot'}
    for name,bone in rigid_map.items():rigid(bpy.data.objects[name],bone,rig)
    def neck_weights(co):
        head=smooth(.67,.75,co.z);return {'Spine':1-head,'Head':head}
    skin(bpy.data.objects['Character_Neck'],rig,neck_weights)
    for side in ['Left','Right']:
        def arm_weights(co,side=side):
            upper=smooth(.455,.53,co.z);return {side+'UpperArm':upper,side+'LowerArm':1-upper}
        skin(bpy.data.objects[side+'_UpperArm'],rig,arm_weights)
        def leg_weights(co,side=side):
            thigh=smooth(.115,.20,co.z);return {side+'UpperLeg':thigh,side+'LowerLeg':1-thigh}
        skin(bpy.data.objects[side+'_UpperLeg'],rig,leg_weights)
        def ankle_weights(co,side=side):
            foot=1-smooth(.05,.085,co.z);return {side+'LowerLeg':1-foot,side+'Foot':foot}
        skin(bpy.data.objects[side+'_Ankle'],rig,ankle_weights)
    view(False);rig.select_set(False);rig.show_in_front=False
    bpy.context.scene['humanoid_phase']='bound'
    dump('binding.json',[{'name':o.name,'binding':o.get('binding'),'bone':o.get('bone'),'groups':[g.name for g in o.vertex_groups]} for o in col.objects if o.type=='MESH'])
    print(json.dumps({'phase':'binding','rigid_meshes':len(rigid_map),'skinned_meshes':7}))

def export():
    pause();rig=bpy.data.objects[RIG]
    if rig.animation_data and rig.animation_data.action is None and bpy.data.actions.get('Rig_Test'):
        rig.animation_data.action=bpy.data.actions['Rig_Test']
    for p in rig.pose.bones:
        p.rotation_mode='QUATERNION';p.rotation_quaternion=(1,0,0,0);p.location=(0,0,0);p.scale=(1,1,1)
    bpy.context.scene.frame_set(1);bpy.context.view_layer.update()
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.data.collections[COLLECTION].objects:o.select_set(True)
    bpy.context.view_layer.objects.active=rig
    bpy.ops.export_scene.gltf(filepath=str(OUT/'LiuKanshan_rigged.glb'),export_format='GLB',use_selection=True,export_animations=True,export_animation_mode='ACTIVE_ACTIONS',export_nla_strips_merged_animation_name='Rig_Test',export_skins=True,export_yup=True,export_extras=True,export_apply=False,export_def_bones=True)
    bpy.ops.object.select_all(action='DESELECT');view(False)
    bpy.context.scene['humanoid_phase']='exported'
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'LiuKanshan_rigged.blend'))
    print(json.dumps({'phase':'export','blend':str(OUT/'LiuKanshan_rigged.blend'),'glb':str(OUT/'LiuKanshan_rigged.glb')}))

phase=globals().get('RIG_PHASE','all')
if phase=='all':
    for fn in [separate,skeleton,bind]:fn()
    hand_script=SCRIPT_DIR/'rebuild_hands.py'
    if hand_script.exists():exec(compile(hand_script.read_text(),str(hand_script),'exec'),{'__file__':str(hand_script)})
    test_script=SCRIPT_DIR/'rig_test.py'
    if test_script.exists():exec(compile(test_script.read_text(),str(test_script),'exec'),{'__file__':str(test_script)})
    export()
else:
    {'separate':separate,'skeleton':skeleton,'bind':bind,'export':export,'helpers':lambda:None}[phase]()
