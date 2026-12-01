"""Rebuild mirrored complete cartoon hands and smooth arms on Character_Rig.
Each hand is a single closed mesh with a palm, four fingers, thumb, and wrist.
Previous geometry is archived; the existing 19-bone humanoid rig is retained.
Run after create_rig.py's bind stage, or against the saved humanoid project.
"""
import bpy,bmesh,math,json
from pathlib import Path
from mathutils import Vector,Matrix
BASE=Path(__file__).resolve().parent
ns={'__file__':str(BASE/'create_rig.py'),'RIG_PHASE':'helpers'}
exec(compile((BASE/'create_rig.py').read_text(),str(BASE/'create_rig.py'),'exec'),ns)
ns['pause']()
rig=bpy.data.objects['Character_Rig']
previous=rig.animation_data.action if rig.animation_data else None
if rig.animation_data:rig.animation_data.action=None
for p in rig.pose.bones:p.rotation_quaternion=(1,0,0,0);p.location=(0,0,0);p.scale=(1,1,1)
bpy.context.scene.frame_set(1);bpy.context.view_layer.update()
if bpy.data.collections.get('Previous Incomplete Hands'):
    raise RuntimeError('Hands have already been rebuilt; open the pre-rebuild backup to repeat.')
archive=bpy.data.collections.new('Previous Incomplete Hands');bpy.context.scene.collection.children.link(archive)
archive.hide_viewport=True;archive.hide_render=True
for name in ['Left_Hand','Right_Hand','Left_UpperArm','Right_UpperArm']:
    old=bpy.data.objects[name]
    for c in list(old.users_collection):c.objects.unlink(old)
    archive.objects.link(old);old.name='PreHands_'+name;old.hide_render=True;old.hide_set(True)
material=bpy.data.materials['LiuKanshan Arm Matte Black']

def ellipsoid(bm,center,radii):
    matrix=Matrix.Translation(Vector(center))@Matrix.Diagonal(Vector((*radii,1)))
    bmesh.ops.create_uvsphere(bm,u_segments=20,v_segments=12,radius=1,matrix=matrix)

def capsule(bm,a,b,radius):
    a,b=Vector(a),Vector(b);direction=b-a
    transform=Matrix.Translation((a+b)*.5)@direction.to_track_quat('Z','Y').to_matrix().to_4x4()
    bmesh.ops.create_cone(bm,cap_ends=True,cap_tris=False,segments=16,radius1=radius,radius2=radius,depth=direction.length,matrix=transform)
    ellipsoid(bm,a,(radius,)*3);ellipsoid(bm,b,(radius,)*3)

# Build one full hand, then mirror it exactly across the character centerline.
bm=bmesh.new();cx=.368;cy=-.027
ellipsoid(bm,(cx,cy,.337),(.038,.024,.040))
capsule(bm,(cx,cy,.389),(cx,cy,.355),.025)
for offset,length in [(-.027,.034),(-.009,.048),(.009,.045),(.027,.035)]:
    base=(cx+offset,cy,.313)
    middle=(cx+offset*1.12,cy-.004,.313-length*.55)
    tip=(cx+offset*1.16,cy-.010,.313-length)
    capsule(bm,base,middle,.009)
    capsule(bm,middle,tip,.0087)
# Thumb grows from the inner side of the palm with a distinct, rounded tip.
capsule(bm,(cx-.027,cy-.002,.344),(cx-.048,cy-.006,.330),.013)
capsule(bm,(cx-.048,cy-.006,.330),(cx-.058,cy-.012,.311),.0115)
# Correct anatomical handedness: thumb rests outward, then faces inward when raised.
for vertex in bm.verts:vertex.co.x=2*cx-vertex.co.x
bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
left=ns['new_object']('Left_Hand',bm,[material]);bm.free()
bpy.ops.object.select_all(action='DESELECT');left.select_set(True);bpy.context.view_layer.objects.active=left
voxel=left.modifiers.new('Fuse palm and all five digits','REMESH');voxel.mode='VOXEL';voxel.voxel_size=.0018;voxel.use_smooth_shade=True
bpy.ops.object.modifier_apply(modifier=voxel.name)
smooth=left.modifiers.new('Smooth complete hand','SMOOTH');smooth.factor=.65;smooth.iterations=4
bpy.ops.object.modifier_apply(modifier=smooth.name)
for p in left.data.polygons:p.use_smooth=True
# The remesher changes the mesh center slightly; retain the original object origin.
bpy.context.view_layer.update()
bm=bmesh.new();bm.from_mesh(left.data)
for v in bm.verts:
    co=left.matrix_world@v.co;co.x=-co.x;v.co=co
bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
right=ns['new_object']('Right_Hand',bm,[material]);bm.free()
for p in right.data.polygons:p.use_smooth=True
for side,obj in [('Left',left),('Right',right)]:
    ns['rigid'](obj,side+'Hand',rig)
    obj['design']='complete palm, four fingers, thumb, fused wrist'
    obj['digits']=5

for side,sign in [('Left',1),('Right',-1)]:
    verts=[];faces=[];rings=40;steps=24
    def center(t):
        # Quadratic curve gives a smooth elbow silhouette and embedded shoulder.
        p0=Vector((sign*.252,.005,.626));p1=Vector((sign*.350,.003,.501));p2=Vector((sign*.368,-.027,.374))
        return (1-t)**2*p0+2*(1-t)*t*p1+t*t*p2
    for ring in range(rings):
        t=ring/(rings-1);c=center(t)
        tangent=(center(min(1,t+.001))-center(max(0,t-.001))).normalized()
        u=tangent.cross(Vector((0,1,0))).normalized();v=tangent.cross(u).normalized()
        r=(.033*(1-t)+.025*t)+.003*math.sin(math.pi*t)
        r*=.55+.45*min(1,t/.065)
        for j in range(steps):
            a=j*math.tau/steps;verts.append(c+r*(math.cos(a)*u+math.sin(a)*v))
    for i in range(rings-1):
        for j in range(steps):
            a=i*steps+j;b=i*steps+(j+1)%steps;faces.append((a,b,b+steps,a+steps))
    faces.extend([tuple(reversed(range(steps))),tuple((rings-1)*steps+j for j in range(steps))])
    mesh=bpy.data.meshes.new(side+' Smooth Arm');mesh.from_pydata(verts,[],faces);mesh.update()
    bm=bmesh.new();bm.from_mesh(mesh);bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    arm=ns['new_object'](side+'_UpperArm',bm,[material]);bm.free();bpy.data.meshes.remove(mesh)
    for p in arm.data.polygons:p.use_smooth=len(p.vertices)==4
    def weights(co,side=side):
        upper=ns['smooth'](.455,.53,co.z)
        hand=1-ns['smooth'](.374,.399,co.z)
        return {side+'UpperArm':upper,side+'LowerArm':max(0,1-upper-hand),side+'Hand':hand}
    ns['skin'](arm,rig,weights)
    sub=arm.modifiers.new('Smooth arm silhouette','SUBSURF');sub.levels=1;sub.render_levels=2
    arm['design']='closed smooth arm with blended elbow and wrist'

report=[]
for name in ['Left_Hand','Right_Hand','Left_UpperArm','Right_UpperArm']:
    obj=bpy.data.objects[name];bm=bmesh.new();bm.from_mesh(obj.data)
    boundary=sum(e.is_boundary for e in bm.edges)
    nonmanifold=sum(not e.is_manifold for e in bm.edges)
    remaining=set(bm.verts);islands=0
    while remaining:
        todo=[remaining.pop()];islands+=1
        while todo:
            v=todo.pop()
            for edge in v.link_edges:
                other=edge.other_vert(v)
                if other in remaining:remaining.remove(other);todo.append(other)
    bm.free()
    assert boundary==0 and nonmanifold==0 and islands==1,(name,boundary,nonmanifold,islands)
    report.append({'name':name,'vertices':len(obj.data.vertices),'boundary_edges':boundary,'nonmanifold_edges':nonmanifold,'geometry_islands':islands,'digits':obj.get('digits')})
if previous:rig.animation_data.action=previous
bpy.context.scene.frame_set(1);bpy.context.view_layer.update()
bpy.ops.object.select_all(action='DESELECT');ns['view'](False)
ns['dump']('hand_rebuild_report.json',report)
print(json.dumps({'complete_hands':True,'checks':report}))
