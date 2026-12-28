"""Escultura por código: cada peça é um volume (função de distância) que vira malha densa no Blender. Volumes se fundem e se cortam sem
emenda, o que dá rosto, capuz e armadura; mechas, chifres e cabos são varreduras ao longo de uma curva."""
import bpy, math
import numpy as np
from mathutils import Vector
from skimage.measure import marching_cubes

VOX = .016  # tamanho do voxel; as imagens finais usam .010

# ---- volumes: recebem x, y, z (matrizes) e devolvem a distância. Frente = −y, cima = +z. Quase tudo é simétrico: use |x|.
def el(p, c, r):
    a = [(q - k) / s for q, k, s in zip(p, c, r)]; k0 = np.sqrt(a[0] ** 2 + a[1] ** 2 + a[2] ** 2) + 1e-6; b = np.sqrt(sum((q / s) ** 2 for q, s in zip(a, r))) + 1e-6
    return k0 * (k0 - 1) / b
def caps(p, a, b, ra, rb=None):
    rb = ra if rb is None else rb; a, b = np.array(a, 'f4'), np.array(b, 'f4'); d = b - a; q = [p[i] - a[i] for i in range(3)]; h = np.clip(sum(q[i] * d[i] for i in range(3)) / float(d @ d), 0, 1)
    return np.sqrt(sum((q[i] - d[i] * h) ** 2 for i in range(3))) - (ra + (rb - ra) * h)
def giro(p, c, rx=0, ry=0, rz=0):
    """Coordenadas locais de uma peça girada (graus) com centro em c."""
    x, y, z = (p[i] - c[i] for i in range(3))
    a = math.radians(-rz); x, y = x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a)
    a = math.radians(-ry); x, z = x * math.cos(a) + z * math.sin(a), -x * math.sin(a) + z * math.cos(a)
    a = math.radians(-rx); y, z = y * math.cos(a) - z * math.sin(a), y * math.sin(a) + z * math.cos(a)
    return x, y, z
def cx(p, m, r=.02):
    q = [np.abs(p[i]) - m[i] + r for i in range(3)]; return np.sqrt(sum(np.maximum(k, 0) ** 2 for k in q)) + np.minimum(np.maximum(np.maximum(q[0], q[1]), q[2]), 0) - r
def cil(p, r, h, eixo=1, b=.015):
    o = [i for i in range(3) if i != eixo]; a = np.sqrt(p[o[0]] ** 2 + p[o[1]] ** 2) - r + b; c = np.abs(p[eixo]) - h + b
    return np.minimum(np.maximum(a, c), 0) + np.sqrt(np.maximum(a, 0) ** 2 + np.maximum(c, 0) ** 2) - b
def toro(p, R, r, eixo=1):
    o = [i for i in range(3) if i != eixo]; return np.sqrt((np.sqrt(p[o[0]] ** 2 + p[o[1]] ** 2) - R) ** 2 + p[eixo] ** 2) - r
def une(k, *ds):
    a = ds[0]
    for b in ds[1:]:
        if k <= 0: a = np.minimum(a, b); continue
        h = np.maximum(k - np.abs(a - b), 0) / k; a = np.minimum(a, b) - h * h * k * .25
    return a
def corta(k, a, *bs):
    """Mantém a dentro de cada b."""
    return -une(k, -a, *[-b for b in bs])
def tira(k, a, *bs): return -une(k, -a, *bs)
def casca(d, fora, grosso): return np.abs(d - fora) - grosso / 2
def poli(u, v, pts):
    """Distância a um polígono desenhado de frente (x, z) ou de lado (y, z)."""
    n = len(pts); d = np.full(np.broadcast(u, v).shape, 1e9, 'f4'); s = np.ones_like(d)
    for i in range(n):
        ax, ay = pts[i]; bx, by = pts[i - 1]; ex, ey = bx - ax, by - ay; wx, wy = u - ax, v - ay; h = np.clip((wx * ex + wy * ey) / (ex * ex + ey * ey + 1e-9), 0, 1)
        d = np.minimum(d, (wx - ex * h) ** 2 + (wy - ey * h) ** 2); a, b, c = v >= ay, v < by, ex * wy > ey * wx; s = np.where((a & b & c) | (~a & ~b & ~c), -s, s)
    return s * np.sqrt(d)
def sulco(d, g, larg=.008, fundo=.016): return np.maximum(d, np.minimum(larg - np.abs(g), d + fundo))  # linha de painel onde g = 0

def esculpe(nome, f, caixa, m, pai=None, vox=None, simetrico=True):
    """caixa = (x máx, y mín, y máx, z mín, z máx). Só metade é calculada quando a peça é simétrica."""
    v = vox or VOX; X, y0, y1, z0, z1 = caixa; ys, zs = np.arange(y0, y1 + v, v, 'f4'), np.arange(z0, z1 + v, v, 'f4'); n = int(X / v) + 2
    xs = np.arange(0, n, dtype='f4') * v if simetrico else np.arange(-n + 1, n, dtype='f4') * v
    d = np.broadcast_to(f(np.meshgrid(xs, ys, zs, indexing='ij', sparse=True)), (len(xs), len(ys), len(zs))).astype('f4')
    if simetrico: d = np.concatenate([d[:0:-1], d]); 
    d = np.pad(d, 1, constant_values=1.); vs, fs, _, _ = marching_cubes(d, 0., spacing=(v, v, v)); vs += np.array([-(n - 1) * v - v, y0 - v, z0 - v])
    me = bpy.data.meshes.new(nome); me.vertices.add(len(vs)); me.vertices.foreach_set('co', vs.astype('f4').ravel()); me.loops.add(len(fs) * 3); me.loops.foreach_set('vertex_index', fs[:, ::-1].astype('i4').ravel())
    me.polygons.add(len(fs)); me.polygons.foreach_set('loop_start', np.arange(0, len(fs) * 3, 3, 'i4')); me.update(calc_edges=True); me.polygons.foreach_set('use_smooth', np.ones(len(fs), bool)); me.validate(); me.materials.append(m)
    o = bpy.data.objects.new(nome, me); bpy.context.collection.objects.link(o); o.parent = pai; return o

def curva(pts, n):
    """Catmull-Rom por pontos com qualquer número de componentes."""
    P = np.array(pts, float); P = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]]); r = []
    for k in range(n + 1):
        t = k / n * (len(P) - 3); i = min(int(t), len(P) - 4); t -= i; a, b, c, d = P[i:i + 4]; r.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return np.array(r)
def varre(nome, pts, raio, m, pai=None, chato=1., centro=None, n=28, g=14, quina=1.):
    """Varredura. raio(a 0..1); chato = espessura/largura; centro = ponto de onde a face larga olha para fora (cabelo). quina < 1 deixa a seção mais losango."""
    c = curva(pts, n); vs, fs = [], []; ant = None
    for k in range(n + 1):
        t = c[min(n, k + 1)] - c[max(0, k - 1)]; t /= np.linalg.norm(t) + 1e-9
        if centro is not None: u = c[k] - np.array(centro)
        else: u = ant if ant is not None else (np.array([0, 0, 1.]) if abs(t[2]) < .8 else np.array([0, -1., 0]))
        u = u - t * (u @ t); u /= np.linalg.norm(u) + 1e-9; ant = u; w = np.cross(t, u); r = raio(k / n)
        for j in range(g): b = 2 * math.pi * j / g; cb, sb = math.cos(b), math.sin(b); vs.append(c[k] + w * r * np.sign(cb) * abs(cb) ** quina + u * r * chato * np.sign(sb) * abs(sb) ** quina)
    for k in range(n):
        for j in range(g): p, q = k * g + j, k * g + (j + 1) % g; fs.append((p, q, q + g, p + g))
    fs += [tuple(range(g))[::-1], tuple(range(n * g, n * g + g))]
    me = bpy.data.meshes.new(nome); me.from_pydata([tuple(v) for v in vs], [], fs); me.update(); me.polygons.foreach_set('use_smooth', np.ones(len(fs), bool)); me.materials.append(m)
    o = bpy.data.objects.new(nome, me); bpy.context.collection.objects.link(o); o.parent = pai; return o

# ---- materiais com vida: borda gasta, sujeira nos vãos, variação de brilho e tramas
def tinta(nome, cor, metal=0., rug=.35, verniz=0., gasto=None, sujo=.6, trama=None, escala=60., relevo=.15, luz=0., pele=0., cor2=None):
    m = bpy.data.materials.new(nome); m.use_nodes = True; t = m.node_tree; N, L = t.nodes, t.links; b = N['Principled BSDF']; b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rug; b.inputs['Coat Weight'].default_value = verniz; b.inputs['Coat Roughness'].default_value = .05
    def no(tipo, **k):
        x = N.new(tipo)
        for a, v in k.items(): setattr(x, a, v)
        return x
    def mistura(fat, a, c):
        x = no('ShaderNodeMix', data_type='RGBA'); L.new(fat, x.inputs[0])
        for i, v in ((6, a), (7, c)): (L.new(v, x.inputs[i]) if hasattr(v, 'links') else setattr(x.inputs[i], 'default_value', (*v, 1)))
        return x.outputs[2]
    def faixa(ent, a, c): x = no('ShaderNodeMapRange'); L.new(ent, x.inputs[0]); x.inputs[1].default_value = a; x.inputs[2].default_value = c; return x.outputs[0]
    co = no('ShaderNodeTexCoord').outputs['Object']; geo = no('ShaderNodeNewGeometry'); ru = no('ShaderNodeTexNoise'); ru.inputs['Scale'].default_value = 5.; ru.inputs['Detail'].default_value = 6; L.new(co, ru.inputs['Vector']); cor_ = cor
    if cor2: sp = no('ShaderNodeSeparateXYZ'); L.new(co, sp.inputs[0]); cor_ = mistura(faixa(sp.outputs[2], cor2[1], cor2[2]), cor2[0], cor)
    if sujo: cor_ = mistura(faixa(geo.outputs['Pointiness'], .40, .50), tuple(c * (1 - sujo) for c in cor), cor_)
    if gasto:
        s = no('ShaderNodeMath', operation='MULTIPLY_ADD'); L.new(ru.outputs[0], s.inputs[0]); s.inputs[1].default_value = .16; L.new(geo.outputs['Pointiness'], s.inputs[2]); f = faixa(s.outputs[0], .635, .665); cor_ = mistura(f, cor_, gasto)
        x = no('ShaderNodeMapRange'); L.new(f, x.inputs[0]); x.inputs[3].default_value = metal; x.inputs[4].default_value = 1.; L.new(x.outputs[0], b.inputs['Metallic'])
    if hasattr(cor_, 'links'): L.new(cor_, b.inputs['Base Color'])
    else: b.inputs['Base Color'].default_value = (*cor, 1)
    x = no('ShaderNodeMapRange'); L.new(ru.outputs[0], x.inputs[0]); x.inputs[3].default_value = rug * .8; x.inputs[4].default_value = min(1, rug * 1.25); L.new(x.outputs[0], b.inputs['Roughness'])
    if trama:
        h = None
        if trama == 'tecido': a = [no('ShaderNodeTexWave', bands_direction=d) for d in ('X', 'Z')]; [setattr(q.inputs['Scale'], 'default_value', escala) or L.new(co, q.inputs['Vector']) for q in a]; s = no('ShaderNodeMath', operation='ADD'); L.new(a[0].outputs[1], s.inputs[0]); L.new(a[1].outputs[1], s.inputs[1]); h = s.outputs[0]
        if trama in ('escama', 'favo'): q = no('ShaderNodeTexVoronoi', feature='DISTANCE_TO_EDGE'); q.inputs['Scale'].default_value = escala; q.inputs['Randomness'].default_value = .75 if trama == 'escama' else .0; L.new(co, q.inputs['Vector']); h = faixa(q.outputs[0], .0, .22)
        if trama == 'grao': q = no('ShaderNodeTexNoise'); q.inputs['Scale'].default_value = escala; L.new(co, q.inputs['Vector']); h = q.outputs[0]
        if trama == 'fio': q = no('ShaderNodeTexNoise'); mp = no('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (1, 1, .06); L.new(co, mp.inputs[0]); L.new(mp.outputs[0], q.inputs['Vector']); q.inputs['Scale'].default_value = escala; h = q.outputs[0]
        bu = no('ShaderNodeBump'); bu.inputs['Strength'].default_value = relevo; bu.inputs['Distance'].default_value = .02; L.new(h, bu.inputs['Height']); L.new(bu.outputs[0], b.inputs['Normal'])
    if pele: b.inputs['Subsurface Weight'].default_value = pele; b.inputs['Subsurface Radius'].default_value = (.12, .04, .02); b.inputs['Subsurface Scale'].default_value = .35
    if luz: b.inputs['Emission Color'].default_value = (*cor, 1); b.inputs['Emission Strength'].default_value = luz
    return m
def vidro_olho(cor, claro, pupila='redonda', raio=.13):
    """Olho desenhado no material: pupila, íris com degradê, contorno e branco. O objeto é uma esfera com origem no centro do olho."""
    m = bpy.data.materials.new('olho'); m.use_nodes = True; t = m.node_tree; N, L = t.nodes, t.links; b = N['Principled BSDF']; b.inputs['Roughness'].default_value = .08; b.inputs['Coat Weight'].default_value = 1.; co = N.new('ShaderNodeTexCoord'); sp = N.new('ShaderNodeSeparateXYZ'); L.new(co.outputs['Object'], sp.inputs[0])
    def conta(op, a, c): x = N.new('ShaderNodeMath'); x.operation = op; [L.new(v, x.inputs[i]) if hasattr(v, 'links') else setattr(x.inputs[i], 'default_value', v) for i, v in enumerate((a, c))]; return x.outputs[0]
    def comp(kx, kz): return conta('SQRT', conta('ADD', conta('POWER', conta('MULTIPLY', sp.outputs[0], kx / raio), 2.), conta('POWER', conta('MULTIPLY', sp.outputs[2], kz / raio), 2.)), 0.)
    r = N.new('ShaderNodeValToRGB'); L.new(comp(1.12, 1.), r.inputs[0]); e = r.color_ramp.elements; e[0].position = 0.; e[0].color = (*claro, 1); e[1].position = 1.; e[1].color = (.86, .88, .93, 1)
    for p, c in ((.34, claro), (.52, cor), (.60, tuple(k * .12 for k in cor)), (.655, tuple(k * .10 for k in cor)), (.675, (.88, .90, .95))): q = e.new(p); q.color = (*c, 1)
    pu = comp(1.1, 1.) if pupila == 'redonda' else comp(3.6, .95); g = N.new('ShaderNodeMapRange'); L.new(pu, g.inputs[0]); g.inputs[1].default_value = .24 if pupila == 'redonda' else .52; g.inputs[2].default_value = .29 if pupila == 'redonda' else .58
    x = N.new('ShaderNodeMix'); x.data_type = 'RGBA'; L.new(g.outputs[0], x.inputs[0]); x.inputs[6].default_value = (.004, .004, .008, 1); L.new(r.outputs[0], x.inputs[7]); L.new(x.outputs[2], b.inputs['Base Color']); L.new(x.outputs[2], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = .28
    return m
