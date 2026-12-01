import bpy,json
from pathlib import Path
from mathutils import Vector
OUT=Path('/Users/liyijun/Desktop/CityU-Hackson/packages/tree-js/art/humanoid-rig')

def islands(obj):
 mesh=obj.data
 parents=list(range(len(mesh.vertices)))
 def root(a):
  while parents[a]!=a:
   parents[a]=parents[parents[a]];a=parents[a]
  return a
 for e in mesh.edges:
  a,b=map(root,e.vertices)
  if a!=b:parents[b]=a
 parts={}
 for v in mesh.vertices:parts.setdefault(root(v.index),[]).append(v)
 result=[]
 for vs in parts.values():
  result.append({'vertices':len(vs),'min':[min(v.co[i] for v in vs) for i in range(3)],'max':[max(v.co[i] for v in vs) for i in range(3)]})
 return sorted(result,key=lambda a:-a['vertices'])
report={'file':bpy.data.filepath,'frame':bpy.context.scene.frame_current,'objects':[],'collections':[]}
for c in bpy.data.collections:
 report['collections'].append({'name':c.name,'hide_viewport':c.hide_viewport,'hide_render':c.hide_render,'objects':[o.name for o in c.objects]})
for o in bpy.context.scene.objects:
 row={'name':o.name,'type':o.type,'location':list(o.location),'world_origin':list(o.matrix_world.translation),'rotation_euler':list(o.rotation_euler),'scale':list(o.scale),'dimensions':list(o.dimensions),'visible':o.visible_get(),'hide_render':o.hide_render,'parent':o.parent.name if o.parent else None,'collections':[c.name for c in o.users_collection]}
 if o.type=='MESH':
  row.update({'vertices':len(o.data.vertices),'polygons':len(o.data.polygons),'islands':islands(o),'materials':[m.name if m else None for m in o.data.materials],'modifiers':[{'type':m.type,'name':m.name,'object':m.object.name if m.type=='ARMATURE' and m.object else None} for m in o.modifiers]})
 if o.type=='ARMATURE':row['bones']=[{'name':b.name,'parent':b.parent.name if b.parent else None,'head':list(b.head_local),'tail':list(b.tail_local)} for b in o.data.bones]
 report['objects'].append(row)
(OUT/'inspection.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
print(json.dumps({'file':report['file'],'objects':[{'name':r['name'],'type':r['type'],'visible':r['visible'],'dimensions':r['dimensions'],'island_counts':[i['vertices'] for i in r.get('islands',[])]} for r in report['objects']]},ensure_ascii=False))
