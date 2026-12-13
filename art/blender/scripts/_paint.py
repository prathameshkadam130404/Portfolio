"""Shared helpers for the Lit Spiral assets (run inside Blender 5.3 via exec()).

Every asset carries three baked maps in one atlas (docs/3D-JOURNEYS.md section 3.3):
  lit      painted albedo: dark base, AO mids, curvature edge highlights, square dry-brush dabs
  shadow   the same painting shifted cool and saturated, about 60-75% value (never grey, never black)
  control  R shade-threshold bias, G rim/kicker mask, B gloss proxy (from the lit value)
Light is NOT baked: the browser lights the asset from the spiral at run time.
"""
import bpy, math, os

TEX_DIR = r"D:\portfolio-v3\public\models\look"


def reset():
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.curves, bpy.data.actions):
        for b in list(coll):
            if b.users == 0:
                coll.remove(b)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'GPU'
    sc.cycles.samples = 48
    sc.view_settings.view_transform = 'Standard'
    sc.render.fps = 24


def activate(*objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def paint_vertex(o, color):
    a = o.data.color_attributes.get("base") or o.data.color_attributes.new("base", "FLOAT_COLOR", "POINT")
    for d in a.data:
        d.color = (*color, 1.0)


def prim(op, name, color, bevel=0.0, segs=2, **kw):
    op(**kw)
    o = bpy.context.active_object
    o.name = name
    activate(o)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel > 0:
        m = o.modifiers.new("bevel", "BEVEL")
        m.width = bevel
        m.segments = segs
        m.limit_method = 'ANGLE'
        bpy.ops.object.modifier_apply(modifier="bevel")
    paint_vertex(o, color)
    return o


def join(objs, name):
    activate(*objs)
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    o.data.name = name
    return o


def smooth(o, angle=40):
    activate(o)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))


def unwrap(objs, margin=0.015):
    activate(*objs)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(55), island_margin=margin)
    bpy.ops.object.mode_set(mode='OBJECT')


def paint_material(name, scale=1.0):
    """Cycles-bakeable painter. Returns (material, outs); bake() wires outs[lit|shadow|control]
    to the emission in turn."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    link = nt.links.new

    def node(t, x, y, **kw):
        n = nt.nodes.new(t)
        n.location = (x, y)
        for k, v in kw.items():
            setattr(n, k, v)
        return n

    def feed(sock, v):
        if isinstance(v, (int, float, tuple)):
            sock.default_value = v
        else:
            link(v, sock)

    def mad(a, mul, add, x, y, clamp=False):
        """a * mul + add"""
        n = node("ShaderNodeMath", x, y, operation='MULTIPLY_ADD', use_clamp=clamp)
        feed(n.inputs[0], a); feed(n.inputs[1], mul); feed(n.inputs[2], add)
        return n.outputs[0]

    def op(kind, a, b, x, y, clamp=False):
        n = node("ShaderNodeMath", x, y, operation=kind, use_clamp=clamp)
        feed(n.inputs[0], a); feed(n.inputs[1], b)
        return n.outputs[0]

    def mixc(blend, fac, a, b, x, y):
        n = node("ShaderNodeMix", x, y, data_type='RGBA', blend_type=blend)
        feed(n.inputs[0], fac); feed(n.inputs[6], a); feed(n.inputs[7], b)
        return n.outputs[2]

    out = node("ShaderNodeOutputMaterial", 1800, 0)
    emit = node("ShaderNodeEmission", 1600, 0)
    link(emit.outputs[0], out.inputs["Surface"])

    base = node("ShaderNodeAttribute", -900, 400, attribute_name="base")
    geo = node("ShaderNodeNewGeometry", -900, 100)
    tc = node("ShaderNodeTexCoord", -1300, -300)
    ao = node("ShaderNodeAmbientOcclusion", -900, -100)
    ao.inputs["Distance"].default_value = 0.35 * scale
    ao.samples = 16

    # painted bevels: where Cycles' Bevel normal turns away from the true normal, there is an edge
    bev = node("ShaderNodeBevel", -900, 250)
    bev.inputs["Radius"].default_value = 0.035 * scale
    bev.samples = 8
    bdot = node("ShaderNodeVectorMath", -700, 200, operation='DOT_PRODUCT')
    link(bev.outputs["Normal"], bdot.inputs[0]); link(geo.outputs["Normal"], bdot.inputs[1])
    edge = node("ShaderNodeMapRange", -500, 150)
    edge.inputs["From Min"].default_value = 0.985
    edge.inputs["From Max"].default_value = 0.80
    link(bdot.outputs["Value"], edge.inputs["Value"])

    # square dry-brush dabs: Chebychev Voronoi = a random value per square cell, stretched into strokes
    mp = node("ShaderNodeMapping", -1100, -300)
    mp.inputs["Scale"].default_value = (3.5 / scale, 3.5 / scale, 13 / scale)
    mp.inputs["Rotation"].default_value = (0.3, 0.5, 0.2)
    link(tc.outputs["Object"], mp.inputs["Vector"])
    vor = node("ShaderNodeTexVoronoi", -900, -350, distance='CHEBYCHEV')
    vor.inputs["Randomness"].default_value = 0.85
    link(mp.outputs[0], vor.inputs["Vector"])
    dab = node("ShaderNodeSeparateColor", -700, -350)
    link(vor.outputs["Color"], dab.inputs[0])
    # long streaks for the threshold warp
    mp2 = node("ShaderNodeMapping", -1100, -600)
    mp2.inputs["Scale"].default_value = (3 / scale, 3 / scale, 14 / scale)
    link(tc.outputs["Object"], mp2.inputs["Vector"])
    streak = node("ShaderNodeTexNoise", -900, -650)
    streak.inputs["Scale"].default_value = 2.5
    streak.inputs["Detail"].default_value = 2.0
    link(mp2.outputs[0], streak.inputs["Vector"])

    # LIT: base, AO mids (painted, never black), edge highlights, dab value and hue jitter
    lit = mixc('MULTIPLY', 1.0, base.outputs["Color"], mad(ao.outputs["AO"], 0.3, 0.7, -400, 300), -200, 400)
    lit = mixc('SCREEN', op('MULTIPLY', edge.outputs[0], 0.55, -400, 150), lit, (1.0, 0.82, 0.55, 1.0), 0, 400)
    jitter = node("ShaderNodeHueSaturation", 200, 400)
    link(lit, jitter.inputs["Color"])
    link(mad(dab.outputs[0], 0.05, 0.475, -400, -100), jitter.inputs["Hue"])
    link(mad(dab.outputs[1], 0.36, 0.84, -400, -200), jitter.inputs["Value"])
    lit_out = jitter.outputs[0]

    # SHADOW: cool, saturated, ~65% value; AO deepens it a little more
    sh = mixc('MULTIPLY', 1.0, lit_out, (0.52, 0.47, 0.86, 1.0), 400, 200)
    shs = node("ShaderNodeHueSaturation", 600, 200)
    shs.inputs["Saturation"].default_value = 1.25
    link(sh, shs.inputs["Color"])
    shadow_out = mixc('MULTIPLY', 1.0, shs.outputs[0], mad(ao.outputs["AO"], 0.35, 0.65, 400, 0), 800, 200)

    # CONTROL: R bias (crevices lean to shade, streaks break the terminator), G rim mask, B gloss
    r = op('ADD', mad(ao.outputs["AO"], 0.7, -0.2, 400, -300), mad(streak.outputs[0], 0.5, -0.25, 400, -500), 600, -300, clamp=True)
    g = mad(ao.outputs["AO"], 1.4, -0.4, 400, -700, clamp=True)
    bw = node("ShaderNodeRGBToBW", 400, -900)
    link(lit_out, bw.inputs[0])
    comb = node("ShaderNodeCombineColor", 900, -500)
    link(r, comb.inputs[0]); link(g, comb.inputs[1]); link(bw.outputs[0], comb.inputs[2])

    tex = node("ShaderNodeTexImage", 1600, 400)
    nt.nodes.active = tex
    return m, {"lit": lit_out, "shadow": shadow_out, "control": comb.outputs[0], "emit": emit, "tex": tex}


def bake(objs, mat, outs, stem, size=1024):
    """Bake lit, shadow and control maps for objs (sharing mat) to TEX_DIR/<stem>-<map>.webp."""
    os.makedirs(TEX_DIR, exist_ok=True)
    nt = mat.node_tree
    paths = {}
    for key in ("lit", "shadow", "control"):
        img = bpy.data.images.new(f"{stem}-{key}", size, size, alpha=False)
        img.colorspace_settings.name = 'Non-Color' if key == "control" else 'sRGB'
        outs["tex"].image = img
        nt.nodes.active = outs["tex"]
        for l in list(outs["emit"].inputs["Color"].links):
            nt.links.remove(l)
        nt.links.new(outs[key], outs["emit"].inputs["Color"])
        activate(*objs)
        bpy.ops.object.bake(type='EMIT', margin=8)
        if key == "control":
            img.scale(size // 2, size // 2)  # low-frequency data: half size is enough
        p = os.path.join(TEX_DIR, f"{stem}-{key}.webp")
        img.filepath_raw = p
        img.file_format = 'WEBP'
        img.save(quality=88)
        paths[key] = p
    return paths
