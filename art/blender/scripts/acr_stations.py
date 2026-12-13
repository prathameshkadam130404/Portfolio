"""ACR journey stations, finished pass (docs/3D-JOURNEYS.md section 12.3).

Run inside Blender 5.3:  exec(open(r"D:/portfolio-v3/art/blender/scripts/acr_stations.py").read())

Axes (same as the press): +Y is the direction of travel along the line, +X is inward (away from the
camera, toward the spiral's axis), +Z is up; z = 0 is the line. Nothing stands between the line and
the camera (-X), so every object sits behind or above the line.

Each station is an empty ("St_*") whose children keep their offsets; moving parts get their pivot as
origin so the browser can turn or slide them. Everything shares one painted atlas (stations-*.webp).
"""
import bpy, math, os, sys, mathutils

sys.path.insert(0, r"D:\portfolio-v3\art\blender\scripts")
import importlib, _paint
importlib.reload(_paint)
from _paint import reset, activate, paint_vertex, prim, join, smooth, unwrap, paint_material, bake, TEX_DIR

GLB = r"D:\portfolio-v3\public\models\acr-stations.glb"
BLEND = r"D:\portfolio-v3\art\blender\acr_stations.blend"

PAPER = (0.78, 0.69, 0.50)
PAPER_LT = (0.86, 0.80, 0.64)
IRON = (0.045, 0.11, 0.10)
STEEL = (0.16, 0.16, 0.19)
WOOD = (0.13, 0.06, 0.03)
WOOD_LT = (0.24, 0.11, 0.05)
BRASS = (0.55, 0.36, 0.10)
RUBBER = (0.45, 0.03, 0.04)
WHITE = (0.80, 0.77, 0.70)
INK = (0.025, 0.022, 0.03)
TEAL = (0.03, 0.30, 0.38)
TEAL_TIP = (0.40, 0.85, 0.90)
CYAN = (0.05, 0.50, 0.66)
MAGENTA = (0.62, 0.05, 0.27)
RED = (0.62, 0.03, 0.03)
WEB = (0.10, 0.42, 0.20)
OCEAN = (0.03, 0.17, 0.30)
LAND = (0.52, 0.42, 0.18)
GLASS = (0.42, 0.62, 0.70)
INKROLL = (0.07, 0.05, 0.08)

cube = bpy.ops.mesh.primitive_cube_add
cyl = bpy.ops.mesh.primitive_cylinder_add
cone = bpy.ops.mesh.primitive_cone_add
tor = bpy.ops.mesh.primitive_torus_add
uvs = bpy.ops.mesh.primitive_uv_sphere_add
ico = bpy.ops.mesh.primitive_ico_sphere_add
R = math.radians


def box(name, color, loc, size, bevel=0.02, rot=(0, 0, 0)):
    # one bevel segment reads the same at this size on screen; two only on the big masses
    return prim(cube, name, color, bevel=bevel, segs=2 if bevel >= 0.04 else 1, size=1, location=loc, scale=size,
                rotation=tuple(R(a) for a in rot))


def rod(name, color, loc, r, depth, axis='Z', verts=12, bevel=0.0):
    rot = {'X': (0, R(90), 0), 'Y': (R(90), 0, 0), 'Z': (0, 0, 0)}[axis]
    return prim(cyl, name, color, bevel=bevel, radius=r, depth=depth, vertices=verts, location=loc, rotation=rot)


def ring(name, color, loc, major, minor, rot=(0, 0, 0), seg=32):
    return prim(tor, name, color, major_radius=major, minor_radius=minor, major_segments=seg, minor_segments=6,
                location=loc, rotation=tuple(R(a) for a in rot))


def pivot(o, p):
    bpy.context.scene.cursor.location = p
    activate(o)
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    bpy.context.scene.cursor.location = (0, 0, 0)
    return o


def recolor(o, fn):
    """Per-vertex colour from position: fn(co) -> rgb."""
    a = o.data.color_attributes["base"]
    for i, v in enumerate(o.data.vertices):
        a.data[i].color = (*fn(o.matrix_world @ v.co), 1.0)


def station(name, parts, at):
    e = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(e)
    for p in parts:
        p.parent = e
    e.location = at  # spread out for the bake; the browser places each station on the spiral
    return e


def paper_card(name, stripe, loc=(0, 0, 0)):
    """Index card lying flat, long side across the line, coloured edge leading."""
    parts = [box(name, PAPER_LT, loc, (0.46, 0.32, 0.016), bevel=0.004),
             box("stripe", stripe, (loc[0], loc[1] + 0.13, loc[2] + 0.009), (0.46, 0.05, 0.004), bevel=0)]
    for i, w in enumerate((0.34, 0.28, 0.32)):
        parts.append(box("line", INK, (loc[0] - 0.17 + w / 2, loc[1] + 0.05 - i * 0.065, loc[2] + 0.009), (w, 0.022, 0.003), bevel=0))
    return join(parts, name)


# ---------------------------------------------------------------------------------------------
def build_route():
    """Railway points lever (the router) and the in-tray where out-of-scope slips end up."""
    stand = [
        box("plate", IRON, (0, 0, -0.1), (0.5, 0.9, 0.05), bevel=0.015, rot=(0, 0, 0)),
        box("base", IRON, (0.75, 0.3, -0.32), (0.42, 0.42, 0.34), bevel=0.04),
        box("cap", BRASS, (0.75, 0.3, -0.13), (0.3, 0.3, 0.05), bevel=0.015),
    ]
    for y in (-0.32, 0.32):
        stand.append(rod("rivet", BRASS, (0, y, -0.07), 0.04, 0.03, verts=8))
    stand = join(stand, "Route_stand")
    lever = [
        rod("shaft", BRASS, (0.75, 0.3, 0.42), 0.035, 1.1, verts=10),
        prim(uvs, "knob", RUBBER, radius=0.07, segments=12, ring_count=6, location=(0.75, 0.3, 0.98)),
        rod("target", RUBBER, (0.75, 0.3, 0.72), 0.2, 0.04, axis='X', verts=24, bevel=0.01),
        box("bar", WHITE, (0.72, 0.3, 0.72), (0.012, 0.3, 0.07), bevel=0),
    ]
    lever = pivot(join(lever, "Route_lever"), (0.75, 0.3, -0.13))
    tray = [box("floor", WOOD, (2.6, 1.2, -1.36), (1.0, 0.76, 0.05), bevel=0.01)]
    for x, y, sx, sy in ((2.1, 1.2, 0.05, 0.76), (3.1, 1.2, 0.05, 0.76), (2.6, 0.82, 1.0, 0.05), (2.6, 1.58, 1.0, 0.05)):
        tray.append(box("rim", WOOD_LT, (x, y, -1.27), (sx, sy, 0.18), bevel=0.012))
    tray.append(box("label", RUBBER, (2.08, 1.2, -1.27), (0.012, 0.36, 0.1), bevel=0))
    for i, (dx, dy, a) in enumerate(((0, 0, 4), (0.05, -0.04, -7), (-0.04, 0.05, 13))):
        tray.append(box("slip", PAPER, (2.62 + dx, 1.2 + dy, -1.31 + i * 0.012), (0.62, 0.42, 0.008), bevel=0, rot=(0, 0, a)))
    tray = join(tray, "Route_tray")
    return station("St_route", [stand, lever, tray], (0, 0, 0))


def crystal(loc, r, h, tilt):
    parts = [prim(cyl, "prism", TEAL, radius=r, depth=h * 0.55, vertices=6, location=(0, 0, h * 0.275)),
             prim(cone, "tip", TEAL, radius1=r, radius2=0, depth=h * 0.45, vertices=6, location=(0, 0, h * 0.55 + h * 0.225))]
    c = join(parts, "crystal")
    c.rotation_euler = tuple(R(a) for a in tilt)
    c.location = loc
    activate(c)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return c


def build_retrieve():
    """Teal crystal cluster (dense embedding space), card-catalogue cabinet (BM25 index)."""
    cx, cz = 2.2, 1.7
    mount = [rod("dish", IRON, (cx, 0, cz - 0.42), 0.5, 0.1, verts=16, bevel=0.02),
             ring("rim", BRASS, (cx, 0, cz - 0.37), 0.5, 0.03),
             rod("stem", IRON, (cx, 0, cz - 0.75), 0.07, 0.6, verts=8)]
    mount = join(mount, "Ret_mount")
    cr = [crystal((cx, 0, cz - 0.4), 0.14, 0.95, (0, 0, 0)),
          crystal((cx + 0.2, 0.16, cz - 0.4), 0.1, 0.7, (14, -10, 20)),
          crystal((cx - 0.2, -0.1, cz - 0.4), 0.11, 0.75, (-12, 12, 40)),
          crystal((cx + 0.06, -0.24, cz - 0.4), 0.08, 0.5, (-18, -6, 0)),
          crystal((cx - 0.12, 0.24, cz - 0.4), 0.07, 0.45, (16, 14, 10))]
    crystals = join(cr, "Ret_crystals")
    z0, z1 = cz - 0.45, cz + 0.6
    recolor(crystals, lambda p: tuple(TEAL[i] + (TEAL_TIP[i] - TEAL[i]) * max(0.0, min(1.0, (p.z - z0) / (z1 - z0))) ** 1.6 for i in range(3)))
    crystals = pivot(crystals, (cx, 0, cz))

    bx, bz = 2.7, -0.9
    cab = [box("body", WOOD, (bx + 0.05, 0, bz), (0.8, 1.0, 1.0), bevel=0.04),
           box("top", WOOD_LT, (bx + 0.05, 0, bz + 0.52), (0.86, 1.06, 0.05), bevel=0.02)]
    for lx, ly in ((-0.3, -0.42), (-0.3, 0.42), (0.38, -0.42), (0.38, 0.42)):
        cab.append(box("leg", IRON, (bx + lx, ly, bz - 0.62), (0.07, 0.07, 0.25), bevel=0.01))
    for row, z in enumerate((bz + 0.28, bz, bz - 0.28)):
        for col, y in enumerate((-0.24, 0.24)):
            if row == 1 and col == 0:
                continue  # the drawer that opens
            cab += drawer_front(bx - 0.36, y, z)
    cabinet = join(cab, "Ret_cabinet")
    dr = drawer_front(bx - 0.36, -0.24, bz)
    dr.append(box("tray", WOOD_LT, (bx + 0.0, -0.24, bz - 0.02), (0.7, 0.38, 0.2), bevel=0.01))
    for i in range(6):
        dr.append(box("card", PAPER_LT if i % 2 else PAPER, (bx - 0.25 + i * 0.1, -0.24, bz + 0.1 + (0.03 if i == 2 else 0)),
                      (0.012, 0.32, 0.24), bevel=0, rot=(0, -8, 0)))
    drawer = pivot(join(dr, "Ret_drawer"), (bx - 0.36, -0.24, bz))
    return station("St_retrieve", [mount, crystals, cabinet, drawer], (12, 0, 0))


def drawer_front(x, y, z):
    return [box("front", WOOD_LT, (x, y, z), (0.04, 0.42, 0.24), bevel=0.012),
            box("holder", BRASS, (x - 0.025, y, z + 0.05), (0.01, 0.16, 0.07), bevel=0),
            box("tag", PAPER, (x - 0.031, y, z + 0.05), (0.004, 0.12, 0.045), bevel=0),
            rod("pull", BRASS, (x - 0.04, y, z - 0.05), 0.025, 0.03, axis='X', verts=10)]


def build_knot():
    parts = [ring("ring", BRASS, (0, 0, 0), 0.24, 0.06, rot=(90, 0, 0), seg=24)]
    for a in range(0, 360, 90):
        parts.append(prim(uvs, "rivet", STEEL, radius=0.035, segments=8, ring_count=4,
                          location=(0.24 * math.cos(R(a)), 0, 0.24 * math.sin(R(a)))))
    k = join(parts, "Knot")
    k.location = (24, 0, 0)
    return k


def build_rerank():
    """A magnifying glass on a carriage that runs along a rail behind the card train."""
    rail = [box("rail", IRON, (0.95, -1.3, -0.42), (0.1, 3.4, 0.08), bevel=0.02)]
    for y in (-3.0, 0.4):
        rail.append(box("end", IRON, (0.95, y, -0.48), (0.22, 0.12, 0.22), bevel=0.02))
    rail = join(rail, "Rr_rail")
    g = [box("carriage", BRASS, (0.95, 0, -0.32), (0.26, 0.3, 0.14), bevel=0.03),
         rod("post", IRON, (0.95, 0, 0.08), 0.04, 0.7, verts=10),
         box("arm", IRON, (0.55, 0, 0.42), (0.8, 0.06, 0.06), bevel=0.01),
         ring("lens_ring", BRASS, (0.08, 0, 0.5), 0.3, 0.035, rot=(0, -50, 0), seg=32),
         prim(cyl, "glass", GLASS, radius=0.285, depth=0.012, vertices=32, location=(0.08, 0, 0.5), rotation=(0, R(-50), 0)),
         box("glint", (0.85, 0.95, 0.95), (0.04, 0.0, 0.55), (0.012, 0.32, 0.035), bevel=0, rot=(0, -50, 35))]
    glass = pivot(join(g, "Rr_glass"), (0.95, 0, -0.32))
    return station("St_rerank", [rail, glass], (36, 0, 0))


def build_correct():
    """Ambiguous: a fountain pen that rewrites the slip; weak: a globe; the stop gate after the loop."""
    mount = [rod("post", IRON, (0.9, 0, 0.3), 0.06, 1.6, verts=10),
             box("foot", IRON, (0.9, 0, -0.5), (0.4, 0.4, 0.08), bevel=0.02),
             box("arm", BRASS, (0.45, 0, 1.12), (0.95, 0.1, 0.08), bevel=0.02),
             rod("sleeve", BRASS, (0.0, 0, 1.12), 0.09, 0.16, verts=12, bevel=0.01)]
    mount = join(mount, "Cor_mount")
    pen = [prim(cone, "nib", BRASS, radius1=0.055, radius2=0.0, depth=0.16, vertices=10, location=(0, 0, 0.08), rotation=(R(180), 0, 0)),
           rod("grip", INK, (0, 0, 0.24), 0.05, 0.16, verts=12),
           rod("band", BRASS, (0, 0, 0.34), 0.06, 0.04, verts=12),
           rod("barrel", RUBBER, (0, 0, 0.62), 0.06, 0.52, verts=12),
           prim(uvs, "cap", INK, radius=0.06, segments=12, ring_count=6, location=(0, 0, 0.88))]
    pen = pivot(join(pen, "Cor_pen"), (0, 0, 0))
    pen.location.z = 0.35
    amb = station("St_rewrite", [mount, pen], (48, 0, 0))

    post = [rod("post", IRON, (0.55, 0, -0.05), 0.05, 0.9, verts=10),
            box("foot", IRON, (0.55, 0, -0.5), (0.3, 0.3, 0.08), bevel=0.02),
            prim(uvs, "hub", BRASS, radius=0.07, segments=12, ring_count=6, location=(0.55, 0, 0.42))]
    post = join(post, "Cor_gatepost")
    bar = []
    for i in range(6):
        bar.append(box("seg", RUBBER if i % 2 == 0 else WHITE, (0.45 - i * 0.2, 0, 0.42), (0.2, 0.05, 0.07), bevel=0.005))
    gate = pivot(join(bar, "Cor_gate"), (0.55, 0, 0.42))
    stop = station("St_gate", [post, gate], (52, 0, 0))

    stand = [rod("base", IRON, (1.6, 0.3, -0.95), 0.36, 0.08, verts=20, bevel=0.02),
             rod("stem", BRASS, (1.6, 0.3, -0.6), 0.04, 0.7, verts=10),
             ring("meridian", BRASS, (1.6, 0.3, 0.55), 0.72, 0.025, rot=(0, 23, 0), seg=40)]
    stand = join(stand, "Web_stand")
    globe = prim(ico, "Web_globe", OCEAN, subdivisions=3, radius=0.66, location=(1.6, 0.3, 0.55))
    rng = mathutils.noise
    recolor(globe, lambda p: LAND if rng.noise((p - mathutils.Vector((1.6, 0.3, 0.55))) * 2.1) > 0.08 else OCEAN)
    smooth(globe, 80)
    globe.rotation_euler = (0, R(23), 0)  # axial tilt kept as the node's rotation; the browser spins it on top
    web = station("St_web", [stand, globe], (58, 0, 0))
    return amb, stop, web


def build_generate():
    """Rotary printing press: drum on a cantilever from one heavy side frame, an ink roller, a gear."""
    frame = [box("bed", IRON, (0, 0, -0.16), (1.3, 1.9, 0.1), bevel=0.02),
             box("side", IRON, (0.95, 0, 0.08), (0.3, 1.5, 1.9), bevel=0.05),
             box("foot", IRON, (0.75, 0, -0.95), (0.8, 1.7, 0.14), bevel=0.03),
             rod("axle", STEEL, (0.72, 0, 0.5), 0.06, 0.3, axis='X', verts=12),
             rod("inkaxle", STEEL, (0.72, 0.55, 0.98), 0.04, 0.3, axis='X', verts=10),
             rod("gear", BRASS, (1.14, 0, 0.5), 0.6, 0.08, axis='X', verts=32, bevel=0.01)]
    for i in range(18):
        a = i / 18 * math.tau
        frame.append(box("tooth", BRASS, (1.14, 0.64 * math.cos(a), 0.5 + 0.64 * math.sin(a)), (0.08, 0.09, 0.09),
                         bevel=0, rot=(math.degrees(a), 0, 0)))
    frame = join(frame, "Gen_frame")
    drum = [rod("drum", STEEL, (0, 0, 0.5), 0.42, 1.2, axis='X', verts=40, bevel=0.02),
            rod("cap_l", BRASS, (-0.62, 0, 0.5), 0.44, 0.05, axis='X', verts=40),
            rod("cap_r", BRASS, (0.62, 0, 0.5), 0.44, 0.05, axis='X', verts=40),
            box("plate", INK, (0, 0, 0.92), (1.0, 0.3, 0.02), bevel=0)]
    drum = pivot(join(drum, "Gen_drum"), (0, 0, 0.5))
    ink = pivot(rod("Gen_ink", INKROLL, (0, 0.55, 0.98), 0.14, 1.15, axis='X', verts=24, bevel=0.01), (0, 0.55, 0.98))
    return station("St_generate", [frame, drum, ink], (66, 0, 0))


def build_cards():
    out = []
    for i, (name, stripe) in enumerate((("Card_dense", CYAN), ("Card_bm25", MAGENTA), ("Card_right", RED), ("Card_web", WEB))):
        c = paper_card(name, stripe, (80 + i, 0, 0))
        pivot(c, (80 + i, 0, 0))
        out.append(c)
    s = join([box("Decl_slip", PAPER, (86, 0, 0), (0.42, 0.3, 0.008), bevel=0),
              box("line", INK, (86, 0.03, 0.006), (0.3, 0.02, 0.002), bevel=0),
              box("line", INK, (86, -0.03, 0.006), (0.24, 0.02, 0.002), bevel=0)], "Decl_slip")
    pivot(s, (86, 0, 0))
    out.append(s)
    return out


# ---------------------------------------------------------------------------------------------
reset()
roots = [build_route(), build_retrieve(), build_knot(), build_rerank(), *build_correct(), build_generate()]
cards = build_cards()
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
for o in meshes:
    if o.name != "Web_globe":
        smooth(o, 35)
unwrap(meshes, margin=0.004)
mat, outs = paint_material("stations_paint", scale=0.7)
for o in meshes:
    o.data.materials.clear()
    o.data.materials.append(mat)
bake(meshes, mat, outs, "stations", size=2048)
for key, q in (("lit", 70), ("shadow", 78), ("control", 75)):  # re-save lighter than the shared default
    img = bpy.data.images[f"stations-{key}"]
    if key == "shadow":  # only seen in the dark band: half size is invisible and saves ~170 KB
        img.scale(1024, 1024)
    if key == "lit":  # 1536 reads the same on screen and saves ~115 KB (checked at 1440x900)
        img.scale(1536, 1536)
    img.save(quality=q)

# export with placeholder materials; the browser builds its own from the atlas
flatm = bpy.data.materials.new("stations")
for o in meshes:
    o.data.materials.clear()
    o.data.materials.append(flatm)
bpy.ops.wm.save_as_mainfile(filepath=BLEND)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=GLB, export_format='GLB', use_selection=True, export_apply=True,
                          export_materials='PLACEHOLDER', export_animations=False, export_yup=True,
                          export_vertex_color='NONE', export_attributes=False)
result = {
    "glb_kb": round(os.path.getsize(GLB) / 1024, 1),
    "tex_kb": {f: round(os.path.getsize(os.path.join(TEX_DIR, f)) / 1024, 1) for f in sorted(os.listdir(TEX_DIR)) if f.startswith("stations")},
    "objects": sorted(o.name for o in bpy.data.objects),
    "verts": sum(len(o.data.vertices) for o in meshes),
}
