"""
The cover title: PRATHAMESH KADAM as lettering cut for this site, not set in a font.

Each letter is a hand-cut outline (straight cuts, chamfered corners, the slight wobble a lino knife
leaves) on a 10-unit cap height, extruded into a block, and lit by one lamp. Run inside Blender 5.x:
    exec(open(r"D:/portfolio-v3/art/blender/scripts/cover_title.py").read())
It builds its own scene, "PK Title", and leaves any other scene untouched. Rendering is done by
render_title() at the bottom, which writes two passes (fills, ink) for compositing outside Blender.
"""
import bpy, bmesh, math, random
from mathutils import Vector, Matrix

SCENE = "PK Title"
OUT = "D:/portfolio-v3/art/blender/renders/"

# ---------------------------------------------------------------- letters (cap height 10)
# Each glyph: (advance width, [outer polygon], [holes...]). Counter-clockwise outer, any-order holes.
G = {
    "P": (7.0, [(0,0),(2.8,0),(2.8,3.8),(5.0,3.8),(7.0,5.7),(7.0,8.2),(5.2,10),(0,10)],
         [[(2.8,6.0),(4.0,6.0),(4.4,6.5),(4.4,7.6),(4.0,8.0),(2.8,8.0)]]),
    "R": (7.6, [(0,0),(2.8,0),(2.8,3.6),(3.6,3.6),(5.0,0),(7.6,0),(5.8,4.3),(7.0,5.5),(7.0,8.2),(5.2,10),(0,10)],
         [[(2.8,6.0),(4.0,6.0),(4.4,6.5),(4.4,7.6),(4.0,8.0),(2.8,8.0)]]),
    "A": (8.0, [(0,0),(2.7,0),(3.1,1.8),(4.9,1.8),(5.3,0),(8.0,0),(5.4,10),(2.6,10)],
         [[(3.55,3.7),(4.45,3.7),(4.0,6.4)]]),
    "T": (7.6, [(2.4,0),(5.2,0),(5.2,7.6),(7.6,7.6),(7.6,10),(0,10),(0,7.6),(2.4,7.6)], []),
    "H": (7.6, [(0,0),(2.7,0),(2.7,3.9),(4.9,3.9),(4.9,0),(7.6,0),(7.6,10),(4.9,10),(4.9,6.1),(2.7,6.1),(2.7,10),(0,10)], []),
    "M": (10.0, [(0,0),(2.5,0),(2.5,5.4),(4.0,2.2),(6.0,2.2),(7.5,5.4),(7.5,0),(10,0),(10,10),(7.6,10),(5.0,4.9),(2.4,10),(0,10)], []),
    "E": (6.6, [(0,0),(6.6,0),(6.6,2.3),(2.8,2.3),(2.8,3.9),(5.8,3.9),(5.8,6.1),(2.8,6.1),(2.8,7.7),(6.4,7.7),(6.4,10),(0,10)], []),
    "S": (7.0, [(0,0),(5.6,0),(7.0,1.4),(7.0,4.7),(5.6,6.1),(2.8,6.1),(2.8,7.8),(6.8,7.8),(6.8,10),(1.4,10),(0,8.6),(0,5.3),(1.4,3.9),(4.2,3.9),(4.2,2.2),(0,2.2)], []),
    "K": (7.8, [(0,0),(2.7,0),(2.7,3.4),(3.4,4.2),(5.2,0),(8.0,0),(5.2,5.9),(7.8,10),(4.9,10),(2.7,6.6),(2.7,10),(0,10)], []),
    "D": (7.4, [(0,0),(5.0,0),(7.4,2.4),(7.4,7.6),(5.0,10),(0,10)],
         [[(2.8,2.2),(4.2,2.2),(4.7,2.9),(4.7,7.1),(4.2,7.8),(2.8,7.8)]]),
}
TRACK = 0.75
DEPTH = 2.2        # how deep the block is cut
WOBBLE = 0.07      # the knife's wobble, in cap-height units


def cut(pts, rng):
    """The hand: nudge every corner a little, never enough to change the letter."""
    return [(x + rng.uniform(-WOBBLE, WOBBLE), y + rng.uniform(-WOBBLE, WOBBLE)) for x, y in pts]


def glyph_mesh(name, ch, rng):
    """A filled 2D curve does the even-odd fill (so counters come out as holes), the extrude cuts
    the block; then it becomes a mesh so faces and sides can take their own inks."""
    adv, outer, holes = G[ch]
    loops = [cut(outer, rng)] + [cut(h, rng) for h in holes]
    cu = bpy.data.curves.new(name + "_cu", "CURVE")
    cu.dimensions = "2D"
    cu.fill_mode = "BOTH"
    cu.extrude = DEPTH / 2
    for loop in loops:
        sp = cu.splines.new("POLY")
        sp.points.add(len(loop) - 1)
        for p, (x, y) in zip(sp.points, loop):
            p.co = (x, y, 0, 1)
        sp.use_cyclic_u = True
    tmp = bpy.data.objects.new(name + "_tmp", cu)
    bpy.context.scene.collection.objects.link(tmp)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg))
    me.name = name
    bpy.data.objects.remove(tmp, do_unlink=True)
    bpy.data.curves.remove(cu)
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.dissolve_limit(bm, angle_limit=0.01, verts=bm.verts, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    # material 0 = the face of the letter, 1 = the cut sides, 2 = the back
    for p in me.polygons:
        p.material_index = 0 if p.normal.z > 0.9 else (2 if p.normal.z < -0.9 else 1)
    return me, adv


# ---------------------------------------------------------------- shading
def hex_rgb(h, a=1.0):
    h = h.lstrip("#")
    srgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    return (*lin, a)


def toon(name, lit, shade, dots=None, dot_cells=110):
    """Two flat tones split by the lamp; in the shade, a screen of dots (in screen space, so the
    dot size never changes with depth, as on a printed page)."""
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree; N = nt.nodes; L = nt.links
    N.clear()
    out = N.new("ShaderNodeOutputMaterial")
    dif = N.new("ShaderNodeBsdfDiffuse")
    s2r = N.new("ShaderNodeShaderToRGB")
    ramp = N.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "CONSTANT"
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = hex_rgb(shade)
    ramp.color_ramp.elements[1].position = 0.16
    ramp.color_ramp.elements[1].color = hex_rgb(lit)
    L.new(dif.outputs[0], s2r.inputs[0])
    bw = N.new("ShaderNodeRGBToBW")
    L.new(s2r.outputs[0], bw.inputs[0])
    L.new(bw.outputs[0], ramp.inputs[0])
    col = ramp.outputs[0]
    if dots:
        # screen-space dot screen: cells over the window, dot radius grows as the light falls
        tc = N.new("ShaderNodeTexCoord")
        sep = N.new("ShaderNodeSeparateXYZ"); L.new(tc.outputs["Window"], sep.inputs[0])
        ax = N.new("ShaderNodeMath"); ax.operation = "MULTIPLY"; ax.inputs[1].default_value = dot_cells * 16 / 7
        ay = N.new("ShaderNodeMath"); ay.operation = "MULTIPLY"; ay.inputs[1].default_value = dot_cells
        L.new(sep.outputs[0], ax.inputs[0]); L.new(sep.outputs[1], ay.inputs[0])
        comb = N.new("ShaderNodeCombineXYZ"); L.new(ax.outputs[0], comb.inputs[0]); L.new(ay.outputs[0], comb.inputs[1])
        # rotate the screen 15 degrees, as a printer would for one ink
        rot = N.new("ShaderNodeVectorRotate"); rot.rotation_type = "Z_AXIS"; rot.inputs["Angle"].default_value = math.radians(15)
        L.new(comb.outputs[0], rot.inputs["Vector"])
        fr = N.new("ShaderNodeVectorMath"); fr.operation = "FRACTION"; L.new(rot.outputs[0], fr.inputs[0])
        off = N.new("ShaderNodeVectorMath"); off.operation = "SUBTRACT"; off.inputs[1].default_value = (0.5, 0.5, 0)
        L.new(fr.outputs[0], off.inputs[0])
        ln = N.new("ShaderNodeVectorMath"); ln.operation = "LENGTH"; L.new(off.outputs[0], ln.inputs[0])
        inv = N.new("ShaderNodeMath"); inv.operation = "SUBTRACT"; inv.inputs[0].default_value = 1.0
        L.new(bw.outputs[0], inv.inputs[1])
        rad = N.new("ShaderNodeMath"); rad.operation = "MULTIPLY"; rad.inputs[1].default_value = 0.62
        L.new(inv.outputs[0], rad.inputs[0])
        lt = N.new("ShaderNodeMath"); lt.operation = "LESS_THAN"
        L.new(ln.outputs[1], lt.inputs[0]); L.new(rad.outputs[0], lt.inputs[1])
        mix = N.new("ShaderNodeMix"); mix.data_type = "RGBA"
        L.new(lt.outputs[0], mix.inputs["Factor"])
        L.new(col, mix.inputs["A"])
        mix.inputs["B"].default_value = hex_rgb(dots)
        col = mix.outputs["Result"]
    em = N.new("ShaderNodeEmission")
    L.new(col, em.inputs[0])
    L.new(em.outputs[0], out.inputs[0])
    return m


def face_ink(name, top="#ffd27a", foot="#ff7a3d", cells=150):
    """The face of each letter: the light ink, with the darker ink printed up from the foot through
    a dot screen that thins out towards the top (a graded screen, the way a comic gets a fade
    without a gradient). Measured in each letter's own height, so every letter fades the same."""
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    N = m.node_tree.nodes; L = m.node_tree.links
    N.clear()
    out = N.new("ShaderNodeOutputMaterial")
    tc = N.new("ShaderNodeTexCoord")
    # height in the letter: object y runs 0 (foot) to 10 (top)
    sy = N.new("ShaderNodeSeparateXYZ"); L.new(tc.outputs["Object"], sy.inputs[0])
    h = N.new("ShaderNodeMapRange"); h.inputs["From Min"].default_value = 0.4; h.inputs["From Max"].default_value = 6.4
    h.inputs["To Min"].default_value = 0.72; h.inputs["To Max"].default_value = 0.0; h.clamp = True
    L.new(sy.outputs[1], h.inputs["Value"])
    # the screen, in window space
    sep = N.new("ShaderNodeSeparateXYZ"); L.new(tc.outputs["Window"], sep.inputs[0])
    ax = N.new("ShaderNodeMath"); ax.operation = "MULTIPLY"; ax.inputs[1].default_value = cells * 16 / 7
    ay = N.new("ShaderNodeMath"); ay.operation = "MULTIPLY"; ay.inputs[1].default_value = cells
    L.new(sep.outputs[0], ax.inputs[0]); L.new(sep.outputs[1], ay.inputs[0])
    comb = N.new("ShaderNodeCombineXYZ"); L.new(ax.outputs[0], comb.inputs[0]); L.new(ay.outputs[0], comb.inputs[1])
    rot = N.new("ShaderNodeVectorRotate"); rot.rotation_type = "Z_AXIS"; rot.inputs["Angle"].default_value = math.radians(75)
    L.new(comb.outputs[0], rot.inputs["Vector"])
    fr = N.new("ShaderNodeVectorMath"); fr.operation = "FRACTION"; L.new(rot.outputs[0], fr.inputs[0])
    off = N.new("ShaderNodeVectorMath"); off.operation = "SUBTRACT"; off.inputs[1].default_value = (0.5, 0.5, 0)
    L.new(fr.outputs[0], off.inputs[0])
    ln = N.new("ShaderNodeVectorMath"); ln.operation = "LENGTH"; L.new(off.outputs[0], ln.inputs[0])
    lt = N.new("ShaderNodeMath"); lt.operation = "LESS_THAN"
    L.new(ln.outputs[1], lt.inputs[0]); L.new(h.outputs[0], lt.inputs[1])
    mix = N.new("ShaderNodeMix"); mix.data_type = "RGBA"
    L.new(lt.outputs[0], mix.inputs["Factor"])
    mix.inputs["A"].default_value = hex_rgb(top)
    mix.inputs["B"].default_value = hex_rgb(foot)
    em = N.new("ShaderNodeEmission"); L.new(mix.outputs["Result"], em.inputs[0])
    L.new(em.outputs[0], out.inputs[0])
    return m


# ---------------------------------------------------------------- build
def build(seed=7):
    old = bpy.data.scenes.get(SCENE)
    if old:
        for o in list(old.objects):
            bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.scenes.remove(old)
    sc = bpy.data.scenes.new(SCENE)
    bpy.context.window.scene = sc
    rng = random.Random(seed)

    face = face_ink("pk_face")
    side = toon("pk_side", lit="#e6458c", shade="#5b1d55", dots="#2a0f2e", dot_cells=120)
    back = toon("pk_back", lit="#2a0f2e", shade="#2a0f2e")

    lines = [("PRATHAMESH", 0.0, 1.0), ("KADAM", -12.2, 1.0)]
    root = bpy.data.objects.new("PK_Title", None)
    sc.collection.objects.link(root)
    widths = []
    for word, y0, scale in lines:
        x = 0.0
        objs = []
        for i, ch in enumerate(word):
            me, adv = glyph_mesh(f"pk_{word}_{i}_{ch}", ch, rng)
            for m in (face, side, back):
                me.materials.append(m)
            ob = bpy.data.objects.new(me.name, me)
            sc.collection.objects.link(ob)
            ob.parent = root
            # comic lettering bounces: a small lift and lean per letter, never the same twice
            ob.location = (x * scale, y0 + rng.uniform(-0.25, 0.25), 0)
            ob.rotation_euler = (0, 0, math.radians(rng.uniform(-2.2, 2.2)))
            ob.scale = (scale, scale, 1)
            objs.append(ob)
            x += adv + TRACK
        widths.append((objs, (x - TRACK) * scale))
    # centre each line on the first line's width
    full = widths[0][1]
    for objs, w in widths:
        dx = (full - w) / 2 - full / 2
        for ob in objs:
            ob.location.x += dx
    # the block leans back and turns a little, so its cut sides show under and beside the face
    root.rotation_euler = (math.radians(-14), math.radians(9), math.radians(2.5))
    root.location = (0, 1.0, 0)

    cam_data = bpy.data.cameras.new("pk_cam"); cam_data.lens = 40
    cam = bpy.data.objects.new("pk_cam", cam_data); sc.collection.objects.link(cam)
    cam.location = (-0.6, -1.0, 112)   # straight on: the block's own lean shows the cut sides
    cam.rotation_euler = (0, 0, 0)
    sc.camera = cam

    sun_d = bpy.data.lights.new("pk_lamp", "SUN"); sun_d.energy = 4
    sun = bpy.data.objects.new("pk_lamp", sun_d); sc.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(35), math.radians(-38), math.radians(20))

    r = sc.render
    r.engine = "BLENDER_EEVEE"
    r.resolution_x, r.resolution_y = 2800, 1225   # 16:7
    r.film_transparent = True
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    r.use_freestyle = True
    r.line_thickness_mode = "ABSOLUTE"
    r.line_thickness = 1.0
    vl = sc.view_layers[0]
    vl.use_freestyle = True
    fs = vl.freestyle_settings
    ls = fs.linesets[0] if fs.linesets else fs.linesets.new("ink")
    ls.select_by_visibility = True
    ls.select_silhouette = ls.select_border = ls.select_crease = True
    ls.select_external_contour = True
    sty = ls.linestyle
    sty.color = (0.012, 0.01, 0.012)
    sty.thickness = 6.0
    sty.thickness_position = "CENTER"
    sty.caps = "ROUND"
    if not any(m.type == "NOISE" for m in sty.thickness_modifiers):
        nm = sty.thickness_modifiers.new("hand", "NOISE")
        nm.amplitude = 1.6; nm.period = 160; nm.seed = 3
    return sc


def render_boil(tag="v1", seeds=(11, 23)):
    """Extra ink passes with the brush noise reseeded: swapped on twos they make the line boil,
    the hand-drawn shimmer of animation inked frame by frame. The fills never change."""
    sc = bpy.data.scenes[SCENE]
    sty = sc.view_layers[0].freestyle_settings.linesets[0].linestyle
    noise = next(m for m in sty.thickness_modifiers if m.type == "NOISE")
    keep = noise.seed
    hold = bpy.data.materials.get("pk_hold")
    swaps = []
    for ob in sc.objects:
        if ob.type == "MESH":
            for slot in ob.material_slots:
                swaps.append(slot); slot.link = "OBJECT"; slot.material = hold
    sc.render.use_freestyle = True
    out = []
    for i, s in enumerate(seeds):
        noise.seed = s
        sc.render.filepath = f"{OUT}title-ink-{tag}-boil{i + 1}.png"
        bpy.ops.render.render(write_still=True, scene=sc.name)
        out.append(sc.render.filepath)
    noise.seed = keep
    for slot in swaps:
        slot.material = None; slot.link = "DATA"
    return out


def render_title(tag="v1"):
    sc = bpy.data.scenes[SCENE]
    # pass 1: the fills, no ink
    sc.render.use_freestyle = False
    sc.render.filepath = f"{OUT}title-fill-{tag}.png"
    bpy.ops.render.render(write_still=True, scene=sc.name)
    # pass 2: the ink alone (every surface held out, Freestyle draws over the empty film)
    sc.render.use_freestyle = True
    hold = bpy.data.materials.get("pk_hold") or bpy.data.materials.new("pk_hold")
    hold.use_nodes = True
    hn = hold.node_tree.nodes; hn.clear()
    ho = hn.new("ShaderNodeOutputMaterial"); hh = hn.new("ShaderNodeHoldout")
    hold.node_tree.links.new(hh.outputs[0], ho.inputs[0])
    swaps = []
    for ob in sc.objects:
        if ob.type == "MESH":
            for slot in ob.material_slots:
                swaps.append((slot, slot.material)); slot.link = "OBJECT"; slot.material = hold
    sc.render.filepath = f"{OUT}title-ink-{tag}.png"
    bpy.ops.render.render(write_still=True, scene=sc.name)
    for slot, m in swaps:
        slot.material = None; slot.link = "DATA"
    return [f"{OUT}title-fill-{tag}.png", f"{OUT}title-ink-{tag}.png"]
