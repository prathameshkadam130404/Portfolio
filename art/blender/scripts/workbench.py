"""Build a separate editable scene from bench.mjs. All source lengths are mm."""
import bpy, math, base64, json
from pathlib import Path
from mathutils import Matrix, Vector
from array import array

root = Path(__file__).resolve().parents[3]
data = json.loads((root/".astro/board.json").read_text())
sc = bpy.data.scenes.new("After Hours | Workbench")
sc.render.resolution_x,sc.render.resolution_y=1664,936
sc.render.fps=24
sc.frame_end=len(data['frames'])
sc.world=bpy.data.worlds.new("Pune evening")
sc.world.color=(.037,.042,.089)
sc.render.engine="CYCLES"
sc.cycles.samples=24
sc.cycles.use_denoising=True
sc.view_settings.view_transform='AgX'
def obj(name,dat=None):
    o=bpy.data.objects.new(name,dat)
    sc.collection.objects.link(o)
    return o
def mat(a):
    return Matrix([a[i:i+4] for i in range(0,16,4)]).transposed()
def unpack(a,t):
    result=array(t)
    result.frombytes(base64.b64decode(a))
    return result
pivot=obj('Workbench · mm')
pivot.rotation_euler.x=math.pi/2
pivot.scale=(.001,)*3
parts={'':pivot}
atlas=bpy.data.images.load(str(root/'public/bench/print.webp'),check_existing=False)
atlas.name='After Hours | printed plates'
atlas.pack()
materials={}
def material(key):
    if key in materials:return materials[key]
    k,has_print,*rgb=key
    m=bpy.data.materials.new('After Hours · '+data['finishes'][k]+(' / Prints' if has_print else ''))
    m.use_nodes=True
    tree=m.node_tree
    bs=tree.nodes.get("Principled BSDF")
    color=[(c/255.)**2.2 for c in rgb]+[1.]
    m.diffuse_color=color
    bs.inputs['Base Color'].default_value=color
    bs.inputs['Roughness'].default_value=[.72,.33,.27,.31,.75,.52,.83,.86,.69,.45,.25,.4,.19][k]
    bs.inputs['Metallic'].default_value={0:.56,1:1,2:1,12:1}.get(k,0)
    if k==3:bs.inputs['Coat Weight'].default_value=.43
    if k==10:
        bs.inputs['Emission Color'].default_value=color
        bs.inputs['Emission Strength'].default_value=3
    if has_print:
        tex=tree.nodes.new('ShaderNodeTexImage')
        tex.image=atlas
        tex.location=(-520,480)
        tree.links.new(tex.outputs['Color'],bs.inputs['Base Color'])
    if k in (0,3,5,6,7,8):
        n=tree.nodes.new('ShaderNodeTexNoise')
        n.location=(-720,-240)
        n.inputs['Scale'].default_value={0:40,3:29,5:16,6:119,7:210,8:105}[k]
        bump=tree.nodes.new('ShaderNodeBump')
        bump.location=(-390,-200)
        bump.inputs['Strength'].default_value=.22 if k==0 else .096
        bump.inputs['Distance'].default_value=.0006
        tree.links.new(n.outputs['Fac'],bump.inputs['Height'])
        tree.links.new(bump.outputs['Normal'],bs.inputs['Normal'])
    materials[key]=m
    return m

for o in data['objects']:
    node=obj(o['name'])
    node.parent=parts[o['parent']]
    node.matrix_local=mat(o['local'])
    parts[o['name']]=node
for name,raw,indices in data['shapes']:
    f=unpack(raw,'f')
    t=unpack(indices,'I')
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(list(zip(f[0::15],f[1::15],f[2::15])),[],list(zip(*[iter(t)]*3)))
    uv=mesh.uv_layers.new(name='Printed sheets')
    uv.data.foreach_set('uv',array('f',(a for idx in t for a in [f[idx*15+12],1-f[idx*15+13]])))
    slots={}
    ids=[]
    for offset in t[::3]:
        i=offset*15
        key=(int(f[i+11]),f[i+14]>=0,*[round(v*255) for v in f[i+6:i+9]])
        if key not in slots:
            slots[key]=len(slots)
            mesh.materials.append(material(key))
        ids.append(slots[key])
    mesh.polygons.foreach_set('material_index',ids)
    mesh.update()
    mesh.normals_split_custom_set_from_vertices(list(zip(f[3::15],f[4::15],f[5::15])))
    piece=obj(name+' · mesh',mesh)
    piece.parent=parts[name]
def area(name,p,aim,power,size,col):
    o=obj(name,bpy.data.lights.new(name,'AREA'))
    o.location=p
    o.rotation_euler=(Vector(aim)-Vector(p)).to_track_quat('-Z','Y').to_euler()
    o.data.energy=power
    o.data.shape='DISK'
    o.data.size=size
    o.data.color=col
area("Task light",(-1.01,-.63,1.12),(-.37,0,.36),42,.32,(1,.57,.29))
area("Cool bounce",(.97,-.58,.97),(.4,0,.36),27,.78,(.36,.47,1))
area("Bench fill",(-.12,-1.3,.39),(0,0,.35),9,.95,(1,.84,.76))
cam=obj('Pin tour',bpy.data.cameras.new('Pin tour'))
sc.camera=cam
cam.parent=pivot
cam.data.lens=cam.data.sensor_width/(2*(16/9)*math.tan(math.radians(18)))
cam.data.clip_start=.004
cam.data.clip_end=20
cam.rotation_mode='QUATERNION'
for frame,record in enumerate(data['frames'],1):
    cam.matrix_local=mat(record['matrix'])
    cam.data.shift_x=-record['shift']/2
    cam.keyframe_insert(data_path='location',frame=frame)
    cam.keyframe_insert(data_path='rotation_quaternion',frame=frame)
    cam.data.keyframe_insert(data_path='shift_x',frame=frame)
for i,s in enumerate(data['shots'][:11]):
    sc.timeline_markers.new(s['key'],frame=i*24+1)
fan=parts['Cooling fan']
for f in (1,sc.frame_end):
    fan.rotation_euler.y=f*1.4/24
    fan.keyframe_insert(data_path='rotation_euler',frame=f)
sc.frame_set(1)
bpy.data.libraries.write(str(root/'art/blender/Workbench.blend'),{sc},fake_user=True,compress=True)
print(sc.name,len(sc.objects),len(materials),sc.frame_end,atlas.size[:],bool(atlas.packed_file))
