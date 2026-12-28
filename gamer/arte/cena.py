"""Arte 3D do Andrômeda Gamer, modelada por código no Blender (Cycles). Gera as imagens de gamer/public/. Os pilotos ficam em elenco.py e a escultura em escultura.py.
Uso: pip install bpy pillow scikit-image && python gamer/arte/cena.py SAIDA [pilotos|hangar|controle|teste] [filtro]"""
import bpy, math, sys, os
from mathutils import Vector

SAIDA = sys.argv[1]; O_QUE = sys.argv[2] if len(sys.argv) > 2 else 'teste'; FILTRO = sys.argv[3] if len(sys.argv) > 3 else ''
AZUL, ROXO, VERMELHO = (0.0, .30, 1.0), (.26, .0, 1.0), (1.0, .0, .03)

def limpa():
    bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene
    s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.use_denoising = True; s.cycles.max_bounces = 6; s.cycles.caustics_reflective = s.cycles.caustics_refractive = False
    s.render.film_transparent = True; s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'; s.view_settings.view_transform = 'AgX'
    try: s.view_settings.look = 'AgX - Medium High Contrast'
    except TypeError: pass
    w = bpy.data.worlds.new('m'); s.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.02, .03, .09, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .6
    return s

def mat(nome, cor, metal=0., rugoso=.35, verniz=0., luz=0.):
    m = bpy.data.materials.new(nome); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*cor, 1); b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rugoso; b.inputs['Coat Weight'].default_value = verniz; b.inputs['Coat Roughness'].default_value = .06
    if luz: b.inputs['Emission Color'].default_value = (*cor, 1); b.inputs['Emission Strength'].default_value = luz
    return m

def acaba(o, m, pai=None, chanfro=0., sub=0, liso=True):
    o.data.materials.clear(); o.data.materials.append(m)
    if chanfro: b = o.modifiers.new('b', 'BEVEL'); b.width = chanfro; b.segments = 3; b.limit_method = 'ANGLE'
    if sub: x = o.modifiers.new('s', 'SUBSURF'); x.levels = x.render_levels = sub
    if liso:
        for p in o.data.polygons: p.use_smooth = True
        if chanfro: n = o.modifiers.new('n', 'WEIGHTED_NORMAL'); n.keep_sharp = True
    if pai: o.parent = pai
    return o

def malha(nome, vs, fs, m, **k):
    d = bpy.data.meshes.new(nome); d.from_pydata(vs, [], fs); d.update(); o = bpy.data.objects.new(nome, d); bpy.context.collection.objects.link(o); return acaba(o, m, **k)
def cubo(loc, esc, m, rot=(0, 0, 0), **k):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot); o = bpy.context.object; o.scale = esc; bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); return acaba(o, m, **k)
def cil(loc, r, h, m, rot=(0, 0, 0), v=48, r2=None, **k):
    bpy.ops.mesh.primitive_cone_add(vertices=v, radius1=r, radius2=r if r2 is None else r2, depth=h, location=loc, rotation=rot); return acaba(bpy.context.object, m, **k)
def toro(loc, R, r, m, rot=(0, 0, 0), v=96, **k):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=v, minor_segments=16, location=loc, rotation=rot); return acaba(bpy.context.object, m, **k)
def area(loc, alvo, tam, cor, forca):
    d = bpy.data.lights.new('l', 'AREA'); d.size = tam; d.color = cor; d.energy = forca; o = bpy.data.objects.new('l', d); bpy.context.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector(alvo) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return o
def camera(loc, alvo, lente=70):
    d = bpy.data.cameras.new('c'); d.lens = lente; o = bpy.data.objects.new('c', d); bpy.context.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector(alvo) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); bpy.context.scene.camera = o; return o

def luzes(luz):
    area((-3.2, -4.2, 3.6), (0, 0, 0), 3.2, (.86, .92, 1.), 420); area((3.8, -1.2, 1.2), (0, 0, 0), 1.4, tuple(.25 + .75 * c for c in luz), 330); area((-3.4, 2.6, 1.8), (0, 0, .2), 1.6, AZUL, 620); area((3.0, 3.0, 2.6), (0, 0, .2), 1.6, ROXO, 800); area((0, -3.4, -2.4), (0, 0, -.2), 2., (.3, .4, 1.), 60)

def grava(nome, w, h, amostras):
    s = bpy.context.scene; s.render.resolution_x, s.render.resolution_y = w, h; s.render.resolution_percentage = 100; s.cycles.samples = amostras; s.render.filepath = os.path.join(SAIDA, nome + '.png'); bpy.ops.render.render(write_still=True)

def base():
    """Pedestal e o anel inclinado da marca. Mesma câmera dos pilotos com metade da lente: na página, a base mede o dobro do piloto."""
    E = mat('e', (.014, .017, .035), .6, .32, .6); P = mat('p', (.03, .04, .11), .7, .28, .6); A = mat('az', AZUL, luz=3.2); R = mat('ro', ROXO, luz=3.); G = mat('g', (.8, .85, 1.), .2, .3, .5)
    cil((0, .03, -1.20), 1.18, .16, E, v=8, chanfro=.03); toro((0, .03, -1.115), 1.02, .022, A); cil((0, .03, -1.38), 1.55, .20, P, v=8, r2=1.38, chanfro=.03); cil((0, .03, -1.55), 1.72, .12, E, v=8, chanfro=.03); toro((0, .03, -1.485), 1.60, .014, R, v=8)
    for k in range(8):
        a = math.pi / 4 * k; cubo((math.sin(a) * 1.41, .03 - math.cos(a) * 1.41, -1.38), (.46, .035, .05), A if k % 2 == 0 else R, (0, 0, a), chanfro=.012)
    pai = bpy.data.objects.new('aro', None); bpy.context.collection.objects.link(pai); pai.rotation_euler = (math.radians(9), math.radians(-17), 0); pai.location = (0, 0, -.05)
    toro((0, 0, 0), 2.35, .045, P, v=192, pai=pai); toro((0, 0, 0), 2.44, .016, A, v=192, pai=pai); toro((0, 0, 0), 2.26, .012, R, v=192, pai=pai)
    for a, r in ((.62, .15), (3.5, .10)):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=r, location=(math.sin(a) * 2.35, -math.cos(a) * 2.35, 0)); acaba(bpy.context.object, G, pai=pai)
    return pai

def hangar():
    s = bpy.context.scene; s.render.film_transparent = False; B = s.world.node_tree.nodes['Background']; B.inputs[0].default_value = (.004, .006, .022, 1); B.inputs[1].default_value = 1.
    E = mat('e', (.016, .020, .045), .55, .38); P = mat('p', (.022, .030, .085), .6, .30); C = mat('chao', (.010, .013, .032), .75, .16, .6); A = mat('az', AZUL, luz=5.); R = mat('ro', ROXO, luz=4.5)
    cubo((0, 14, -2.1), (13, 44, .2), C)
    for k in range(15): cubo((0, -4 + 2.6 * k, -1.995), (9.2, .03, .012), P)
    for sx in (-1, 1):
        cubo((sx * 3.15, 14, -1.985), (.05, 44, .02), A if sx < 0 else R)
        for k in range(8):
            y = 1.2 + 4.2 * k; m = A if (k + (sx > 0)) % 2 == 0 else R
            cubo((sx * 5.4, y, -.9), (.9, .7, 2.3), E, chanfro=.08); cubo((sx * 5.05, y, 1.9), (.7, .6, 4.2), P, (0, -sx * .30, 0), chanfro=.08); cubo((sx * 2.5, y, 4.15), (5.0, .55, .5), E, (0, sx * .10, 0), chanfro=.08)
            cubo((sx * 4.93, y - .32, -.7), (.05, .05, 1.5), m); cubo((sx * 4.62, y - .32, 1.9), (.05, .05, 3.2), m, (0, -sx * .30, 0)); cubo((sx * 1.9, y - .30, 3.86), (2.2, .05, .05), m, (0, sx * .10, 0))
            cubo((sx * 6.2, y + 2.1, .4), (.3, 3.4, 4.8), P, chanfro=.05)
            for j in range(3): cubo((sx * 5.95, y + 2.1, -.9 + j * 1.0), (.12, 2.5, .62), E, chanfro=.04)
            if k % 2 == 0: cubo((sx * 5.0, y + 1.9, -1.55), (.85, .85, .85), E, (0, 0, .2 * sx), chanfro=.06); cubo((sx * 4.60, y + 1.75, -1.55), (.03, .5, .05), m, (0, 0, .2 * sx))
    # lá fora: o planeta e o anel
    t = mat('planeta', (.05, .12, .60), 0, .7); n = t.node_tree; b = n.nodes['Principled BSDF']; w = n.nodes.new('ShaderNodeTexNoise'); w.inputs['Scale'].default_value = 2.2; w.inputs['Detail'].default_value = 9; w.inputs['Distortion'].default_value = 1.4; m = n.nodes.new('ShaderNodeMapping'); m.inputs['Scale'].default_value = (.35, .35, 2.4); g = n.nodes.new('ShaderNodeTexCoord'); r = n.nodes.new('ShaderNodeValToRGB')
    r.color_ramp.elements[0].position = .32; r.color_ramp.elements[0].color = (.012, .03, .30, 1); r.color_ramp.elements[1].position = .70; r.color_ramp.elements[1].color = (.55, .16, 1., 1); x = r.color_ramp.elements.new(.52); x.color = (.02, .32, .95, 1)
    n.links.new(g.outputs['Object'], m.inputs[0]); n.links.new(m.outputs[0], w.inputs[0]); n.links.new(w.outputs[0], r.inputs[0]); n.links.new(r.outputs[0], b.inputs['Base Color'])
    bpy.ops.mesh.primitive_uv_sphere_add(segments=128, ring_count=64, radius=9, location=(3, 78, 6.5)); acaba(bpy.context.object, t); toro((3, 78, 6.5), 15.5, .28, mat('aro', AZUL, luz=2.2), (math.radians(14), math.radians(-18), 0), v=256); toro((3, 78, 6.5), 17.2, .10, mat('aro2', ROXO, luz=2.2), (math.radians(14), math.radians(-18), 0), v=256)
    d = bpy.data.lights.new('sol', 'SUN'); d.energy = 3.2; d.angle = .02; o = bpy.data.objects.new('sol', d); bpy.context.collection.objects.link(o); o.rotation_euler = (math.radians(62), 0, math.radians(-48))
    import random; random.seed(7); G = mat('estrela', (.8, .88, 1.), luz=5.)
    vs, fs = [], []
    for k in range(420):
        c = Vector((random.uniform(-70, 70), 130, random.uniform(-10, 55))); q = random.choice((.05, .07, .07, .13)); i = len(vs); vs += [c + Vector(v) * q for v in ((-1, 0, 0), (0, 0, -1), (1, 0, 0), (0, 0, 1))]; fs.append((i, i + 1, i + 2, i + 3))
    malha('estrelas', vs, fs, G, liso=False); area((0, 2, 3.6), (0, 6, -2), 4, (.4, .55, 1.), 90)
    camera((-.6, -6.2, .35), (.4, 10, .9), 27)

def controle():
    pai = bpy.data.objects.new('controle', None); bpy.context.collection.objects.link(pai); M = mat('m', (.030, .040, .13), .30, .32, 1.); E = mat('e', (.012, .014, .024), .3, .5); A = mat('az', AZUL, luz=3.); R = mat('ro', ROXO, luz=3.); V = mat('ve', (1., .02, .06), luz=2.2); G = mat('g', (.75, .8, .95), .2, .35, .6)
    ps = [cubo((0, 0, 0), (2.7, 1.30, .50), M, chanfro=.2)]
    for s in (-1, 1):
        for k in range(9): a = k / 8; bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=20, radius=.62 - .20 * a, location=(s * (1.22 + .36 * a ** 1.3), .12 - 1.12 * a, -.04 - .16 * a)); ps.append(acaba(bpy.context.object, M)); ps[-1].scale = (1, 1, .72)
    c = bpy.context; bpy.ops.object.select_all(action='DESELECT')
    for o in ps: o.select_set(True)
    c.view_layer.objects.active = ps[0]; bpy.ops.object.convert(target='MESH'); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); bpy.ops.object.join(); corpo = c.object
    r = corpo.modifiers.new('r', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = .035; r.use_smooth_shade = True; q = corpo.modifiers.new('q', 'SMOOTH'); q.factor = .5; q.iterations = 26; corpo.parent = pai
    z = .235
    for s, y in ((-.62, -.42), (.62, -.42)): cil((s, y, z), .33, .10, E, chanfro=.03, pai=pai); toro((s, y, z + .05), .30, .018, A if s < 0 else R, pai=pai); cil((s, y, z + .12), .13, .20, E, pai=pai); cil((s, y, z + .24), .235, .09, E, chanfro=.035, pai=pai); toro((s, y, z + .285), .17, .014, G, pai=pai)
    for t in ((.52, .17), (.17, .52)): cubo((-1.22, .20, z + .17), (*t, .16), G, chanfro=.035, pai=pai)
    for a, m in ((0, V), (1, A), (2, R), (3, G)): cil((1.22 + .25 * math.cos(a * math.pi / 2), .20 + .25 * math.sin(a * math.pi / 2), z + .17), .112, .16, m, chanfro=.03, pai=pai)
    cubo((0, .26, z + .035), (.92, .46, .07), E, chanfro=.06, pai=pai); toro((0, .26, z + .075), .15, .020, A, pai=pai).scale = (1.35, .62, 1); cil((0, .26, z + .075), .055, .02, G, pai=pai)
    for s in (-1, 1): cubo((s * .34, -.10, z + .03), (.17, .07, .07), G, chanfro=.03, pai=pai); cubo((s * 1.12, .66, .02), (.80, .22, .26), E, (0, 0, -s * .10), chanfro=.08, pai=pai)
    pai.rotation_euler = (math.radians(52), math.radians(-14), math.radians(-16)); return pai

GIROS = [-40, -30, -20, -10, 0, 10, 20, 30, 40]
if __name__ == '__main__':
    os.makedirs(SAIDA, exist_ok=True)
    if O_QUE in ('teste', 'pilotos'):
        import elenco, escultura
        for i, luz in enumerate(elenco.LUZ):
            if FILTRO and str(i) not in FILTRO.split(','): continue
            if O_QUE == 'pilotos': escultura.VOX = .010
            limpa(); cabeca, corpo = elenco.monta(i); luzes(luz); camera((0, -7.2, .55), (0, 0, .16), 86)
            def vira(g): cabeca.rotation_euler.z = math.radians(g); corpo.rotation_euler.z = math.radians(g * .5)  # o corpo acompanha a cabeça pela metade
            if O_QUE == 'teste': vira(-22); grava('t%d' % i, 480, 480, 20)
            else:
                for k, g in enumerate(GIROS): vira(g); grava('p%d-%d' % (i, k), 560, 560, 72)
    if O_QUE == 'base':
        limpa(); base(); luzes((.2, .5, 1.)); camera((0, -7.2, .55), (0, 0, .16), 43); s = bpy.context.scene
        # o aro passa atrás e na frente do piloto: duas imagens, cortadas pelo plano do piloto
        c = bpy.context.scene.camera.data; f = FILTRO == 'teste'; grava('base', 1120 // (2 if f else 1), 1120 // (2 if f else 1), 24 if f else 128)
        for o in list(bpy.data.objects):
            if o.type == 'MESH' and not (o.parent and o.parent.name == 'aro'): o.is_holdout = True
        c.clip_end = 7.2; grava('aro', 1120 // (2 if f else 1), 1120 // (2 if f else 1), 24 if f else 128)
    if O_QUE == 'hangar': limpa(); hangar(); f = FILTRO == 'teste'; grava('hangar', 960 if f else 1920, 540 if f else 1080, 24 if f else 160)
    if O_QUE == 'controle': limpa(); controle(); luzes((.3, .5, 1.)); camera((0, -8.2, .5), (0, 0, -.22), 58); f = FILTRO == 'teste'; grava('controle', 480 if f else 900, 400 if f else 750, 24 if f else 128)
