"""Look test assets for ACR (docs/3D-JOURNEYS.md section 9): the question slip and the grading press.

Run in Blender 5.3 through the MCP:  exec(open(r"D:\\portfolio-v3\\art\\blender\\scripts\\look_acr.py").read())
Produces public/models/look-acr.glb and public/models/look/{slip,press}-{lit,shadow,control}.webp.

Conventions (Blender Z up; glTF converts to Y up):
- The spiral line runs along +Y through the press origin. The slip rides 0.06 above the line.
- Press_stamp origin = pad bottom. Timeline 1..48 on twos; the hit is frame 21.
"""
import bpy, math, os

exec(open(r"D:\portfolio-v3\art\blender\scripts\_paint.py").read())

GLB = r"D:\portfolio-v3\public\models\look-acr.glb"
BLEND = r"D:\portfolio-v3\art\blender\look_acr.blend"

# linear colours (the void is dark, so every material keeps a readable value)
PAPER = (0.78, 0.69, 0.50)
IRON = (0.045, 0.11, 0.10)      # oxidised teal-green iron
STEEL = (0.16, 0.16, 0.19)
WOOD = (0.13, 0.06, 0.03)
BRASS = (0.55, 0.36, 0.10)
RUBBER = (0.45, 0.03, 0.04)


def curl(y):
    """Height of the slip surface: the ends lift like a page that has been handled."""
    return 0.08 * (y / 0.8) ** 2


def build_slip():
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=10, y_subdivisions=24, size=1)
    s = bpy.context.active_object
    s.name = "Slip"
    s.scale = (1.0, 1.6, 1.0)
    activate(s)
    bpy.ops.object.transform_apply(scale=True)
    for v in s.data.vertices:
        v.co.z = curl(v.co.y) + 0.015 * v.co.x * v.co.y  # slight twist
    sol = s.modifiers.new("thick", "SOLIDIFY")
    sol.thickness = 0.014
    sol.offset = 1.0
    bpy.ops.object.modifier_apply(modifier="thick")
    paint_vertex(s, PAPER)
    smooth(s, 50)

    # the question, as floating ink lines (Spider-Verse: real lines offset from the surface)
    bars = []
    for i, w in enumerate((1.12, 1.2, 0.84, 1.06, 0.6)):
        x = 0.34 - i * 0.11
        y = 0.66 - w / 2
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, 0))
        b = bpy.context.active_object
        b.scale = (0.032, w, 0.004)
        bpy.ops.object.transform_apply(scale=True)
        for v in b.data.vertices:
            v.co.z += curl(v.co.y) + 0.015 * v.co.x * v.co.y + 0.022
        bars.append(b)
    t = join(bars, "Slip_text")

    # the grades it can receive, hidden in the browser until the hit (one mesh per grade)
    marks = [make_mark(word, name) for word, name in
             (("AMBIGUOUS", "Slip_mark"), ("STRONG", "Slip_mark_strong"), ("WEAK", "Slip_mark_weak"))]
    return s, t, marks


def make_mark(word, name):
    bpy.ops.object.text_add(location=(0, 0, 0))
    txt = bpy.context.active_object
    txt.data.body = word
    txt.data.size = 0.15
    txt.data.align_x = 'CENTER'
    txt.data.align_y = 'CENTER'
    activate(txt)
    bpy.ops.object.convert(target='MESH')
    parts = [txt]
    for x, y, sx, sy in ((0, 0.13, 0.98, 0.022), (0, -0.13, 0.98, 0.022), (-0.49, 0, 0.022, 0.28), (0.49, 0, 0.022, 0.28)):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, 0))
        f = bpy.context.active_object
        f.scale = (sx, sy, 0.004)
        parts.append(f)
    mark = join(parts, name)
    activate(mark)
    mark.rotation_euler = (0, 0, math.radians(-97))
    mark.location = (-0.25, 0.02, 0)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for v in mark.data.vertices:
        v.co.z = curl(v.co.y) + 0.015 * v.co.x * v.co.y + 0.02
    return mark


def build_press():
    cube, cyl, sph = bpy.ops.mesh.primitive_cube_add, bpy.ops.mesh.primitive_cylinder_add, bpy.ops.mesh.primitive_uv_sphere_add
    frame = [
        prim(cube, "anvil", STEEL, bevel=0.04, size=1, location=(0, 0, -0.225), scale=(2.0, 1.8, 0.25)),
        prim(cube, "foot_a", IRON, bevel=0.03, size=1, location=(0, 0.75, -0.42), scale=(2.6, 0.4, 0.16)),
        prim(cube, "foot_b", IRON, bevel=0.03, size=1, location=(0, -0.75, -0.42), scale=(2.6, 0.4, 0.16)),
        prim(cube, "column", IRON, bevel=0.04, size=1, location=(1.2, 0, 1.1), scale=(0.34, 0.5, 3.1)),
        prim(cube, "base", IRON, bevel=0.03, size=1, location=(0.85, 0, -0.42), scale=(1.1, 1.3, 0.16)),
        prim(cube, "arm", IRON, bevel=0.04, size=1, location=(0.45, 0, 2.76), scale=(1.9, 0.42, 0.34)),
        prim(cube, "brace", IRON, bevel=0.02, size=1, location=(0.9, 0, 2.35), scale=(0.5, 0.3, 0.5), rotation=(0, math.radians(45), 0)),
        prim(cyl, "nut", BRASS, bevel=0.02, radius=0.16, depth=0.1, vertices=6, location=(0, 0, 2.97)),
    ]
    for z in (2.76, 0.4):
        frame.append(prim(cyl, "bolt", BRASS, bevel=0.015, radius=0.07, depth=0.56, vertices=8,
                          location=(1.2, 0, z), rotation=(math.radians(90), 0, 0)))
    press_frame = join(frame, "Press_frame")

    stamp = [
        prim(cube, "pad", RUBBER, bevel=0.015, size=1, location=(0, 0, 0.035), scale=(1.3, 0.9, 0.07)),
        prim(cube, "block", WOOD, bevel=0.04, size=1, location=(0, 0, 0.22), scale=(1.42, 1.02, 0.3)),
        prim(cyl, "collar", BRASS, bevel=0.02, radius=0.22, depth=0.12, vertices=24, location=(0, 0, 0.43)),
        prim(cyl, "rod", STEEL, radius=0.07, depth=2.6, vertices=12, location=(0, 0, 1.79)),
        prim(cyl, "bar", STEEL, radius=0.05, depth=1.1, vertices=10, location=(0, 0, 3.05), rotation=(0, math.radians(90), 0)),
        prim(sph, "knob_l", BRASS, radius=0.09, segments=16, ring_count=8, location=(-0.55, 0, 3.05)),
        prim(sph, "knob_r", BRASS, radius=0.09, segments=16, ring_count=8, location=(0.55, 0, 3.05)),
    ]
    press_stamp = join(stamp, "Press_stamp")
    bpy.context.scene.cursor.location = (0, 0, 0)
    for o in (press_frame, press_stamp):
        activate(o)
        bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
        smooth(o, 35)
    return press_frame, press_stamp


def animate_stamp(stamp):
    prefs = bpy.context.preferences.edit
    old = prefs.keyframe_new_interpolation_type
    prefs.keyframe_new_interpolation_type = 'CONSTANT'
    keys = [  # frame, z, scale z   (on twos; 17 wind-up, 19-20 fall + smear, 21 hit + squash)
        (1, 1.45, 1), (13, 1.45, 1), (15, 1.58, 1), (17, 1.66, 1), (19, 0.95, 1.35), (20, 0.40, 1.55),
        (21, 0.08, 0.82), (23, 0.08, 0.9), (25, 0.08, 1), (27, 0.2, 1), (29, 0.55, 1), (31, 0.95, 1),
        (33, 1.25, 1), (35, 1.42, 1), (37, 1.48, 1), (39, 1.45, 1), (48, 1.45, 1),
    ]
    for f, z, sz in keys:
        stamp.location = (0, 0, z)
        stamp.scale = (1, 1, sz)
        stamp.keyframe_insert("location", frame=f)
        stamp.keyframe_insert("scale", frame=f)
    prefs.keyframe_new_interpolation_type = old
    stamp.animation_data.action.name = "Grade"
    sc = bpy.context.scene
    sc.frame_start, sc.frame_end = 1, 48
    sc.frame_set(1)


def flat(o, name):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    o.data.materials.clear()
    o.data.materials.append(m)


reset()
slip, slip_text, slip_marks = build_slip()
press_frame, press_stamp = build_press()

# bake each asset alone and at rest: hidden marks and the raised stamp must not cast AO
for o in (slip_text, *slip_marks, press_frame, press_stamp):
    o.hide_render = True
unwrap([slip])
m_slip, o_slip = paint_material("slip_paint", scale=0.5)
slip.data.materials.append(m_slip)
bake([slip], m_slip, o_slip, "slip")

for o in (slip,):
    o.hide_render = True
for o in (press_frame, press_stamp):
    o.hide_render = False
press_stamp.location.z = 1.45
unwrap([press_frame, press_stamp])
m_press, o_press = paint_material("press_paint", scale=1.0)
for o in (press_frame, press_stamp):
    o.data.materials.clear()
    o.data.materials.append(m_press)
bake([press_frame, press_stamp], m_press, o_press, "press")

press_stamp.location.z = 0.0
for o in (slip, slip_text, *slip_marks, press_frame, press_stamp):
    o.hide_render = False
# export: geometry, UVs and the clip; the browser assigns its own material per object name
flat(slip, "slip"); flat(slip_text, "ink")
for m in slip_marks:
    flat(m, "stamp_ink")
flat(press_frame, "press"); flat(press_stamp, "press")
animate_stamp(press_stamp)
bpy.ops.wm.save_as_mainfile(filepath=BLEND)
activate(slip, slip_text, *slip_marks, press_frame, press_stamp)
bpy.ops.export_scene.gltf(filepath=GLB, export_format='GLB', use_selection=True, export_apply=True,
                          export_materials='PLACEHOLDER', export_animations=True, export_yup=True)
result = {
    "glb_kb": round(os.path.getsize(GLB) / 1024, 1),
    "tex_kb": {f: round(os.path.getsize(os.path.join(TEX_DIR, f)) / 1024, 1) for f in sorted(os.listdir(TEX_DIR))},
    "verts": {o.name: len(o.data.vertices) for o in (slip, slip_text, *slip_marks, press_frame, press_stamp)},
}
