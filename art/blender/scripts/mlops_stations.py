"""MLOps journey stations (docs/3D-JOURNEYS.md section 13.1).

Run inside Blender 5.3:  exec(open(r"D:/portfolio-v3/art/blender/scripts/mlops_stations.py").read())

Same axes and rules as acr_stations.py: +Y is the direction of travel along the line, +X is inward
(away from the camera), +Z is up; z = 0 is the line. Nothing stands between the line and the camera
(-X) except thin parts, so every object sits behind or above the line.

Each station is an empty ("St_*"); moving parts get their pivot as origin. The traveller pieces (strip,
tag, feature card, model dial) sit in a pool far away at x >= 80 and are placed by the browser.
Everything shares one painted atlas (mlops-*.webp).
"""
import bpy, math, os, sys
from mathutils import Vector, Matrix, Euler, Quaternion

sys.path.insert(0, r"D:\portfolio-v3\art\blender\scripts")
import importlib, _paint
importlib.reload(_paint)
from _paint import reset, activate, prim, join, smooth, unwrap, paint_material, bake, TEX_DIR

GLB = r"D:\portfolio-v3\public\models\mlops-stations.glb"
BLEND = r"D:\portfolio-v3\art\blender\mlops_stations.blend"

PAPER = (0.78, 0.69, 0.50)
PAPER_LT = (0.86, 0.80, 0.64)
CHART_RED = (0.62, 0.20, 0.16)
IRON = (0.045, 0.11, 0.10)
STEEL = (0.16, 0.16, 0.19)
NACELLE = (0.50, 0.52, 0.56)
WOOD = (0.13, 0.06, 0.03)
WOOD_LT = (0.24, 0.11, 0.05)
BRASS = (0.55, 0.36, 0.10)
RED = (0.62, 0.03, 0.03)
WHITE = (0.80, 0.77, 0.70)
INK = (0.025, 0.022, 0.03)
AMBER = (0.75, 0.40, 0.06)
TREE = (0.08, 0.30, 0.12)
CONTAINER = (0.05, 0.17, 0.40)
GLASS = (0.42, 0.62, 0.70)
GREEN_GLASS = (0.10, 0.40, 0.16)
RED_GLASS = (0.40, 0.05, 0.05)

cube = bpy.ops.mesh.primitive_cube_add
cyl = bpy.ops.mesh.primitive_cylinder_add
cone = bpy.ops.mesh.primitive_cone_add
tor = bpy.ops.mesh.primitive_torus_add
uvs = bpy.ops.mesh.primitive_uv_sphere_add
R = math.radians


def box(name, color, loc, size, bevel=0.02, rot=(0, 0, 0)):
    return prim(cube, name, color, bevel=bevel, segs=2 if bevel >= 0.04 else 1, size=1, location=loc, scale=size,
                rotation=tuple(R(a) for a in rot))


def rod(name, color, loc, r, depth, axis='Z', verts=12, bevel=0.0):
    rot = {'X': (0, R(90), 0), 'Y': (R(90), 0, 0), 'Z': (0, 0, 0)}[axis]
    return prim(cyl, name, color, bevel=bevel, radius=r, depth=depth, vertices=verts, location=loc, rotation=rot)


def ring(name, color, loc, major, minor, rot=(0, 0, 0), seg=32):
    return prim(tor, name, color, major_radius=major, minor_radius=minor, major_segments=seg, minor_segments=6,
                location=loc, rotation=tuple(R(a) for a in rot))


def ball(name, color, loc, r, seg=12):
    return prim(uvs, name, color, radius=r, segments=seg, ring_count=max(4, seg // 2), location=loc)


def bar(name, color, a, b, w, h=None):
    """A straight bar from a to b (any direction), section w x h."""
    d = Vector(b) - Vector(a)
    o = prim(cube, name, color, size=1, location=tuple((Vector(a) + Vector(b)) / 2), scale=(w, h or w, d.length))
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    activate(o)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    return o


def rotate_about(o, axis, angle, center):
    """Rotate an object about a world axis through center, then bake the rotation into the mesh."""
    c = Vector(center)
    o.matrix_world = Matrix.Translation(c) @ Matrix.Rotation(angle, 4, axis) @ Matrix.Translation(-c) @ o.matrix_world
    activate(o)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    return o


def pivot(o, p):
    bpy.context.scene.cursor.location = p
    activate(o)
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    bpy.context.scene.cursor.location = (0, 0, 0)
    return o


def station(name, parts, at):
    e = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(e)
    for p in parts:
        p.parent = e
    e.location = at  # spread out for the bake; the browser places each station on the spiral
    return e


def trace(points, color, x0, z, w=0.02):
    """An ink trace on chart paper: points are (y, x) offsets, drawn as joined flat bars."""
    return [bar("trace", color, (x0 + xa, ya, z), (x0 + xb, yb, z), w, 0.004)
            for (ya, xa), (yb, xb) in zip(points, points[1:])]


# ---------------------------------------------------------------------------------------------
WAVE = [(-0.6, 0.0), (-0.45, 0.06), (-0.3, -0.05), (-0.15, 0.08), (0.0, 0.01), (0.15, -0.07), (0.3, 0.05),
        (0.45, -0.02), (0.6, 0.04)]
SPIKE = [(-0.6, 0.0), (-0.45, 0.06), (-0.3, -0.05), (-0.15, 0.06), (-0.05, 0.17), (0.02, -0.16), (0.12, 0.05),
         (0.3, -0.02), (0.6, 0.03)]


def chart_strip(name, pts, ink, x):
    """The traveller: a strip of chart-recorder paper, a trace inked along it, red rules."""
    parts = [box(name, PAPER_LT, (x, 0, 0), (0.42, 1.3, 0.01), bevel=0.003)]
    for mx in (-0.17, 0.17):
        parts.append(box("margin", CHART_RED, (x + mx, 0, 0.006), (0.008, 1.26, 0.002), bevel=0))
    for gy in (-0.45, -0.15, 0.15, 0.45):
        parts.append(box("grid", CHART_RED, (x, gy, 0.006), (0.34, 0.006, 0.002), bevel=0))
    parts += trace(pts, ink, x, 0.009)
    return pivot(join(parts, name), (x, 0, 0))


def build_pool():
    out = [chart_strip("Trav_strip", WAVE, INK, 80), chart_strip("Trav_spike", SPIKE, RED, 82)]
    # version tag: a brass-eyed paper luggage tag
    tag = [box("Trav_tag", WHITE, (84, 0, 0), (0.16, 0.24, 0.008), bevel=0.003),
           ring("eye", BRASS, (84, -0.09, 0.006), 0.025, 0.008, seg=12),
           box("num", INK, (84, 0.03, 0.006), (0.09, 0.03, 0.002), bevel=0),
           box("num", INK, (84, 0.07, 0.006), (0.06, 0.02, 0.002), bevel=0)]
    out.append(pivot(join(tag, "Trav_tag"), (84, -0.09, 0)))
    # feature card: punched holes in rows, amber edge
    card = [box("Trav_card", PAPER_LT, (86, 0, 0), (0.46, 0.32, 0.016), bevel=0.004),
            box("edge", AMBER, (86, 0.13, 0.009), (0.46, 0.05, 0.004), bevel=0)]
    for i in range(3):
        for j in range(6):
            if (i * 7 + j * 3) % 5 == 1:
                continue
            card.append(rod("hole", INK, (86 - 0.18 + j * 0.072, 0.05 - i * 0.07, 0.009), 0.014, 0.004, verts=8))
    out.append(pivot(join(card, "Trav_card"), (86, 0, 0)))
    # the model: a gauge dial standing up, face toward the camera (-X)
    dial = [rod("Model_dial", WHITE, (88, 0, 0.4), 0.3, 0.04, axis='X', verts=32),
            ring("rim", BRASS, (88, 0, 0.4), 0.31, 0.035, rot=(0, 90, 0), seg=32),
            rod("back", STEEL, (88.04, 0, 0.4), 0.3, 0.04, axis='X', verts=32),
            rod("stem", STEEL, (88.04, 0, 0.06), 0.03, 0.12, verts=8),
            box("foot", STEEL, (88.04, 0, 0.0), (0.2, 0.3, 0.03), bevel=0.01)]
    for k in range(13):  # ticks over the upper three quarters, red zone at the end
        a = R(-135 + k * 22.5)
        col = RED if k >= 11 else INK
        dial.append(bar("tick", col, (87.975, math.sin(a) * 0.2, 0.4 + math.cos(a) * 0.2),
                        (87.975, math.sin(a) * 0.26, 0.4 + math.cos(a) * 0.26), 0.018, 0.006))
    out.append(pivot(join(dial, "Model_dial"), (88, 0, 0)))
    needle = [bar("Model_needle", RED, (87.97, 0, 0.4), (87.97, 0, 0.62), 0.022, 0.008),
              rod("hub", BRASS, (87.965, 0, 0.4), 0.03, 0.02, axis='X', verts=12)]
    out.append(pivot(join(needle, "Model_needle"), (87.97, 0, 0.4)))
    return out


def build_engine():
    """01 Readings: a turbofan engine under a wing stub, its sensor cable to a chart recorder."""
    cx, cz = 2.5, 1.25
    nac = [rod("shell", NACELLE, (cx, 0, cz), 0.78, 1.4, axis='X', verts=32, bevel=0.03),
           ring("lip", STEEL, (cx - 0.7, 0, cz), 0.74, 0.06, rot=(0, 90, 0), seg=32),
           rod("intake", INK, (cx - 0.69, 0, cz), 0.69, 0.02, axis='X', verts=32),
           ring("band", AMBER, (cx - 0.1, 0, cz), 0.785, 0.025, rot=(0, 90, 0), seg=32),
           prim(cone, "exhaust", STEEL, radius1=0.5, radius2=0.18, depth=0.55, vertices=24,
                location=(cx + 0.95, 0, cz), rotation=(0, R(90), 0)),
           box("pylon", NACELLE, (cx + 0.15, 0, cz + 0.95), (0.7, 0.22, 0.5), bevel=0.04),
           box("wing", WHITE, (cx + 0.4, 0.3, cz + 1.25), (2.0, 3.2, 0.12), bevel=0.04)]
    nacelle = join(nac, "Eng_nacelle")
    fan = [prim(cone, "spinner", STEEL, radius1=0.2, radius2=0.0, depth=0.3, vertices=16,
                location=(cx - 0.86, 0, cz), rotation=(0, R(-90), 0))]
    for k in range(14):
        a = k * 360 / 14
        # a blade: radial in the YZ plane, twisted 25 degrees about its own radius
        b = box("blade", STEEL, (0, 0, 0), (0.03, 0.13, 0.5), bevel=0)
        b.rotation_mode = 'QUATERNION'
        b.rotation_quaternion = Euler((R(a), 0, 0)).to_quaternion() @ Quaternion((0, 0, 1), R(25))
        b.location = (cx - 0.72, -math.sin(R(a)) * 0.42, cz + math.cos(R(a)) * 0.42)
        activate(b)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        fan.append(b)
    fan = pivot(join(fan, "Eng_fan"), (cx - 0.72, 0, cz))
    rec = [box("housing", IRON, (0.8, 0, -0.32), (0.5, 0.7, 0.38), bevel=0.04),
           box("window", INK, (0.545, 0, -0.28), (0.01, 0.5, 0.18), bevel=0),
           rod("roll", PAPER_LT, (0.8, 0, -0.04), 0.11, 0.52, axis='Y', verts=16),
           rod("core", BRASS, (0.8, 0, -0.04), 0.03, 0.6, axis='Y', verts=8),
           bar("cable", INK, (1.75, -0.1, 0.75), (1.0, -0.1, -0.15), 0.035)]
    for y in (-0.3, 0.3):
        rec.append(box("leg", IRON, (0.8, y, -0.66), (0.06, 0.06, 0.3), bevel=0))
    recorder = join(rec, "Rec_body")
    pen = [bar("Rec_pen", BRASS, (1.05, 0.2, 0.06), (0.62, 0.2, 0.06), 0.022),
           box("tip", RED, (0.6, 0.2, 0.04), (0.04, 0.04, 0.05), bevel=0)]
    pen = pivot(join(pen, "Rec_pen"), (1.05, 0.2, 0.06))
    return station("St_engine", [nacelle, fan, recorder, pen], (0, 0, 0))


def build_contract():
    """02 Contract: a go / no-go gauge hung over the line, lamps on the post, a reject bin below."""
    frame = [rod("post", IRON, (0.9, 0, 0.15), 0.06, 1.6, verts=12),
             box("arm", IRON, (0.42, 0, 0.9), (1.05, 0.12, 0.12), bevel=0.02),
             box("top", BRASS, (0.0, 0, 0.7), (0.72, 0.06, 0.12), bevel=0.01),
             box("side", BRASS, (0.31, 0, 0.42), (0.1, 0.06, 0.56), bevel=0.01),
             box("side", BRASS, (-0.31, 0, 0.42), (0.06, 0.06, 0.56), bevel=0.01),
             box("hanger", IRON, (0.0, 0, 0.8), (0.06, 0.06, 0.16), bevel=0),
             box("lamps", IRON, (0.9, 0, 1.05), (0.2, 0.42, 0.24), bevel=0.03),
             box("plate", WHITE, (0.79, 0, 0.62), (0.01, 0.3, 0.16), bevel=0)]
    for k in range(5):  # the gauge's teeth: the profile a good reading must fit
        frame.append(box("tooth", BRASS, (-0.22 + k * 0.11, 0, 0.6), (0.05, 0.06, 0.08 + 0.03 * (k % 2)), bevel=0))
    frame = join(frame, "Con_frame")
    ok = ball("Con_ok", GREEN_GLASS, (0.79, -0.1, 1.07), 0.065)
    bad = ball("Con_bad", RED_GLASS, (0.79, 0.1, 1.07), 0.065)
    binp = [box("floor", IRON, (1.25, 0.9, -1.5), (0.8, 0.8, 0.05), bevel=0.01)]
    for x, y, sx, sy in ((0.87, 0.9, 0.05, 0.8), (1.63, 0.9, 0.05, 0.8), (1.25, 0.52, 0.8, 0.05), (1.25, 1.28, 0.8, 0.05)):
        binp.append(box("wall", IRON, (x, y, -1.3), (sx, sy, 0.42), bevel=0.01))
    binp.append(box("band", RED, (0.85, 0.9, -1.2), (0.012, 0.8, 0.08), bevel=0))
    for k in range(2):
        binp.append(box("reject", PAPER, (1.2 + k * 0.08, 0.85 - k * 0.1, -1.44 + k * 0.03), (0.38, 0.9, 0.01),
                        bevel=0, rot=(0, 0, 12 - k * 20)))
    rejects = join(binp, "Con_bin")
    return station("St_contract", [frame, ok, bad, rejects], (8, 0, 0))


def build_version():
    """03 Version: a tagging press over the line; behind it a shelf of earlier rolls, each tagged."""
    shelf = [box("back", WOOD, (2.05, 0, 0.45), (0.08, 2.2, 1.5), bevel=0.01)]
    for z in (-0.25, 0.3, 0.85):
        shelf.append(box("board", WOOD_LT, (1.75, 0, z), (0.6, 2.2, 0.05), bevel=0.01))
        for y in (-0.75, -0.25, 0.25, 0.75):
            shelf.append(rod("roll", PAPER_LT, (1.72, y, z + 0.16), 0.13, 0.4, axis='Y', verts=16))
            shelf.append(box("tag", WHITE, (1.57, y + 0.12, z + 0.08), (0.01, 0.09, 0.13), bevel=0))
            shelf.append(box("num", INK, (1.563, y + 0.12, z + 0.1), (0.004, 0.05, 0.02), bevel=0))
    shelf = join(shelf, "Ver_shelf")
    press = [rod("post", IRON, (0.85, 0, 0.2), 0.06, 1.7, verts=12),
             box("arm", IRON, (0.42, 0, 1.02), (1.0, 0.14, 0.12), bevel=0.02),
             rod("guide", STEEL, (0.0, 0, 0.92), 0.03, 0.3, verts=8)]
    press = join(press, "Ver_post")
    head = [box("Ver_head", BRASS, (0, 0, 0.62), (0.26, 0.32, 0.2), bevel=0.03),
            box("jaw", IRON, (0, 0, 0.47), (0.2, 0.26, 0.1), bevel=0.01),
            rod("cap", STEEL, (0, 0, 0.75), 0.05, 0.06, verts=12)]
    head = pivot(join(head, "Ver_head"), (0, 0, 0.62))
    return station("St_version", [shelf, press, head], (16, 0, 0))


def build_features():
    """04 Features: one die on a gantry across both rails (training here, serving 1.1 further in)."""
    gantry = [rod("post", IRON, (2.0, 0, 0.35), 0.09, 2.0, verts=12),
              box("arm", IRON, (0.85, 0, 1.3), (2.5, 0.18, 0.16), bevel=0.03),
              box("foot", IRON, (2.0, 0, -0.68), (0.5, 0.5, 0.06), bevel=0.02),
              rod("guide", STEEL, (0.15, 0, 1.0), 0.03, 0.5, verts=8),
              rod("guide", STEEL, (0.95, 0, 1.0), 0.03, 0.5, verts=8)]
    gantry = join(gantry, "Feat_gantry")
    die = [box("Feat_die", BRASS, (0.55, 0, 0.7), (1.6, 0.5, 0.2), bevel=0.04),
           box("plate", STEEL, (0.55, 0, 0.57), (1.5, 0.44, 0.06), bevel=0.01)]
    for x in (0.0, 1.1):  # one cutter over each rail, the same shape
        for dx, dy, sx, sy in ((0, 0.16, 0.46, 0.025), (0, -0.16, 0.46, 0.025), (0.22, 0, 0.025, 0.32), (-0.22, 0, 0.025, 0.32)):
            die.append(box("cut", STEEL, (x + dx, dy, 0.5), (sx, sy, 0.08), bevel=0))
    die = pivot(join(die, "Feat_die"), (0.55, 0, 0.7))
    return station("St_features", [gantry, die], (24, 0, 0))


def build_train():
    """05 Train: a planter where small trees are set one after another; a ledger with a numbering stamp."""
    planter = [box("planter", WOOD, (1.45, -0.3, -0.35), (0.55, 2.6, 0.28), bevel=0.03),
               box("soil", INK, (1.45, -0.3, -0.2), (0.45, 2.5, 0.02), bevel=0)]
    planter = join(planter, "Tr_planter")
    trees = []
    for k in range(6):
        y = -1.3 + k * 0.4
        h = 0.32 + 0.06 * ((k * 5) % 3)
        t = [rod("trunk", WOOD_LT, (1.45, y, -0.06), 0.03, 0.3, verts=8),
             prim(cone, "crown", TREE, radius1=0.17, radius2=0.0, depth=h + 0.2, vertices=10, location=(1.45, y, 0.18 + h / 2))]
        trees.append(pivot(join(t, f"Tree_{k + 1}"), (1.45, y, -0.2)))
    # ledger: an open book on a lectern, its pages tilted toward the camera
    lec = [rod("stand", IRON, (1.2, 1.4, -0.2), 0.05, 0.9, verts=10),
           box("desk", WOOD_LT, (1.15, 1.4, 0.27), (0.62, 0.8, 0.05), bevel=0.01),
           box("page", PAPER_LT, (1.15, 1.21, 0.305), (0.56, 0.36, 0.02), bevel=0.003),
           box("page", PAPER_LT, (1.15, 1.59, 0.305), (0.56, 0.36, 0.02), bevel=0.003),
           box("spine", WOOD, (1.15, 1.4, 0.31), (0.56, 0.03, 0.025), bevel=0)]
    for i in range(5):
        for side in (1.21, 1.59):
            lec.append(box("rule", INK, (1.0 + i * 0.07, side, 0.317), (0.012, 0.28, 0.004), bevel=0))
    # tilt the desk so its far edge is higher: the open pages face the camera
    lectern = rotate_about(join(lec[1:], "Tr_book"), 'Y', R(-28), (1.15, 1.4, 0.27))
    lectern = join([lec[0], lectern], "Tr_ledger")
    stamp = [rod("Led_stamp", BRASS, (0.98, 1.59, 0.72), 0.07, 0.12, verts=12),
             prim(uvs, "knob", WOOD, radius=0.07, segments=12, ring_count=6, location=(0.98, 1.59, 0.85))]
    stamp = pivot(join(stamp, "Led_stamp"), (0.98, 1.59, 0.66))
    return station("St_train", [planter, *trees, lectern, stamp], (32, 0, 0))


def build_serve():
    """06 Serve and watch: a shipping container on the serving rail; three detector lamps."""
    cont = [box("Srv_box", CONTAINER, (2.1, 0.3, 0.25), (1.0, 2.4, 1.05), bevel=0.03),
            box("bracket", STEEL, (1.58, 0.3, 0.0), (0.06, 0.5, 0.06), bevel=0)]
    for k in range(15):
        cont.append(box("rib", CONTAINER, (1.595, -0.82 + k * 0.16, 0.25), (0.03, 0.05, 1.0), bevel=0))
    for y in (-0.9, 1.5):
        cont.append(box("frame", STEEL, (1.6, y, 0.25), (0.05, 0.08, 1.08), bevel=0))
    for z in (-0.27, 0.77):
        cont.append(box("frame", STEEL, (1.6, 0.3, z), (0.05, 2.42, 0.06), bevel=0))
    cont.append(box("plate", WHITE, (1.57, -0.55, 0.6), (0.01, 0.4, 0.16), bevel=0))
    container = join(cont, "Srv_container")
    posts = []
    for k, y in enumerate((-1.9, -1.45, -1.0)):
        p = [rod("post", IRON, (0.85, y, -0.05), 0.04, 1.3, verts=10),
             rod("housing", STEEL, (0.85, y, 0.62), 0.1, 0.1, verts=14),
             box("plaque", WHITE, (0.8, y, 0.2), (0.01, 0.16, 0.1), bevel=0)]
        posts.append(join(p, f"Det_post_{k + 1}"))
        posts.append(ball(f"Det_{k + 1}", GLASS, (0.85, y, 0.75), 0.09))
    return station("St_serve", [container, *posts], (40, 0, 0))


def build_retrain():
    """07 Retrain: a signal arm (CI) and a test board of 64 lamps."""
    sig = [rod("post", IRON, (0.9, 0, 0.45), 0.05, 2.1, verts=10),
           box("foot", IRON, (0.9, 0, -0.58), (0.4, 0.4, 0.06), bevel=0.02),
           rod("lamp", STEEL, (0.86, 0, 1.25), 0.08, 0.12, axis='X', verts=14)]
    sig = join(sig, "Sig_post")
    arm = [box("Sig_arm", RED, (0.82, -0.45, 1.45), (0.04, 0.85, 0.14), bevel=0.01),
           box("stripe", WHITE, (0.8, -0.65, 1.45), (0.01, 0.12, 0.14), bevel=0),
           rod("hub", BRASS, (0.82, 0, 1.45), 0.06, 0.08, axis='X', verts=12)]
    arm = pivot(join(arm, "Sig_arm"), (0.82, 0, 1.45))
    board = [box("Ret_board", IRON, (1.75, -0.8, 0.55), (0.08, 1.3, 1.3), bevel=0.02),
             box("frame", BRASS, (1.7, -0.8, 1.23), (0.04, 1.34, 0.05), bevel=0)]
    for i in range(8):
        for j in range(8):
            board.append(rod("socket", STEEL, (1.7, -0.8 - 0.49 + j * 0.14, 0.55 - 0.49 + i * 0.14), 0.035, 0.03,
                             axis='X', verts=8))
    board = pivot(join(board, "Ret_board"), (1.75, -0.8, 0.55))
    return station("St_retrain", [sig, arm, board], (48, 0, 0))


# ---------------------------------------------------------------------------------------------
reset()
roots = [build_engine(), build_contract(), build_version(), build_features(), build_train(), build_serve(),
         build_retrain()]
pool = build_pool()
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
for o in meshes:
    smooth(o, 35)
unwrap(meshes, margin=0.004)
mat, outs = paint_material("mlops_paint", scale=0.7)
for o in meshes:
    o.data.materials.clear()
    o.data.materials.append(mat)
bake(meshes, mat, outs, "mlops", size=2048)
for key, q in (("lit", 70), ("shadow", 78), ("control", 75)):
    img = bpy.data.images[f"mlops-{key}"]
    if key == "shadow":  # only seen in the dark band: half size is invisible
        img.scale(1024, 1024)
    img.save(quality=q)

flatm = bpy.data.materials.new("mlops")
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
    "tex_kb": {f: round(os.path.getsize(os.path.join(TEX_DIR, f)) / 1024, 1) for f in sorted(os.listdir(TEX_DIR)) if f.startswith("mlops")},
    "objects": sorted(o.name for o in bpy.data.objects if o.parent is None),
    "verts": sum(len(o.data.vertices) for o in meshes),
}
