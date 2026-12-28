"""Arte 3D do Andrômeda Gamer, modelada por código no Blender (Cycles). Gera as imagens de gamer/public/.
Uso: pip install bpy pillow && python gamer/arte/cena.py SAIDA [pilotos|hangar|controle|teste] [filtro]"""
import bpy, math, sys, os
from mathutils import Vector

SAIDA = sys.argv[1]; O_QUE = sys.argv[2] if len(sys.argv) > 2 else 'teste'; FILTRO = sys.argv[3] if len(sys.argv) > 3 else ''
AZUL, ROXO, VERMELHO = (0.0, .30, 1.0), (.26, .0, 1.0), (1.0, .0, .03)
# Oito pilotos: nome, cor do casco, cor do detalhe, cor da luz, forma do visor, peça de cima
PILOTOS = [
    ('nova',    (.80, .84, .95), (.01, .02, .06), (.0, .42, 1.),  'largo',  'antenas'),
    ('quasar',  (.075, .012, .26), (.30, .02, .85), (.62, .12, 1.), 'vê',    'crista'),
    ('titan',   (.46, .13, .01), (.03, .025, .02), (1., .42, .02), 'fenda',  'placas'),
    ('vega',    (.72, .03, .25), (.92, .86, .95), (1., .16, .55),  'largo',  'orelhas'),
    ('orion',   (.01, .035, .20), (.02, .32, .92), (.0, .85, 1.),   'mono',   'antenas'),
    ('cometa',  (.50, .008, .015), (.85, .85, .9), (1., .06, .06), 'vê',     'barbatana'),
    ('pulsar',  (.012, .19, .10), (.02, .03, .03), (.12, 1., .32), 'duplo',  'placas'),
    ('eclipse', (.012, .012, .018), (.50, .33, .10), (1., .74, .28), 'fenda', 'chifres'),
]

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

# ---- capacete: a superfície é uma função (ângulo, altura) → ponto. Casco, visor e frisos usam a mesma função, então encaixam.
def raio(t, z):
    """t = 0 na frente (−Y). z de −1 (queixo) a 1 (topo)."""
    f = math.cos(t); lado = abs(math.sin(t)); topo = max(0., 1 - max(0., z) ** 2.5) ** .5; r = .98 * topo
    if z < 0: r *= 1 - .27 * (-z) ** 1.6 * (1 - .45 * max(0, f) ** 2)       # afina para o pescoço, menos no queixo
    x = r * math.sin(t) * (.90 - .03 * lado); y = -r * f * (1.10 if f > 0 else 1.06)
    if f > .55 and z < -.12: y -= .17 * ((f - .55) / .45) ** 1.3 * min(1, (-z - .12) / .4)  # queixo projetado
    return Vector((x, y, z * 1.02))
def ponto(t, z, fora=0.):
    e = .004; p = raio(t, z); n = (raio(t + e, z) - raio(t - e, z)).cross(raio(t, min(.995, z + e)) - raio(t, z - e))
    return p + (n.normalized() * fora if n.length > 1e-9 else Vector((0, 0, fora)))
def faixa(nome, contorno, m, pai, fora=.02, grosso=.05, nu=72, nv=18, chanfro=.012):
    """Placa curva sobre o capacete. contorno(u 0..1) → (t, z baixo, z alto)."""
    vs, fs = [], []
    for i in range(nu + 1):
        t, a, b = contorno(i / nu)
        for j in range(nv + 1): vs.append(ponto(t, a + (b - a) * j / nv, fora))
    for i in range(nu):
        for j in range(nv): k = i * (nv + 1) + j; fs.append((k, k + nv + 1, k + nv + 2, k + 1))
    o = malha(nome, vs, fs, m, pai=pai); s = o.modifiers.new('g', 'SOLIDIFY'); s.thickness = grosso; s.offset = -1
    b = o.modifiers.new('b', 'BEVEL'); b.width = chanfro; b.segments = 3; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(40); return o
def tubo(nome, pts, r, m, pai, ciclo=False):
    d = bpy.data.curves.new(nome, 'CURVE'); d.dimensions = '3D'; d.bevel_depth = r; d.bevel_resolution = 4; sp = d.splines.new('POLY'); sp.points.add(len(pts) - 1); sp.use_cyclic_u = ciclo
    for q, p in zip(sp.points, pts): q.co = (*p, 1)
    o = bpy.data.objects.new(nome, d); bpy.context.collection.objects.link(o); d.materials.append(m); o.parent = pai; return o

def visor(forma):
    """Meia largura do visor e as bordas (baixo, alto) em função de s = −1..1."""
    if forma == 'largo': return 1.22, lambda s: (-.20 - .10 * (1 - s * s) + .12 * abs(s) ** 3, .40 - .10 * abs(s) ** 2.5)
    if forma == 'vê':    return 1.28, lambda s: (-.30 + .36 * abs(s) ** 1.1, .20 + .24 * abs(s) ** 1.2 - .10 * abs(s) ** 6)
    if forma == 'fenda': return 1.18, lambda s: (.02 + .05 * abs(s), .235 + .05 * abs(s))
    if forma == 'mono':  return 1.05, lambda s: (-.16 + .10 * s * s, .36 - .06 * s * s)
    return 1.15, lambda s: (-.02 - .16 * min(1, abs(s) * 2.2) * (1 - abs(s) ** 4), .32 - .04 * abs(s))  # duplo

def capacete(i):
    nome, casco, det, luz, forma, topo = PILOTOS[i]
    pai = bpy.data.objects.new('capacete', None); bpy.context.collection.objects.link(pai)
    M = mat('casco', casco, .35, .30, 1.); D = mat('det', det, .55, .34, .5); E = mat('escuro', (.012, .014, .022), .4, .5); L = mat('luz', luz, luz=2.6); A = mat('aco', (.55, .58, .66), 1., .25)
    V = mat('visor', tuple(c * .05 + .004 for c in luz), .75, .07, 1.)
    # casco
    vs, fs, nt, nz = [], [], 128, 64
    for a in range(nt):
        for b in range(nz + 1): z = -.80 + 1.798 * (b / nz) ** .8; vs.append(ponto(2 * math.pi * a / nt, min(.9985, z)))
    for a in range(nt):
        for b in range(nz): p, q = a * (nz + 1) + b, ((a + 1) % nt) * (nz + 1) + b; fs.append((p, q, q + 1, p + 1))
    fs.append(tuple(a * (nz + 1) + nz for a in range(nt))); malha('casco', vs, fs, M, pai=pai)
    # visor, moldura escura e friso de luz
    w, bordas = visor(forma)
    def cont(folga, extra=0.):
        def f(u): s = 2 * u - 1; a, b = bordas(s); return s * (w + extra), a - folga, b + folga
        return f
    faixa('moldura', cont(.075, .10), E, pai, .030, .06); faixa('visor', cont(0), V, pai, .062, .05, chanfro=.02)
    N = 80; alto = [ponto((2 * k / N - 1) * (w + .035), bordas(2 * k / N - 1)[1] + .034, .040) for k in range(N + 1)]; baixo = [ponto((2 * k / N - 1) * (w + .035), bordas(2 * k / N - 1)[0] - .034, .040) for k in range(N + 1)]
    tubo('friso', (alto + baixo[::-1]) if forma in ('fenda', 'duplo') else baixo, .0135, L, pai, ciclo=forma in ('fenda', 'duplo'))
    if forma == 'mono':   # olho único
        c = ponto(0, .10, .07); rot = (math.pi / 2, 0, 0); cil(c, .17, .06, E, rot, pai=pai, chanfro=.012); toro(c + Vector((0, -.03, 0)), .125, .018, L, rot, pai=pai); cil(c + Vector((0, -.03, 0)), .055, .03, L, rot, pai=pai)
    if forma == 'largo':  # olhos de luz atrás do visor
        def olho(s, dentro, fora): return lambda u: (s * .43 + (u - .5) * .36, .10 - .085 * max(0, 1 - (2 * u - 1) ** 4) ** .5 + dentro * s * (u - .5), .10 + .085 * max(0, 1 - (2 * u - 1) ** 4) ** .5 + fora * s * (u - .5))
        for s in (-1, 1): faixa('olho', olho(s, .0, .10 if nome == 'nova' else -.06), L, pai, .068, .01, 32, 4, .002)
    if forma == 'vê':
        for s in (-1, 1): faixa('olho', lambda u, s=s: (s * (.20 + .46 * u), .015 + .17 * u, .055 + .20 * u + .05 * math.sin(math.pi * u)), L, pai, .068, .01, 20, 3, .003) if s > 0 else faixa('olho', lambda u: (-(.66 - .46 * u), .185 - .17 * u, .255 - .20 * u + .05 * math.sin(math.pi * u)), L, pai, .068, .01, 20, 3, .003)
    if forma == 'fenda': faixa('olho', lambda u: ((u - .5) * 1.5, .115, .165), L, pai, .068, .01, 48, 3, .003)
    if forma == 'duplo':
        for s in (-1, 1):
            c = ponto(s * .44, .12, .055); n = (ponto(s * .44, .12, .2) - c).normalized(); r = n.to_track_quat('Z', 'Y').to_euler(); cil(c, .19, .07, E, r, pai=pai, chanfro=.012); toro(c + n * .035, .145, .017, L, r, pai=pai); cil(c + n * .03, .10, .03, V, r, pai=pai)
    # queixeira com respiros
    faixa('queixo', lambda u: ((2 * u - 1) * .62, -.735, -.47 - .05 * abs(2 * u - 1) + .02), D, pai, .035, .06, 48, 10)
    for k in range(-2, 3): faixa('respiro', lambda u, k=k: (k * .15 + (u - .5) * .075, -.665 + .012 * abs(k), -.545 - .012 * abs(k)), E if k else L, pai, .046, .02, 6, 6, .006)
    # faixa central, linhas de painel e placas do lado
    faixa('faixa', lambda u: ((u - .5) * .30, .52, .93), D, pai, .014, .03, 14, 24, .008)
    for s in (-1, 1):
        faixa('lateral', lambda u, s=s: (s * 1.52 + (u - .5) * .62, -.62 + .12 * abs(u - .5), -.30), D, pai, .022, .04, 24, 10)
        tubo('risco', [ponto(s * (.42 + .9 * k / 30), .66 - .10 * k / 30, .006) for k in range(31)], .008, E, pai)
        tubo('risco', [ponto(s * (1.75 + .9 * k / 30), .30 - .2 * k / 30, .006) for k in range(31)], .008, E, pai)
        # fone: o que diz "gamer"
        rot = (0, s * math.pi / 2, 0); x = s * .90
        cil((x, .03, .02), .345, .16, E, rot, v=64, pai=pai, chanfro=.03); cil((x + s * .085, .03, .02), .285, .10, M, rot, v=64, pai=pai, chanfro=.025); toro((x + s * .125, .03, .02), .215, .017, L, rot, pai=pai); cil((x + s * .13, .03, .02), .165, .05, D, rot, v=6, pai=pai, chanfro=.012); cil((x + s * .16, .03, .02), .06, .03, A, rot, pai=pai, chanfro=.006)
    # haste do microfone
    base = Vector((-1.02, -.02, -.20)); tubo('haste', [base + Vector((.0 + .30 * k ** 2, -.98 * k, -.42 * k ** .8)) for k in [j / 24 for j in range(25)]], .022, A, pai); fim = base + Vector((.30, -.98, -.42)); cil(fim, .055, .17, E, (0, math.pi / 2, .35), pai=pai, chanfro=.02); toro(fim, .056, .009, L, (0, math.pi / 2, .35), pai=pai)
    # peça de cima
    if topo == 'antenas':
        for s in (-1, 1): cil((s * .93, .16, .52), .040, .62, E, (-.20, s * .10, 0), r2=.018, pai=pai, chanfro=.006); cil((s * .962, .225, .845), .028, .09, L, (-.20, s * .10, 0), pai=pai, chanfro=.01)
    if topo in ('crista', 'barbatana'):
        alto = .34 if topo == 'crista' else .24; vs, fs, n = [], [], 40
        for k in range(n + 1):
            a = -.55 + 2.35 * k / n if topo == 'crista' else -.15 + 1.75 * k / n; b = Vector((0, math.sin(a) * 1.02, math.cos(a) * 1.0)); h = alto * math.sin(math.pi * min(1, (k / n) ** .75)) * (1 + .35 * k / n); e = .055 * (1 - .4 * k / n)
            for sx, hh in ((-e, 0), (-e * .35, h), (e * .35, h), (e, 0)): vs.append((sx, *(b * (.97 + hh))[1:]))
        for k in range(n):
            for j in range(3): p = k * 4 + j; fs.append((p, p + 1, p + 5, p + 4))
        malha('crista', vs, fs, D if topo == 'crista' else M, pai=pai, chanfro=.01)
        if topo == 'crista': tubo('friso2', [Vector(vs[k * 4 + 1]).lerp(Vector(vs[k * 4 + 2]), .5) * 1.004 for k in range(2, n - 1)], .016, L, pai)
        else:
            for s in (-1, 1): faixa('asa', lambda u, s=s: (s * 2.2 + (u - .5) * .5, .25, .62), D, pai, .03, .05, 20, 12)
    if topo == 'placas':
        for s in (-1, 1): faixa('placa', lambda u, s=s: (s * (.95 + .95 * u) if s > 0 else -(1.90 - .95 * u), .46, .80), D, pai, .055, .08, 30, 14, .02)
        cubo((0, .10, 1.06), (.34, .62, .12), D, pai=pai, chanfro=.035); cubo((0, -.17, 1.075), (.20, .10, .07), L, pai=pai, chanfro=.015)
    if topo == 'orelhas':
        for s in (-1, 1):
            for esc, m, dy in ((1., M, 0), (.62, L, -.075)):
                q = Vector((s * .52, -.02 + dy, .74)); vs = [q + Vector(v) * esc for v in ((-.27, -.09, 0), (.27, -.09, -.02), (.22, .16, 0), (-.22, .16, 0), (s * .20, .06, .58))]; malha('orelha', vs, [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (3, 2, 1, 0)], m, pai=pai, chanfro=.035 if esc == 1 else .008)
    if topo == 'chifres':
        for s in (-1, 1):
            vs, fs, n, g = [], [], 28, 14
            for k in range(n + 1):
                a = k / n; c = Vector((s * (.66 + .52 * math.sin(a * 1.7)), -.12 - .30 * a * a, .62 + .78 * a ** 1.3)); r = .15 * (1 - a) ** .8 + .004
                for j in range(g): b = 2 * math.pi * j / g; vs.append(c + Vector((math.cos(b) * r * .9, math.sin(b) * r, -s * math.cos(b) * r * .35)))
            for k in range(n):
                for j in range(g): p, q = k * g + j, k * g + (j + 1) % g; fs.append((p, q, q + g, p + g))
            malha('chifre', vs, fs, D, pai=pai); toro((s * .69, -.12, .67), .135, .02, L, (0, s * .5, 0), pai=pai)
    # gola
    cil((0, .03, -.86), .80, .16, E, v=64, pai=pai, chanfro=.03); toro((0, .03, -.90), .79, .022, L, pai=pai)
    return pai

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
        for i, p in enumerate(PILOTOS):
            if FILTRO and str(i) not in FILTRO.split(','): continue
            limpa(); o = capacete(i); luzes(p[3]); camera((0, -7.2, .55), (0, 0, .16), 86)
            if O_QUE == 'teste': o.rotation_euler.z = math.radians(-24); grava('t%d' % i, 360, 360, 24)
            else:
                for k, g in enumerate(GIROS): o.rotation_euler = (math.radians(0), 0, math.radians(g)); grava('p%d-%d' % (i, k), 560, 560, 72)
    if O_QUE == 'base':
        limpa(); base(); luzes((.2, .5, 1.)); camera((0, -7.2, .55), (0, 0, .16), 43); s = bpy.context.scene
        # o aro passa atrás e na frente do piloto: duas imagens, cortadas pelo plano do piloto
        c = bpy.context.scene.camera.data; f = FILTRO == 'teste'; grava('base', 1120 // (2 if f else 1), 1120 // (2 if f else 1), 24 if f else 128)
        for o in list(bpy.data.objects):
            if o.type == 'MESH' and not (o.parent and o.parent.name == 'aro'): o.is_holdout = True
        c.clip_end = 7.2; grava('aro', 1120 // (2 if f else 1), 1120 // (2 if f else 1), 24 if f else 128)
    if O_QUE == 'hangar': limpa(); hangar(); f = FILTRO == 'teste'; grava('hangar', 960 if f else 1920, 540 if f else 1080, 24 if f else 160)
    if O_QUE == 'controle': limpa(); controle(); luzes((.3, .5, 1.)); camera((0, -8.2, .5), (0, 0, -.22), 58); f = FILTRO == 'teste'; grava('controle', 480 if f else 900, 400 if f else 750, 24 if f else 128)
