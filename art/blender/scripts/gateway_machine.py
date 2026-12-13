"""The night machine: the ML Inference Gateway's world (docs/3D-JOURNEYS.md sections 19.6 and 19.7).

Run inside Blender 5.3, one step per call (no single call runs for minutes):
    ns = {}; exec(open(r"D:/portfolio-v3/art/blender/scripts/gateway_machine.py").read(), ns)
    ns['build_all']()            # every part as real geometry, in its own file
    ns['collisions']()           # parts that should not touch, checked with BVH overlap
    ns['bake_atlas']('machine')  # painted maps (lit, shadow, control) through _paint.py
    ns['bake_atlas']('plinth')
    ns['make_textures']()        # the ball's etched band and the painted halo
    ns['export']()               # art/blender/gateway-raw.glb and gateway_machine.blend
    then: python quantize_glb.py ../gateway-raw.glb ../../../public/models/gateway.glb

The helix, the excursion into the orrery and the station anchors are mirrored in
src/lab/gateway/journey.ts (GEO): change one, change both.

Axes: three.js is Y-up and Blender Z-up; the glTF exporter maps Blender (x, y, z) to three (x, z, -y).
`conv` turns a three-space point into Blender space. Each station is modelled in its own frame
(+X inward toward the orrery, +Y forward along the track, +Z up, origin on the ball's centre line)
and set on the helix by its root node, St_<name>.

Each mesh object carries a `gw` property (a glTF extra, userData.gw in three.js) naming its material:
  machine / plinth         painted lacquer with baked maps (the bodies)
  steel                     the thin frame: legs, rails, posts, rings, chain (no UVs, drawn by light and rim)
  glass                     clear glass (fresnel and lamp streaks)
  violet                    the model's machinery (orrery rings, the gRPC tube)
  lamp                      the lamp
  rim                       thin parts drawn by the cool rim alone (harp wires, pegs)
  ball_core / ball_shell / token   prototypes three.js clones
Empties named A_* are anchors three.js reads (token stack, shelf, cups, tray, rack bins, chute tray).
"""
import bpy, bmesh, math, os, random, sys
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

SCRIPTS = r"D:\portfolio-v3\art\blender\scripts"
if SCRIPTS not in sys.path:
    sys.path.insert(0, SCRIPTS)
import importlib, _paint
importlib.reload(_paint)
from _paint import reset, activate, paint_vertex, join, smooth, unwrap, paint_material, bake, TEX_DIR

BLEND = r"D:\portfolio-v3\art\blender\gateway_machine.blend"
GLB = r"D:\portfolio-v3\art\blender\gateway-raw.glb"  # quantize_glb.py writes public/models/gateway.glb

# ---- shared numbers (mirrored in journey.ts GEO) -------------------------------------------------
SPEC = dict(turns=1.75, r0=5.4, r1=7.0, y0=5.2, y1=-3.6, th0=0.5)
EXC = dict(a=0.62, b=0.72, R=1.0, ramp=0.3)  # route leaves the helix for the lamp between u=a and u=b
ORR_Y = 0.8                                    # the lamp's height
FLOOR = -6.6                                   # top of the plinth
ANCHOR = [0.03, 0.155, 0.285, 0.415, 0.545, 0.67, 0.81, 0.99]
TRACK_U0 = 0.016                               # the end stop just behind the funnel
BR = 0.12                                      # ball radius
RAIL = dict(side=0.085, drop=0.1, r=0.014)
LIFT = dict(dth=-0.933, r=7.1)                 # the bucket lift: outboard, between the rack and the cups


def lin(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


# Lit albedo of each finish, in the palette's cool family (Lacquer #12141A, Edge #262B35, Graphite
# #3A404C are what they read as once the light falls away into Lamp-black).
LAC = lin('#3E4450')
DARK = lin('#262B35')
EDGE = lin('#5C6574')
GRAPH = lin('#7D8696')
SIG = lin('#FF5147')
BONE = lin('#ECE6D9')


# ---- helix ----------------------------------------------------------------------------------------
def theta(u):
    return SPEC['th0'] + u * SPEC['turns'] * 2 * math.pi


def base3(u):
    th = theta(u)
    r = SPEC['r0'] + (SPEC['r1'] - SPEC['r0']) * u
    return Vector((r * math.cos(th), SPEC['y0'] + (SPEC['y1'] - SPEC['y0']) * u, r * math.sin(th)))


def exc_s(u):
    if not (EXC['a'] < u < EXC['b']):
        return 0.0
    x = (u - EXC['a']) / (EXC['b'] - EXC['a'])
    m = min(1.0, min(x, 1 - x) / EXC['ramp'])
    return m * m * (3 - 2 * m)


def route3(u):
    p = base3(u)
    s = exc_s(u)
    if s > 0:
        th = theta(u)
        apex = Vector((EXC['R'] * math.cos(th), ORR_Y, EXC['R'] * math.sin(th)))
        p = p.lerp(apex, s)
    return p


def conv(v):
    return Vector((v.x, -v.z, v.y))


def frame3(u):
    """Horizontal forward F and inward I of the helix at u (three space)."""
    F = base3(min(1, u + 1e-4)) - base3(max(0, u - 1e-4))
    F.y = 0
    F.normalize()
    I = F.cross(Vector((0, 1, 0))).normalized()
    return F, I


def station_matrix(u):
    F, I = frame3(u)
    X, Y, Z, T = conv(I), conv(F), Vector((0, 0, 1)), conv(base3(u))
    return Matrix(((X.x, Y.x, Z.x, T.x), (X.y, Y.y, Z.y, T.y), (X.z, Y.z, Z.z, T.z), (0, 0, 0, 1)))


CUR = dict(u=0.0)


def fz():
    """The plinth's height in the current station's frame."""
    return FLOOR - base3(CUR['u']).y


# ---- geometry helpers -----------------------------------------------------------------------------
def tag(o, kind):
    o["gw"] = kind
    return o


def prim(op, name, color, bevel=0.0, segs=2, **kw):
    return _paint.prim(op, name, color, bevel, segs, **kw)


def box(name, color, loc, size, bevel=0.008, rot=(0, 0, 0)):
    return prim(bpy.ops.mesh.primitive_cube_add, name, color, bevel, 1, size=1, location=loc, rotation=rot, scale=size)


def cyl(name, color, loc, r, depth, axis='Z', verts=20, bevel=0.0, fill='NGON'):
    rot = {'X': (0, math.pi / 2, 0), 'Y': (math.pi / 2, 0, 0), 'Z': (0, 0, 0)}[axis]
    return prim(bpy.ops.mesh.primitive_cylinder_add, name, color, bevel, vertices=verts, radius=r, depth=depth,
                location=loc, rotation=rot, end_fill_type=fill)


def rod(name, color, A, B, r, verts=10):
    A, B = Vector(A), Vector(B)
    d = B - A
    q = d.to_track_quat('Z', 'Y')
    return prim(bpy.ops.mesh.primitive_cylinder_add, name, color, 0, vertices=verts, radius=r, depth=d.length,
                location=(A + B) / 2, rotation=q.to_euler())


def beam(name, color, A, B, w, h, bevel=0.006):
    A, B = Vector(A), Vector(B)
    d = B - A
    q = d.to_track_quat('Y', 'Z')
    return box(name, color, (A + B) / 2, (w, d.length, h), bevel, q.to_euler())


def torus(name, color, loc, major, minor, rot=(0, 0, 0), seg=40, mseg=8):
    bpy.ops.mesh.primitive_torus_add(major_segments=seg, minor_segments=mseg, major_radius=major, minor_radius=minor,
                                     location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    activate(o)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    paint_vertex(o, color)
    return o


def sphere(name, color, loc, r, seg=24, rings=12):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=r, location=loc)
    o = bpy.context.active_object
    o.name = name
    paint_vertex(o, color)
    smooth(o, 80)
    return o


def solidify(o, t):
    m = o.modifiers.new("solid", "SOLIDIFY")
    m.thickness = t
    m.offset = 0
    activate(o)
    bpy.ops.object.modifier_apply(modifier="solid")
    return o


def channel(name, color, A, B, w=0.26, h=0.07):
    """An open U-channel from A to B: a floor and two walls."""
    A, B = Vector(A), Vector(B)
    d = (B - A).normalized()
    side = d.cross(Vector((0, 0, 1)))
    if side.length < 1e-3:
        side = Vector((1, 0, 0))
    side.normalize()
    up = side.cross(d).normalized()
    if up.z < 0:
        up = -up
    parts = [beam(name + "_f", color, A, B, w, 0.016)]
    for s in (-1, 1):
        off = side * (s * w / 2) + up * (h / 2)
        parts.append(beam(name + "_w", color, A + off, B + off, 0.016, h))
    return join(parts, name)


def drop_below(o, z):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < z], context='VERTS')
    bm.to_mesh(o.data)
    bm.free()
    return o


def mesh_obj(name, verts, faces, color=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    if color:
        paint_vertex(o, color)
    return o


def sweep(name, pts, r, n=8, color=None, caps=True):
    """A tube of radius r through pts (Blender space), parallel-transported so it never twists."""
    verts, faces = [], []
    m = len(pts)
    prev_a = None
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, m - 1)] - pts[max(i - 1, 0)]).normalized()
        if prev_a is None:
            ref = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
            a = t.cross(ref).normalized()
        else:
            a = (prev_a - t * prev_a.dot(t)).normalized()
        b = t.cross(a).normalized()
        prev_a = a
        for k in range(n):
            ang = 2 * math.pi * k / n
            verts.append(p + (a * math.cos(ang) + b * math.sin(ang)) * r)
    for i in range(m - 1):
        for k in range(n):
            faces.append((i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k))
    if caps:
        faces.append(tuple(range(n))[::-1])
        faces.append(tuple(range((m - 1) * n, m * n)))
    return mesh_obj(name, verts, faces, color)


def set_origin(o, p):
    bpy.context.scene.cursor.location = Vector(p)
    activate(o)
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    return o


def leg(x, y, ztop, r=0.04):
    """A column from ztop down to the plinth, with a foot disc."""
    return [rod("leg", LAC, (x, y, fz()), (x, y, ztop), r, verts=12),
            cyl("foot", DARK, (x, y, fz() + 0.03), r * 3.2, 0.06, verts=20, bevel=0.01)]


def anchor(name, loc):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.12
    e.location = Vector(loc)
    bpy.context.collection.objects.link(e)
    return e


def make_station(name, u, parts):
    root = bpy.data.objects.new(name, None)
    root.empty_display_size = 0.3
    bpy.context.collection.objects.link(root)
    for p in parts:
        p.parent = root
    root.matrix_world = station_matrix(u)
    return root


# ---- 01 the drop: funnel, frame, and the load lever ----------------------------------------------
def build_drop():
    f = prim(bpy.ops.mesh.primitive_cone_add, "Drop_funnel", LAC, 0, vertices=32, radius1=0.15, radius2=0.56,
             depth=0.5, location=(0, -0.15, 0.95), end_fill_type='NOTHING')
    solidify(f, 0.025)
    spout = cyl("spout", LAC, (0, -0.15, 0.45), 0.15, 0.52, fill='NOTHING', verts=24)
    solidify(spout, 0.02)
    collar = torus("collar", EDGE, (0, -0.15, 1.2), 0.565, 0.03, seg=48)
    band = torus("band", EDGE, (0, -0.15, 0.7), 0.16, 0.022, seg=24)
    funnel = join([f, spout, collar, band], "Drop_funnel")
    smooth(funnel)
    fr = [rod("post", LAC, (0.82, -0.15, 0.5), (0.82, -0.15, 1.38), 0.045),
          rod("arm", LAC, (0.82, -0.15, 1.2), (0.57, -0.15, 1.2), 0.03),
          rod("brace", LAC, (0.82, -0.15, 0.7), (0.17, -0.15, 0.7), 0.022)] + leg(0.82, -0.15, 0.52, 0.045)
    frame = join(fr, "Drop_frame")
    smooth(frame)
    quad = torus("quad", EDGE, (-0.66, -0.15, 0.95), 0.34, 0.018, rot=(0, math.pi / 2, 0), seg=48)
    drop_below(quad, 0.02)
    notches = [box("notch", GRAPH, (-0.66, -0.15 + 0.34 * math.sin(a), 0.95 + 0.34 * math.cos(a)), (0.05, 0.02, 0.05),
                   rot=(-a, 0, 0)) for a in np.linspace(-1.1, 1.1, 4)]
    bracket = rod("bracket", LAC, (-0.66, -0.15, 0.95), (-0.17, -0.15, 0.95), 0.022)
    quadrant = join([quad] + notches + [bracket], "Drop_quadrant")
    arm = rod("lever", LAC, (-0.7, -0.15, 0.95), (-0.7, -0.15, 1.36), 0.022)
    knob = sphere("knob", BONE, (-0.7, -0.15, 1.38), 0.055, 16, 8)
    hub = cyl("hub", EDGE, (-0.7, -0.15, 0.95), 0.045, 0.06, axis='X', verts=16)
    lever = join([arm, knob, hub], "Drop_lever")
    set_origin(lever, (-0.7, -0.15, 0.95))
    return [funnel, frame, quadrant, lever, anchor("A_drop", (0, -0.15, 1.2))]


# ---- 02 the token wheel: glass tube of tokens, star wheel, Signal flag, side chute ----------------
def build_tokens():
    hub = cyl("hub", EDGE, (0, 0, 0.36), 0.06, 0.1, axis='X', verts=20, bevel=0.01)
    teeth = []
    for k in range(8):
        a = k * math.pi / 4
        d = Vector((0, -math.sin(a), math.cos(a)))
        teeth.append(box("tooth", EDGE, Vector((0, 0, 0.36)) + d * 0.18, (0.035, 0.05, 0.24), rot=(a, 0, 0)))
    wheel = join([hub] + teeth, "Tok_wheel")
    set_origin(wheel, (0, 0, 0.36))
    fr = [rod("axle", EDGE, (-0.07, 0, 0.36), (0.32, 0, 0.36), 0.02),
          rod("post", LAC, (0.32, 0, 0.0), (0.32, 0, 0.42), 0.04),
          torus("cap", EDGE, (0.52, 0, 0.55), 0.15, 0.028, seg=28),
          torus("cap", EDGE, (0.52, 0, 1.86), 0.15, 0.028, seg=28),
          rod("strap", LAC, (0.7, 0, 0.5), (0.7, 0, 1.95), 0.025),
          rod("tie", LAC, (0.7, 0, 0.55), (0.665, 0, 0.55), 0.02),
          rod("tie", LAC, (0.7, 0, 1.86), (0.665, 0, 1.86), 0.02),
          rod("feed", EDGE, (0.52, 0, 0.53), (0.1, 0, 0.42), 0.03),
          cyl("spigot", EDGE, (0.52, 0, 2.03), 0.045, 0.14, verts=14),
          rod("pipe", LAC, (0.52, 0, 2.1), (0.52, 0.0, 2.6), 0.025),
          cyl("drip", EDGE, (0.52, 0, 2.66), 0.11, 0.12, verts=20, bevel=0.01)]
    fr += leg(0.32, 0, 0.02, 0.04) + leg(0.7, 0, 0.52, 0.03)
    frame = join(fr, "Tok_frame")
    smooth(frame)
    tube = tag(cyl("Tok_tube", LAC, (0.52, 0, 1.2), 0.14, 1.3, fill='NOTHING', verts=28), "glass")
    smooth(tube)
    ch = [channel("ch", LAC, (-0.2, -0.3, -0.14), (-0.5, 0.26, -0.6)),
          box("tray", DARK, (-0.52, 0.45, -0.68), (0.3, 0.46, 0.035))]
    ch += [box("lip", DARK, (-0.52 + dx, 0.45 + dy, -0.64), s) for dx, dy, s in
           ((-0.14, 0, (0.02, 0.46, 0.08)), (0, 0.23, (0.3, 0.02, 0.08)), (0, -0.23, (0.3, 0.02, 0.08)))]
    ch += leg(-0.52, 0.45, -0.7, 0.03)
    chute = join(ch, "Tok_chute")
    fpost = join([rod("fp", EDGE, (-0.33, -0.55, -0.1), (-0.33, -0.55, 0.78), 0.02)] + leg(-0.33, -0.55, -0.08, 0.02),
                 "Tok_flagpost")
    flag = box("Tok_flag", SIG, (-0.33, -0.55, 0.92), (0.025, 0.17, 0.3), bevel=0.006)
    set_origin(flag, (-0.33, -0.55, 0.77))
    return [wheel, frame, tube, chute, fpost, flag, anchor("A_tok", (0.52, 0, 0.6)), anchor("A_chute", (-0.52, 0.45, -0.54))]


# ---- 03 the ledger drum: pinned drum, comb, answered shelf ---------------------------------------
def build_ledger():
    random.seed(3)
    C = Vector((0.62, 0, 0.16))
    drum = cyl("drum", LAC, C, 0.3, 0.9, axis='Y', verts=40, bevel=0.01)
    fl = [cyl("flange", EDGE, C + Vector((0, s * 0.46, 0)), 0.34, 0.035, axis='Y', verts=40, bevel=0.006) for s in (-1, 1)]
    pins = []
    for i in range(54):
        a = random.uniform(0, 2 * math.pi)
        y = random.uniform(-0.4, 0.4)
        d = Vector((math.cos(a), 0, math.sin(a)))
        pins.append(rod("pin", GRAPH, C + Vector((0, y, 0)) + d * 0.29, C + Vector((0, y, 0)) + d * 0.355, 0.016, verts=6))
    drum = join([drum] + fl + pins, "Led_drum")
    smooth(drum)
    set_origin(drum, C)
    fr = [rod("post", LAC, (0.62, s * 0.56, -0.2), (0.62, s * 0.56, 0.18), 0.035) for s in (-1, 1)]
    fr += leg(0.62, -0.56, -0.18, 0.035) + leg(0.62, 0.56, -0.18, 0.035)
    fr.append(rod("axle", EDGE, (0.62, -0.6, 0.16), (0.62, 0.6, 0.16), 0.022))
    frame = join(fr, "Led_frame")
    plate = box("plate", EDGE, (0.27, 0, 0.2), (0.05, 0.76, 0.24))
    tines = [box("tine", EDGE, (0.355, y, 0.2), (0.13, 0.02, 0.03)) for y in np.linspace(-0.33, 0.33, 12)]
    stem = rod("stem", LAC, (0.27, -0.3, 0.08), (0.27, -0.3, -0.3), 0.025)
    comb = join([plate, stem] + tines + leg(0.27, -0.3, -0.28, 0.025), "Led_comb")
    sh = [box("shelf", LAC, (0.5, 0.75, -0.52), (0.36, 0.76, 0.035))]
    sh += [box("lip", LAC, (0.5 + dx, 0.75 + dy, -0.48), s) for dx, dy, s in
           ((0.18, 0, (0.03, 0.76, 0.09)), (0, 0.38, (0.36, 0.03, 0.09)), (0, -0.38, (0.36, 0.03, 0.09)))]
    sh.append(channel("ramp", LAC, (0.32, 0.3, -0.2), (0.46, 0.5, -0.46), w=0.24, h=0.05))
    sh += leg(0.5, 0.75, -0.54, 0.025)
    shelf = join(sh, "Led_shelf")
    return [drum, frame, comb, shelf, anchor("A_shelf", (0.5, 0.75, -0.38))]


# ---- 04 the waiting harp: wires, lane walls (the bulkhead), lifters -------------------------------
HARP_X = 0.55
HARP_LANES = (-0.67, 0.0, 0.67)


def build_harp():
    X = HARP_X
    parts = [box("top", LAC, (X, 0, 1.25), (0.09, 2.18, 0.09)), box("bot", LAC, (X, 0, -0.85), (0.09, 2.18, 0.09))]
    parts += [box("side", LAC, (X, s * 1.07, 0.2), (0.09, 0.09, 2.2)) for s in (-1, 1)]
    parts += leg(X, -1.07, -0.9, 0.045) + leg(X, 1.07, -0.9, 0.045)
    for y in HARP_LANES:
        parts.append(rod("lift", EDGE, (0.3, y, -0.85), (0.3, y, 1.25), 0.018))
        parts.append(rod("lb", EDGE, (0.3, y, 1.25), (X, y, 1.25), 0.016))
        parts.append(rod("lb", EDGE, (0.3, y, -0.85), (X, y, -0.85), 0.016))
    frame = join(parts, "Harp_frame")
    walls = join([box("wall", LAC, (X - 0.03, s * 0.335, 0.2), (0.36, 0.035, 2.1)) for s in (-1, 1)], "Harp_walls")
    wires = []
    for y in np.arange(-0.98, 0.99, 0.05):
        if abs(abs(y) - 0.335) < 0.045:
            continue
        wires.append(sweep("wire", [Vector((X, y, -0.85)), Vector((X, y, 1.25))], 0.005, n=5))
    wires = tag(join(wires, "Harp_wires"), "rim")
    lifters = []
    for i, y in enumerate(HARP_LANES):
        car = box("car", EDGE, (0.3, y, 0), (0.1, 0.18, 0.07))
        cup = torus("cup", GRAPH, (0.19, y, 0.03), 0.07, 0.016, seg=24)
        arm = rod("arm", EDGE, (0.3, y, 0.0), (0.2, y, 0.02), 0.014)
        L = join([car, cup, arm], f"Harp_lifter_{i}")
        set_origin(L, (0.3, y, 0))
        lifters.append(L)
    return [frame, walls, wires] + lifters


# ---- 05 sixteen cups and the Congreve tray (the 15 ms timer) --------------------------------------
CUPS_C = Vector((0.45, 0, 0.66))
CUPS_R = 0.55
TRAY_C = Vector((1.05, -0.95, 0.2))


def build_cups():
    C, R = CUPS_C, CUPS_R
    parts = [torus("rim", LAC, C + Vector((s * 0.07, 0, 0)), R, 0.02, rot=(0, math.pi / 2, 0), seg=64) for s in (-1, 1)]
    parts.append(cyl("hub", EDGE, C, 0.07, 0.22, axis='X', verts=20, bevel=0.01))
    for k in range(6):
        a = k * math.pi / 3
        d = Vector((0, math.cos(a), math.sin(a)))
        for s in (-1, 1):
            o = C + Vector((s * 0.07, 0, 0))
            parts.append(rod("spoke", LAC, o, o + d * R, 0.012, verts=6))
    for k in range(16):
        a = k * math.pi / 8
        p = C + Vector((0, R * math.cos(a), R * math.sin(a)))
        parts.append(cyl("cup", GRAPH, p, 0.078, 0.16, axis='X', verts=18, fill='NOTHING'))
    wheel = join(parts, "Cups_wheel")
    smooth(wheel)
    set_origin(wheel, C)
    fr = [rod("strut", LAC, (C.x + 0.2, s * 0.36, -0.3), (C.x + 0.2, 0, C.z), 0.03) for s in (-1, 1)]
    fr += leg(C.x + 0.2, -0.36, -0.28, 0.03) + leg(C.x + 0.2, 0.36, -0.28, 0.03)
    fr.append(rod("axle", EDGE, (C.x - 0.14, 0, C.z), (C.x + 0.24, 0, C.z), 0.02))
    frame = join(fr, "Cups_frame")
    T = TRAY_C
    tp = [box("plate", LAC, T, (0.55, 0.78, 0.03))]
    for k in range(6):  # ridges with the gap at alternate ends: the timer ball's zigzag
        y = -0.3 + k * 0.12
        dx = 0.065 if k % 2 == 0 else -0.065
        tp.append(box("ridge", EDGE, T + Vector((dx, y, 0.03)), (0.42, 0.018, 0.035)))
    tp += [box("end", EDGE, T + Vector((0, s * 0.385, 0.03)), (0.55, 0.02, 0.05)) for s in (-1, 1)]
    tp += [box("end", EDGE, T + Vector((s * 0.27, 0, 0.03)), (0.02, 0.78, 0.05)) for s in (-1, 1)]
    tray = join(tp, "Cong_tray")
    set_origin(tray, T)
    cb = [box("knife", EDGE, (T.x, T.y, T.z - 0.04), (0.5, 0.05, 0.04))] + leg(T.x, T.y, T.z - 0.05, 0.035)
    base = join(cb, "Cong_base")
    return [wheel, frame, tray, base, anchor("A_cups", C), anchor("A_tray", T)]


# ---- 07 the trip lever: lever, gate pin, Signal flag ---------------------------------------------
def build_breaker():
    base = join([box("fulcrum", EDGE, (0.6, 0, 0.15), (0.13, 0.13, 0.09))] + leg(0.6, 0, 0.12, 0.045), "Brk_base")
    lv = [box("beam", LAC, (0.6, 0, 0.22), (0.06, 1.32, 0.05)), box("bf", EDGE, (0.6, -0.62, 0.26), (0.26, 0.26, 0.02)),
          box("cw", DARK, (0.6, 0.6, 0.2), (0.15, 0.15, 0.15))]
    for dx, dy, s in ((0.12, 0, (0.02, 0.26, 0.09)), (-0.12, 0, (0.02, 0.26, 0.09)), (0, 0.12, (0.26, 0.02, 0.09)),
                      (0, -0.12, (0.26, 0.02, 0.09))):
        lv.append(box("bw", EDGE, (0.6 + dx, -0.62 + dy, 0.3), s))
    lever = join(lv, "Brk_lever")
    set_origin(lever, (0.6, 0, 0.2))
    gate = join([rod("gp", LAC, (s * 0.22, 0.45, -0.14), (s * 0.22, 0.45, 0.38), 0.025) for s in (-1, 1)] +
                [box("gt", LAC, (0, 0.45, 0.39), (0.52, 0.05, 0.05))] +
                [rod("link", EDGE, (0.22, 0.45, 0.39), (0.6, 0.62, 0.24), 0.012)], "Brk_gate")
    pin = rod("Brk_pin", GRAPH, (0, 0.45, 0.37), (0, 0.45, 0.15), 0.02)
    set_origin(pin, (0, 0.45, 0.37))
    fpost = join([rod("fp", EDGE, (-0.33, 0.15, -0.1), (-0.33, 0.15, 0.86), 0.02)] + leg(-0.33, 0.15, -0.08, 0.02),
                 "Brk_flagpost")
    flag = box("Brk_flag", SIG, (-0.33, 0.15, 1.0), (0.025, 0.17, 0.3), bevel=0.006)
    set_origin(flag, (-0.33, 0.15, 0.85))
    return [base, lever, gate, pin, fpost, flag]


# ---- 08 the counting rack: a Galton board ahead of the track's end --------------------------------
RACK = dict(x=0.51, yc=1.5, dy=0.32, bins=8, ztop=-0.15, zbin=-1.6)


def build_rack():
    yc, x = RACK['yc'], RACK['x']
    zb = fz() + 0.08
    zt = RACK['ztop']
    bd = [box("board", DARK, (0.68, yc, (zt + zb) / 2), (0.04, 2.8, zt - zb))]
    bd += [box("edge", EDGE, (0.64, yc, z), (0.08, 2.86, 0.05)) for z in (zt, zb)]
    bd += [box("edge", EDGE, (0.64, yc + s * 1.42, (zt + zb) / 2), (0.08, 0.05, zt - zb)) for s in (-1, 1)]
    bd.append(channel("inlet", LAC, (0.0, 0.08, -0.02), (x, yc - 0.12, -0.16), w=0.27, h=0.05))
    bd += [rod("stay", LAC, (0.68, yc + s * 1.3, zb), (0.9, yc + s * 1.3, zb + 0.9), 0.025) for s in (-1, 1)]
    board = join(bd, "Rack_board")
    pegs = []
    for k in range(7):
        z = -0.42 - k * 0.15
        for i in range(k + 1):
            y = yc + (i - k / 2) * RACK['dy']
            pegs.append(rod("peg", GRAPH, (0.66, y, z), (0.38, y, z), 0.018, verts=8))
    pegs = tag(join(pegs, "Rack_pegs"), "rim")
    y0 = yc - RACK['bins'] / 2 * RACK['dy']
    bins = [box("div", EDGE, (x, y0 + j * RACK['dy'], (RACK['zbin'] + zb) / 2), (0.28, 0.02, RACK['zbin'] - zb))
            for j in range(RACK['bins'] + 1)]
    bins.append(box("floor", EDGE, (x, yc, zb - 0.015), (0.28, RACK['bins'] * RACK['dy'] + 0.04, 0.03)))
    bins = join(bins, "Rack_bins")
    glass = tag(box("Rack_glass", LAC, (0.355, yc, (zt + zb) / 2), (0.008, 2.8, zt - zb), bevel=0), "glass")
    return [board, pegs, bins, glass, anchor("A_rack", (x, y0 + RACK['dy'] / 2, zb + BR))]


# ---- 06 the glass orrery: lamp, chimney, violet rings, frame --------------------------------------
def window_mid():
    return theta((EXC['a'] + EXC['b']) / 2)


def build_orrery():
    C = Vector((0, 0, ORR_Y))
    lamp = tag(sphere("Orr_lamp", BONE, C, 0.32, 32, 16), "lamp")
    chim = tag(cyl("Orr_chimney", LAC, C, 0.46, 1.1, verts=40, fill='NOTHING'), "glass")
    smooth(chim)
    st = [rod("column", LAC, (0, 0, FLOOR), (0, 0, C.z - 0.58), 0.12, verts=24),
          cyl("base", DARK, (0, 0, FLOOR + 0.06), 1.1, 0.12, verts=48, bevel=0.02),
          cyl("step", LAC, (0, 0, FLOOR + 0.17), 0.7, 0.1, verts=40, bevel=0.015),
          cyl("capital", LAC, (0, 0, C.z - 0.6), 0.52, 0.06, verts=40, bevel=0.01),
          torus("collar", EDGE, (0, 0, C.z - 0.55), 0.47, 0.025, seg=48),
          torus("collar", EDGE, (0, 0, C.z + 0.55), 0.47, 0.025, seg=48),
          torus("mid", EDGE, (0, 0, (FLOOR + C.z) / 2), 0.15, 0.03, seg=24),
          cyl("finial", EDGE, (0, 0, C.z + 0.62), 0.08, 0.14, verts=16)]
    stand = join(st, "Orr_stand")
    smooth(stand)
    wm = window_mid()
    dir3 = Vector((math.cos(wm), 0, math.sin(wm)))       # toward the tube's window (three)
    perp3 = Vector((-math.sin(wm), 0, math.cos(wm)))
    dirb, perpb = conv(dir3), conv(perp3)
    # the meridian stands across the window (it never meets the tube); the gallery ring sits below it
    q = dirb.to_track_quat('Z', 'Y')
    fr = [torus("meridian", EDGE, C, 2.68, 0.035, rot=q.to_euler(), seg=96, mseg=6),
          torus("gallery", EDGE, C + Vector((0, 0, -1.0)), 2.68, 0.035, seg=96, mseg=6)]
    for k in range(5):
        a = wm + math.pi + (k - 2) * 0.7
        d = Vector((math.cos(a), -math.sin(a), 0))
        fr.append(rod("strut", LAC, Vector((0, 0, C.z - 1.7)) + d * 0.12, Vector((0, 0, C.z - 1.0)) + d * 2.66, 0.022))
    frame = join(fr, "Orr_frame")
    rings = []
    for i, (major, minor, tilt) in enumerate(((1.3, 0.022, 0.42), (1.85, 0.024, 0.3), (2.4, 0.03, 0.24))):
        # tilted about the axis across the window, high side over the tube
        r = torus(f"Orr_ring_{i}", LAC, C, major, minor, seg=96, mseg=8)
        r.data.transform(Matrix.Rotation(tilt, 4, perpb))  # mesh data sits about the object's origin, C
        rings.append(tag(r, "violet"))
    planets = []
    for i, (ring, rr, s) in enumerate(((rings[0], 1.3, 0.07), (rings[1], 1.85, 0.09))):
        pl = sphere(f"Orr_planet_{i}", GRAPH, (0, 0, 0), s, 16, 8)
        pl.parent = ring
        pl.location = (-perpb) * rr   # on the ring's level line, away from the tube
        planets.append(pl)
    return [lamp, chim, stand, frame] + rings + planets


# ---- track, gRPC tube, return lift, plinth --------------------------------------------------------
def samples(a, b, n):
    return [a + (b - a) * i / n for i in range(n + 1)]


def adiff(x, y):
    d = abs(x - y) % (2 * math.pi)
    return min(d, 2 * math.pi - d)


def build_track():
    rails, ties, posts = [], [], []
    spans = [(TRACK_U0, EXC['a'] + 0.002), (EXC['b'] - 0.002, 1.0)]
    for a, b in spans:
        us = samples(a, b, int((b - a) * 520))
        for s in (-1, 1):
            pts = []
            for u in us:
                F, I = frame3(u)
                pts.append(conv(route3(u) + I * (s * RAIL['side']) + Vector((0, -RAIL['drop'], 0))))
            rails.append(sweep("rail", pts, RAIL['r'], n=5, color=EDGE))
        acc, last = 0.0, route3(a)
        for u in samples(a, b, int((b - a) * 2800)):
            p = route3(u)
            acc += (p - last).length
            last = p
            if acc < 0.42:
                continue
            acc = 0.0
            F, I = frame3(u)
            c = p + Vector((0, -RAIL['drop'] - 0.03, 0))
            vs = [conv(c + I * dx + Vector((0, dy, 0)) + F * dz)
                  for dx in (-0.15, 0.15) for dy in (-0.018, 0.018) for dz in (-0.025, 0.025)]
            faces = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
            ties.append(mesh_obj("tie", vs, faces, LAC))
    # the end stop behind the funnel
    F, I = frame3(TRACK_U0)
    p = route3(TRACK_U0)
    q = conv(F).to_track_quat('Y', 'Z')
    stop = box("stop", EDGE, conv(p + Vector((0, -0.02, 0)) - F * 0.02), (0.34, 0.06, 0.2), rot=q.to_euler())
    # posts: outboard, down to the plinth, clear of stations below and of the gRPC tube
    wa, wb = theta(EXC['a']), theta(EXC['b'])
    for u in samples(0.05, 0.97, 30):
        if EXC['a'] - 0.035 < u < EXC['b'] + 0.035:
            continue
        if any(abs(us - u) < 0.03 for us in ANCHOR):
            continue
        th = theta(u)
        if any(us > u and adiff(th, theta(us)) < 0.45 for us in ANCHOR):
            continue
        if u < EXC['a'] and (adiff(th, wa) < 0.3 or adiff(th, wb) < 0.3 or adiff(th, (wa + wb) / 2) < (wb - wa) / 2):
            continue
        F, I = frame3(u)
        top = route3(u) - I * 0.22 + Vector((0, -RAIL['drop'] - 0.06, 0))
        posts.append(sweep("post", [conv(top), conv(Vector((top.x, FLOOR, top.z)))], 0.03, n=8, color=LAC))
        posts.append(sweep("arm", [conv(top), conv(route3(u) + Vector((0, -RAIL['drop'] - 0.06, 0)))], 0.02, n=6,
                           color=LAC))
        posts.append(prim(bpy.ops.mesh.primitive_cylinder_add, "pf", DARK, 0.008, vertices=16, radius=0.1, depth=0.05,
                          location=conv(Vector((top.x, FLOOR + 0.025, top.z)))))
    track = join(rails + ties + [stop], "Track")
    smooth(track, 50)
    posts = join(posts, "Track_posts")
    us = samples(EXC['a'], EXC['b'], 170)
    tube = tag(sweep("Grpc_tube", [conv(route3(u)) for u in us], 0.17, n=14, caps=False), "violet")
    smooth(tube)
    cl = []
    for u in (EXC['a'] + 0.004, EXC['a'] + 0.015, EXC['a'] + 0.026, EXC['b'] - 0.026, EXC['b'] - 0.015,
              EXC['b'] - 0.004):
        p = route3(u)
        t = (route3(u + 1e-4) - route3(u - 1e-4)).normalized()
        q = conv(t).to_track_quat('Z', 'Y')
        cl.append(torus("clamp", EDGE, conv(p), 0.18, 0.022, rot=q.to_euler(), seg=24, mseg=6))
    for u in (EXC['a'] + 0.015, EXC['b'] - 0.015):
        p = route3(u)
        cl.append(rod("leg", LAC, conv(p + Vector((0, -0.19, 0))), conv(Vector((p.x, FLOOR, p.z))), 0.03))
        cl.append(cyl("lf", DARK, conv(Vector((p.x, FLOOR + 0.025, p.z))), 0.1, 0.05, verts=16, bevel=0.008))
    clamps = join(cl, "Grpc_clamps")
    return [track, posts, tube, clamps]


def build_lift(drop_root):
    th = SPEC['th0'] + LIFT['dth']
    radial = Vector((math.cos(th), 0, math.sin(th)))
    tang = Vector((-math.sin(th), 0, math.cos(th)))
    c = radial * LIFT['r']
    funnel_top = drop_root.matrix_world @ Vector((0, -0.15, 1.25))   # Blender space
    top_y = funnel_top.z + 0.6
    parts = []
    for s in (-1, 1):
        a = c + tang * (s * 0.16)
        parts.append(rod("rail", LAC, conv(Vector((a.x, FLOOR, a.z))), conv(Vector((a.x, top_y, a.z))), 0.035))
    for y in np.arange(FLOOR + 0.6, top_y, 0.9):
        parts.append(rod("rung", EDGE, conv(c - tang * 0.16 + Vector((0, y, 0))),
                         conv(c + tang * 0.16 + Vector((0, y, 0))), 0.015))
    wq = conv(tang).to_track_quat('Z', 'Y')
    parts.append(torus("head", EDGE, conv(c + Vector((0, top_y, 0))), 0.2, 0.025, rot=wq.to_euler(), seg=32))
    parts.append(torus("foot", EDGE, conv(c + Vector((0, FLOOR + 0.3, 0))), 0.2, 0.025, rot=wq.to_euler(), seg=32))
    parts.append(cyl("base", DARK, conv(c + Vector((0, FLOOR + 0.04, 0))), 0.35, 0.08, verts=24, bevel=0.01))
    tower = join(parts, "Lift_tower")
    smooth(tower)
    chain = []
    for y in np.arange(FLOOR + 0.35, top_y - 0.1, 0.42):
        p = c - radial * 0.08 + Vector((0, y, 0))
        chain.append(box("bucket", GRAPH, conv(p), (0.14, 0.14, 0.06), bevel=0))
        chain.append(rod("link", EDGE, conv(p), conv(p + Vector((0, 0.42, 0))), 0.01, verts=5))
    chain = join(chain, "Lift_chain")
    head = conv(c + Vector((0, top_y, 0)))
    hop = c - radial * 0.45
    hp = [channel("c1", LAC, head, funnel_top + Vector((0, 0, 0.3)), w=0.24),
          box("hopper", DARK, conv(hop + Vector((0, FLOOR + 0.16, 0))), (0.5, 0.5, 0.3), bevel=0.02),
          rod("feed", EDGE, conv(hop + Vector((0, FLOOR + 0.3, 0))), conv(c + Vector((0, FLOOR + 0.4, 0))), 0.03)]
    chutes = join(hp, "Lift_chutes")
    return [tower, chain, chutes]


def build_plinth():
    p = cyl("Plinth", DARK, (0, 0, FLOOR - 0.25), 8.8, 0.5, verts=96, bevel=0.04)
    ring = torus("lip", EDGE, (0, 0, FLOOR - 0.02), 8.78, 0.03, seg=96, mseg=6)
    return join([p, ring], "Plinth")


def build_protos():
    core = tag(sphere("Ball_core", BONE, (0, 0, 0), 0.068, 20, 12), "ball_core")
    shell = tag(sphere("Ball_shell", BONE, (0, 0, 0), BR, 32, 16), "ball_shell")
    token = tag(cyl("Token", BONE, (0, 0, 0), 0.1, 0.045, verts=24, bevel=0.012), "token")
    for o in (core, shell, token):
        o.location = (0, 0, FLOOR - 3)  # out of sight; three.js clones them
    return [core, shell, token]


# ---- the whole machine ----------------------------------------------------------------------------
STEEL = {"Drop_frame", "Drop_quadrant", "Tok_frame", "Tok_flagpost", "Brk_flagpost", "Led_frame", "Harp_frame",
         "Cups_frame", "Cong_base", "Brk_base", "Brk_gate", "Brk_pin", "Orr_frame", "Orr_planet_0", "Orr_planet_1",
         "Lift_tower", "Lift_chain"}

STATIONS = (("St_drop", 0, build_drop), ("St_tokens", 1, build_tokens), ("St_ledger", 2, build_ledger),
            ("St_harp", 3, build_harp), ("St_cups", 4, build_cups), ("St_breaker", 6, build_breaker),
            ("St_rack", 7, build_rack))


def build_all():
    if bpy.data.filepath and not bpy.data.filepath.endswith("gateway_machine.blend"):
        raise RuntimeError("another scene is open: run bpy.ops.wm.read_homefile(use_empty=True) in its own call first")
    reset()
    painted, roots = [], {}
    for name, i, fn in STATIONS:
        u = 1.0 if name == "St_rack" else ANCHOR[i]
        CUR['u'] = u
        parts = fn()
        roots[name] = make_station(name, u, parts)
        painted += [p for p in parts if p.type == 'MESH' and "gw" not in p.keys()]
    bpy.context.view_layer.update()
    orr = build_orrery()
    painted += [p for p in orr if "gw" not in p.keys()]
    lift = build_lift(roots["St_drop"])
    painted += lift
    trk = build_track()
    plinth = build_plinth()
    build_protos()
    for p in painted:
        tag(p, "steel" if p.name in STEEL else "machine")
    for p in trk:
        if "gw" not in p.keys():
            tag(p, "steel")
    tag(plinth, "plinth")
    for o in bpy.data.objects:
        if o.type == 'MESH':
            o.data.name = o.name
            if o.get("gw") not in ("rim",):
                smooth(o, 50)  # one normal per vertex wherever the surface turns gently: fewer split vertices
            if o.get("gw") in ("steel", "rim", "violet", "lamp"):
                while o.data.uv_layers:
                    o.data.uv_layers.remove(o.data.uv_layers[0])  # untextured: no seams, half the vertices
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    kinds, verts = {}, 0
    for o in bpy.data.objects:
        if o.type == 'MESH':
            kinds[o.get("gw", "?")] = kinds.get(o.get("gw", "?"), 0) + 1
            verts += len(o.data.vertices)
    return {"kinds": kinds, "verts": verts, "objects": len(bpy.data.objects)}


def _bvh(o):
    dg = bpy.context.evaluated_depsgraph_get()
    bm = bmesh.new()
    bm.from_object(o, dg)
    bm.transform(o.matrix_world)
    t = BVHTree.FromBMesh(bm)
    bm.free()
    return t


def collisions():
    """Pairs of parts whose surfaces intersect, other than parts meant to meet."""
    objs = [o for o in bpy.data.objects if o.type == 'MESH' and o.get("gw") not in ("ball_core", "ball_shell", "token")]
    group = {}
    for o in objs:
        top = o
        while top.parent:
            top = top.parent
        group[o.name] = top.name
    trees = {o.name: _bvh(o) for o in objs}
    boxes = {}
    for o in objs:
        w = [o.matrix_world @ Vector(c) for c in o.bound_box]
        boxes[o.name] = (Vector([min(v[i] for v in w) for i in range(3)]), Vector([max(v[i] for v in w) for i in range(3)]))
    hits = []
    names = list(trees)
    meant = {frozenset(p) for p in (("Track", "Track_posts"), ("Grpc_tube", "Grpc_clamps"), ("Track", "Grpc_tube"),
                                    ("Orr_lamp", "Orr_chimney"), ("Orr_stand", "Orr_chimney"), ("Orr_stand", "Orr_frame"),
                                    ("Plinth", "Orr_stand"), ("Orr_ring_0", "Orr_planet_0"), ("Orr_ring_1", "Orr_planet_1"),
                                    ("Lift_tower", "Lift_chain"), ("Lift_tower", "Lift_chutes"), ("Lift_chain", "Lift_chutes"), ("Lift_tower", "Plinth"),
                                    ("Track_posts", "Plinth"), ("Grpc_clamps", "Plinth"), ("Track", "Lift_chutes"))}
    for i, a in enumerate(names):
        for b in names[i + 1:]:
            if group[a] == group[b] and group[a].startswith("St_"):
                continue  # a station's own parts are built to meet
            if frozenset((a, b)) in meant:
                continue
            (amin, amax), (bmin, bmax) = boxes[a], boxes[b]
            if any(amax[k] < bmin[k] or bmax[k] < amin[k] for k in range(3)):
                continue
            ov = trees[a].overlap(trees[b])
            if ov:
                hits.append((a, b, len(ov)))
    # a part of a station touching the plinth through its legs is meant too
    hits = [h for h in hits if not ("Plinth" in h[:2] and (group[h[0]].startswith("St_") or group[h[1]].startswith("St_")))]
    return {"hits": hits[:60], "count": len(hits)}


def bake_atlas(kind):
    sizes = {"machine": (2048, 0.55), "plinth": (1024, 2.5)}
    size, scale = sizes[kind]
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'GPU'
    sc.cycles.samples = 48
    objs = [o for o in bpy.data.objects if o.type == 'MESH' and o.get("gw") == kind]
    for o in objs:
        o.hide_set(False)
        o.hide_render = False
    unwrap(objs, margin=0.004 if kind != "plinth" else 0.02)
    mat, outs = paint_material(f"gw_{kind}_paint", scale=scale)
    for o in objs:
        o.data.materials.clear()
        o.data.materials.append(mat)
    paths = bake(objs, mat, outs, f"gw-{kind}", size=size)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    return {"objects": len(objs), "maps": paths}


def _save_gray(name, arr):
    h, w = arr.shape
    img = bpy.data.images.get(name) or bpy.data.images.new(name, w, h, alpha=False)
    if tuple(img.size) != (w, h):
        img.scale(w, h)
    img.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[..., 0] = rgba[..., 1] = rgba[..., 2] = np.clip(arr, 0, 1)
    img.pixels.foreach_set(rgba.ravel())
    p = os.path.join(TEX_DIR, f"{name}.webp")
    img.filepath_raw = p
    img.file_format = 'WEBP'
    img.save(quality=92)
    return p


def make_textures():
    rng = np.random.default_rng(11)
    # the etched key round each ball's equator, mapped to a band of the sphere: 1 clear, 0 etched
    w, h = 512, 64
    etch = np.ones((h, w), dtype=np.float32)
    etch[6:9, :] = 0.15
    etch[h - 9:h - 6, :] = 0.15
    x = 6
    while x < w - 14:
        gw = int(rng.integers(8, 14))
        for _ in range(int(rng.integers(2, 5))):  # a glyph: a few strokes in a box
            if rng.random() < 0.5:
                y0 = int(rng.integers(16, 44))
                etch[y0:y0 + 3, x:x + gw] = 0.0
            else:
                x0 = x + int(rng.integers(0, gw - 2))
                y0 = int(rng.integers(16, 30))
                etch[y0:y0 + int(rng.integers(10, 26)), x0:x0 + 3] = 0.0
        x += gw + int(rng.integers(4, 9))
    p1 = _save_gray("gw-etch", etch)
    # a painted halo: a brushed ring, uneven in width and value, with a soft inner wash
    n = 256
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    dx, dy = (xx - n / 2 + 0.5) / (n / 2), (yy - n / 2 + 0.5) / (n / 2)
    r = np.sqrt(dx * dx + dy * dy)
    th = np.arctan2(dy, dx)
    wob = sum(np.sin(k * th + rng.uniform(0, 6.28)) / k for k in range(3, 11))
    edge = 0.66 + 0.035 * wob
    width = 0.11 + 0.04 * np.sin(2 * th + 1.3) + 0.02 * np.sin(7 * th)
    ring = np.exp(-((r - edge) / width) ** 2)
    streak = 0.72 + 0.28 * np.sin(th * 23 + 8 * r + np.sin(th * 5) * 2.0)
    wash = 0.32 * np.clip(1 - r / 0.7, 0, 1) ** 1.6
    halo = np.clip(ring * streak + wash, 0, 1) * np.clip((1.0 - r) / 0.08, 0, 1)
    p2 = _save_gray("gw-halo", halo)
    return {"etch": p1, "halo": p2}


def export():
    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.data.objects:
        if o.type in ('MESH', 'EMPTY'):
            o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=GLB, export_format='GLB', use_selection=True, export_apply=True,
                              export_materials='PLACEHOLDER', export_animations=False, export_yup=True,
                              export_vertex_color='NONE', export_attributes=False, export_extras=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND)
    return {"glb": GLB, "bytes": os.path.getsize(GLB)}
