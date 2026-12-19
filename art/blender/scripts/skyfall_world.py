"""SkyFall world: one screen split into the three layers the assistant reads, as glass panes in a dusk sky.
Run in Blender 5.3 (via MCP: exec with __file__ set). Builds scene "SkyFall" and renders to art/blender/skyfall/render/:
sky.png (backdrop) and pane-a/b/c.png (each pane alone, transparent). Textures come from skyfall_panes.mjs."""
import bpy, math, os
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'skyfall'))
OUT = os.path.join(ROOT, 'render'); os.makedirs(OUT, exist_ok=True)

sc = bpy.data.scenes.get('SkyFall') or bpy.data.scenes.new('SkyFall')
bpy.context.window.scene = sc
for o in list(sc.collection.all_objects): bpy.data.objects.remove(o, do_unlink=True)
sc.render.engine = 'BLENDER_EEVEE'
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'

def link(o): sc.collection.objects.link(o); return o

# ---- sky: a far plane painted in steps: indigo zenith, violet band, ember horizon, cloud masses cut from noise
def sky_material():
    m = bpy.data.materials.get('SkyFallSky') or bpy.data.materials.new('SkyFallSky'); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear(); N = nt.nodes.new; L = nt.links.new
    coord = N('ShaderNodeTexCoord'); sep = N('ShaderNodeSeparateXYZ'); L(coord.outputs['UV'], sep.inputs[0])
    ramp = N('ShaderNodeValToRGB'); L(sep.outputs['Y'], ramp.inputs[0]); cr = ramp.color_ramp
    cr.elements[0].position = .0; cr.elements[0].color = (.95, .40, .17, 1)
    cr.elements[1].position = 1.; cr.elements[1].color = (.012, .016, .07, 1)
    for pos, col in [(.22, (.55, .16, .3, 1)), (.5, (.09, .05, .22, 1))]:
        e = cr.elements.new(pos); e.color = col
    noise = N('ShaderNodeTexNoise'); noise.inputs['Scale'].default_value = 3.2; noise.inputs['Detail'].default_value = 7
    noise.inputs['Roughness'].default_value = .6
    mp = N('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1, 2.6, 1); L(coord.outputs['UV'], mp.inputs[0]); L(mp.outputs[0], noise.inputs['Vector'])
    band = N('ShaderNodeMath'); band.operation = 'MULTIPLY'; L(noise.outputs['Fac'], band.inputs[0])
    fall = N('ShaderNodeValToRGB'); L(sep.outputs['Y'], fall.inputs[0])
    fall.color_ramp.elements[0].position = .05; fall.color_ramp.elements[0].color = (1.25, 1.25, 1.25, 1)
    fall.color_ramp.elements[1].position = .75; fall.color_ramp.elements[1].color = (.7, .7, .7, 1)
    L(fall.outputs['Color'], band.inputs[1])
    cm = N('ShaderNodeValToRGB'); L(band.outputs[0], cm.inputs[0]); cm.color_ramp.interpolation = 'CONSTANT'
    cm.color_ramp.elements[0].position = .0; cm.color_ramp.elements[0].color = (0, 0, 0, 1)
    cm.color_ramp.elements[1].position = .6; cm.color_ramp.elements[1].color = (1, 1, 1, 1)
    e = cm.color_ramp.elements.new(.68); e.color = (.0, .0, .0, 1)  # a thin lit rim, then shadowed cloud body
    lit = N('ShaderNodeMix'); lit.data_type = 'RGBA'; L(cm.outputs['Color'], lit.inputs['Factor'])
    L(ramp.outputs['Color'], lit.inputs['A']); lit.inputs['B'].default_value = (1., .62, .38, 1)
    body = N('ShaderNodeMix'); body.data_type = 'RGBA'; body.blend_type = 'MULTIPLY'
    step = N('ShaderNodeMath'); step.operation = 'GREATER_THAN'; step.inputs[1].default_value = .6; L(band.outputs[0], step.inputs[0])
    L(step.outputs[0], body.inputs['Factor']); L(lit.outputs['Result'], body.inputs['A']); body.inputs['B'].default_value = (.5, .42, .62, 1)
    em = N('ShaderNodeEmission'); L(body.outputs['Result'], em.inputs['Color'])
    o = N('ShaderNodeOutputMaterial'); L(em.outputs[0], o.inputs['Surface']); return m
sc.world = None
# ---- panes
def pane_material(name, tex):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name); m.use_nodes = True
    t = m.node_tree; t.nodes.clear(); n = t.nodes.new; l = t.links.new
    img = n('ShaderNodeTexImage'); img.image = bpy.data.images.load(tex, check_existing=True)
    glass = n('ShaderNodeBsdfPrincipled'); glass.inputs['Base Color'].default_value = (.5, .62, .8, 1)
    glass.inputs['Roughness'].default_value = .08; glass.inputs['Alpha'].default_value = .05
    glass.inputs['Coat Weight'].default_value = 1
    emit = n('ShaderNodeEmission'); l(img.outputs['Color'], emit.inputs['Color']); emit.inputs['Strength'].default_value = 1.0
    mix = n('ShaderNodeMixShader'); l(img.outputs['Alpha'], mix.inputs['Fac']); l(glass.outputs[0], mix.inputs[1]); l(emit.outputs[0], mix.inputs[2])
    o = n('ShaderNodeOutputMaterial'); l(mix.outputs[0], o.inputs['Surface'])
    m.surface_render_method = 'BLENDED'
    return m

def frame_material():
    m = bpy.data.materials.get('SkyFallEdge') or bpy.data.materials.new('SkyFallEdge'); m.use_nodes = True
    t = m.node_tree; t.nodes.clear(); n = t.nodes.new; l = t.links.new
    lw = n('ShaderNodeLayerWeight'); lw.inputs['Blend'].default_value = .2
    rim = n('ShaderNodeEmission'); rim.inputs['Color'].default_value = (.35, .7, 1, 1); rim.inputs['Strength'].default_value = 2.2
    clear = n('ShaderNodeBsdfTransparent')
    mix = n('ShaderNodeMixShader'); l(lw.outputs['Facing'], mix.inputs['Fac']); l(clear.outputs[0], mix.inputs[1]); l(rim.outputs[0], mix.inputs[2])
    o = n('ShaderNodeOutputMaterial'); l(mix.outputs[0], o.inputs['Surface'])
    m.surface_render_method = 'BLENDED'; return m

W, H, T = 1.6, 1.0, .03
panes = {}
for key in ('a', 'glass'):
    bpy.ops.mesh.primitive_plane_add(size=1); face = bpy.context.object; face.name = 'Pane ' + key
    face.scale = (W, H, 1); face.data.materials.append(pane_material('SkyFallPane_' + key, os.path.join(ROOT, f'pane-{key}.png')))
    bpy.ops.mesh.primitive_cube_add(size=1); edge = bpy.context.object; edge.name = 'Glass ' + key
    edge.scale = (W + .04, H + .04, T); edge.location.z = -T / 2 - .002
    bev = edge.modifiers.new('bevel', 'BEVEL'); bev.width = .012; bev.segments = 3
    edge.data.materials.append(frame_material()); edge.parent = face
    panes[key] = face

# ---- light: a warm key from the horizon below, a cold rim from the zenith
for name, loc, rot, col, power in [('Ember key', (-2.4, -2.2, 1.6), (math.radians(62), 0, math.radians(-48)), (1, .55, .3), 900),
                                    ('Zenith rim', (2.2, 2.4, 1.4), (math.radians(-58), 0, math.radians(140)), (.45, .65, 1), 700)]:
    ld = bpy.data.lights.get(name) or bpy.data.lights.new(name, 'AREA'); ld.color = col; ld.energy = power; ld.size = 3
    lo = link(bpy.data.objects.new(name, ld)); lo.location = loc; lo.rotation_euler = rot

cam_data = bpy.data.cameras.get('SkyFallCam') or bpy.data.cameras.new('SkyFallCam'); cam_data.lens = 50
cam = link(bpy.data.objects.new('SkyFallCam', cam_data)); sc.camera = cam

def render(path, w, h, transparent):
    sc.render.resolution_x, sc.render.resolution_y = w, h; sc.render.film_transparent = transparent
    sc.render.filepath = path; bpy.ops.render.render(write_still=True)

# each pane alone, tilted a little so the glass edge catches the ember key
for key, face in panes.items():
    for k2, f2 in panes.items():
        f2.hide_render = k2 != key
        for ch in f2.children: ch.hide_render = k2 != key
    # flat and front-on, filling the frame: the page turns the plates in 3D itself
    face.location = (0, 0, 0); face.rotation_euler = (0, 0, 0)
    cam_data.type = 'ORTHO'; cam_data.ortho_scale = 1.66
    cam.location = (0, 0, 3); cam.rotation_euler = (0, 0, 0)
    render(os.path.join(OUT, f'pane-{key}.png'), 1660, 1037, True)

# the sky alone: a far painted plane filling the frame
for f in panes.values():
    f.hide_render = True
    for ch in f.children: ch.hide_render = True
bpy.ops.mesh.primitive_plane_add(size=1); skyp = bpy.context.object; skyp.name = 'Sky'
skyp.scale = (16, 9, 1); skyp.location = (0, 0, -10); skyp.data.materials.append(sky_material())
cam_data.type = 'PERSP'; cam.location = (0, 0, 0); cam.rotation_euler = (0, 0, 0); cam_data.lens = 24
render(os.path.join(OUT, 'sky.png'), 1920, 1080, False)
skyp.hide_render = True
cam_data.lens = 50
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.dirname(ROOT), 'SkyFall.blend'), copy=True)
result = {'out': OUT}
