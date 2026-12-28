"""Os oito pilotos do Andrômeda Gamer. Cada um tem silhueta, rosto e materiais próprios; a ordem é a de public/pilotos.js."""
import bpy, math, random
import numpy as np
from mathutils import Vector
import escultura as E
from escultura import el, caps, giro, cx, cil, toro, une, corta, tira, casca, poli, sulco, esculpe, varre, tinta, vidro_olho

LUZ = [(.05, .45, 1.), (.50, .10, 1.), (1., .36, .03), (1., .12, .45), (.0, .75, 1.), (1., .07, .05), (.10, 1., .25), (1., .58, .16)]
def vazio(n): o = bpy.data.objects.new(n, None); bpy.context.collection.objects.link(o); return o
def esfera(c, r, m, pai, esc=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=r, location=c); o = bpy.context.object; o.scale = esc; o.data.materials.append(m); o.parent = pai
    for p in o.data.polygons: p.use_smooth = True
    return o
def par(f):
    for s in (-1, 1): f(s)

# ---- corpo comum: pescoço, trapézio, ombros e peito, cortado na base como uma estatueta
def tronco(p, larg=1., forte=1.):
    x, y, z = p; d = une(.20, caps(p, (0, .12, .0), (0, .17, -.75), .185 * forte, .24 * forte), el(p, (0, .12, -1.0), (.74 * larg, .42 * forte, .50)), caps(p, (0, .15, -.76), (.86 * larg, .15, -.90), .19 * forte, .25 * forte), caps(p, (.90 * larg, .15, -.90), (1.02 * larg, .12, -1.4), .24 * forte, .20 * forte))
    return corta(.03, d, -(z + 1.20))
CORPO = (1.42, -.75, .85, -1.24, .12)

# ---- rosto humano estilizado: olhos grandes e pouco saltados, traços pequenos, queixo fino
OLHO = (.195, -.372, .300); RO = .178; FUNDO = .62   # o globo é achatado na profundidade
AMENDOA = [(.070, .268), (.092, .322), (.145, .366), (.215, .376), (.282, .352), (.322, .306), (.300, .250), (.235, .214), (.150, .216), (.095, .238)]
CIMA = [(.062, .258), (.084, .324), (.140, .373), (.216, .386), (.290, .364), (.362, .362), (.338, .308), (.322, .306), (.282, .345), (.215, .368), (.146, .357), (.096, .315)]
def globo(p, fora=0.): q = giro(p, OLHO, 0, 0, 13); return el(q, (0, 0, 0), (RO + fora, RO * FUNDO + fora, RO + fora))
def rosto_d(p, menino=0.):
    x, y, z = p; j = .035 * menino
    d = une(.24, el(p, (0, .06, .50), (.47, .515, .48)), el(p, (0, -.115, .15), (.250 + 1.3 * j, .345, .30 + j)))
    d = une(.11, d, el(p, (0, -.365, -.060 - j), (.085 + 1.6 * j, .085, .070)), el(p, (.195, -.300, .165), (.13, .125, .11)))
    d = une(.07, d, el(p, (.17, -.425, .455), (.17, .06, .04)))
    d = une(.035, d, globo(p, .010))
    d = une(.050, d, caps(p, (0, -.455, .33), (0, -.532, .165), .008, .020), el(p, (.020, -.508, .152), (.020, .026, .015)))
    d = une(.05, d, el(p, (0, -.440, .045), (.075, .040, .050)))
    d = une(.03, d, el(p, (.485, .06, .27), (.035, .075, .105)))                        # orelha
    return tira(.010, d, np.maximum(poli(x, z, AMENDOA), y + .25))
def rosto(pai, pele, labio, iris, claro, cilio, menino=0., sobr=0., sobra=1.):
    f = lambda p: rosto_d(p, menino); vb = min(E.VOX, .010)
    boca = lambda p: corta(.004, caps(p, (0, -.50, .026), (.092, -.44, .058), .0065, .003), p[1] + .2)
    esculpe('rosto', lambda p: une(.05, tira(.010, f(p), boca(p)), caps(p, (0, .10, .0), (0, .15, -.6), .150 + .045 * menino, .175 + .055 * menino)), (.62, -.66, .70, -.60, 1.04), pele, pai, vox=vb)
    if not menino: esculpe('labios', lambda p: corta(.008, casca(f(p), .003, .014), une(0, poli(p[0], p[2], [(0, .060), (.020, .070), (.088, .060), (.045, .039), (0, .033)]), poli(p[0], p[2], [(0, .021), (.045, .029), (.080, .050), (.045, .004), (0, -.008)])), p[1] + .2), (.12, -.60, -.30, -.03, .10), labio, pai, vox=.004)
    o = vidro_olho(iris, claro, raio=RO); br = tinta('brilho', (1, 1, 1), luz=3.)
    def olho(s):
        e = esfera((s * OLHO[0], OLHO[1], OLHO[2]), RO, o, pai, (1, FUNDO, 1)); e.rotation_euler.z = s * math.radians(13)
        for dx, dz, r in ((-.040, .044, .021), (.040, -.044, .010)): x = s * OLHO[0] + dx; esfera((x, OLHO[1] - RO * FUNDO - .001 + abs(s * dx) * .25 * (1 if s * dx > 0 else -1) + .006, OLHO[2] + dz), r, br, pai, (1, .35, 1))
    par(olho)
    esculpe('cilio', lambda p: corta(.004, casca(f(p), .008, .034), poli(p[0], p[2], CIMA) - .003, p[1] + .2, p[0] - (.335 if menino else .345)), (.42, -.62, -.12, .22, .43), cilio, pai, vox=.0045)
    s0 = [(.085, .470 - sobr), (.17, .505), (.26, .505), (.345, .462 + sobr)]
    esculpe('sobrancelha', lambda p: corta(.006, casca(f(p), .004, .026), np.minimum.reduce([caps((p[0], 0 * p[1], p[2]), (a[0], 0, a[1]), (b[0], 0, b[1]), (.012 - .002 * k) * sobra, (.010 - .002 * k) * sobra) for k, (a, b) in enumerate(zip(s0, s0[1:]))]), p[1] + .1), (.42, -.62, -.12, .40, .56), cilio, pai, vox=.005)

def mecha(pts, larg, cab, pai, chato=.38, n=26, ponta=.0, centro=(0, .06, .45)):
    varre('mecha', pts, lambda a: larg * (min(1, .42 + 2.6 * a) * (1 - max(0, (a - .35) / .65) ** 1.7) + ponta) + .003, cab, pai, chato=chato, centro=centro, n=n, g=12, quina=.82)
def no_cranio(az, el_, fora=.0):
    """Ponto sobre o crânio: azimute em graus (0 = frente, + = direita dele/x) e elevação."""
    a, e = math.radians(az), math.radians(el_); return np.array([math.sin(a) * math.cos(e) * (.49 + fora), .06 - math.cos(a) * math.cos(e) * (.55 + fora), .52 + math.sin(e) * (.50 + fora)])

def fone(pai, casco, escuro, luz, metal, z=.33, x=.50):
    """Headset: concha, almofada, anel de luz, arco e haste do microfone."""
    c = (x + .06, .06, z)
    esculpe('almofada', lambda p: une(.02, cil([p[0] - x - .005, p[1] - .06, p[2] - z], .185, .055, 0, .045)), (.75, -.25, .4, z - .3, z + .3), escuro, pai, vox=.010)
    esculpe('concha', lambda p: sulco(tira(.01, une(.02, cil([p[0] - x - .085, p[1] - .06, p[2] - z], .172, .060, 0, .035), cil([p[0] - x - .15, p[1] - .06, p[2] - z], .105, .03, 0, .015)), toro([p[0] - x - .150, p[1] - .06, p[2] - z], .135, .014, 0)), p[2] - z + .02, .005), (.80, -.25, .4, z - .3, z + .3), casco, pai, vox=.008)
    esculpe('anel', lambda p: toro([p[0] - x - .146, p[1] - .06, p[2] - z], .135, .011, 0), (.80, -.25, .4, z - .3, z + .3), luz, pai, vox=.006)
    def arco(p):
        q = np.sqrt((p[0] / (x + .07)) ** 2 + ((p[2] - z) / .80) ** 2); return corta(.02, (np.abs(q - 1) * .60 - .030), np.abs(p[1] - .06) - .075, -(p[2] - z - .10))
    esculpe('arco', lambda p: sulco(arco(p), np.abs(p[1] - .06) - .045, .005, .012), (.75, -.12, .25, z, z + .92), casco, pai, vox=.010)
    pts = [(-x - .10, -.06, z - .10), (-x - .06, -.30, z - .26), (-.35, -.50, .0), (-.21, -.565, -.02)]
    varre('haste', pts, lambda a: .014, metal, pai); varre('mic', [(-.235, -.560, -.022), (-.19, -.572, -.02), (-.13, -.578, -.016)], lambda a: .036 * (1 - (2 * a - 1) ** 6) ** .5 + .002, escuro, pai)

def ombreira(pai, m, friso, x=1.0, z=-.80, r=(.40, .42, .34), camadas=3, abre=0.):
    for k in range(camadas):
        def f(p, k=k):
            q = giro(p, (x + .02 * k, .13, z - .035 * k), 0, 24 + 13 * k + abre, 0); d = casca(el(q, (0, 0, 0), tuple(c * (1 - .035 * k) for c in r)), 0, .040); corte = une(0, -(q[2] - (.10 - .15 * k) + .10 * q[1] ** 2 * 6)) if k == 0 else np.maximum(q[2] - (.13 - .15 * (k - 1)), -(q[2] + .04 + .13 * (k - 1)))
            return corta(.015, d, corte, -(p[0] - .38))
        esculpe('ombreira%d' % k, f, (1.62, -.45, .75, -1.35, -.25), m, pai)
    if friso: esculpe('friso_ombro', lambda p: (lambda q: corta(.004, casca(el(q, (0, 0, 0), r), .024, .020), np.abs(q[2] - .155 + .6 * q[1] ** 2) - .014, -(p[0] - .42)))(giro(p, (x, .13, z), 0, 24 + abre, 0)), (1.62, -.45, .75, -1.1, -.25), friso, pai, vox=.009)

def _materiais(): return dict(escuro=tinta('escuro', (.014, .015, .022), .2, .5), metal=tinta('metal', (.55, .58, .64), 1., .28), malha=tinta('malha', (.020, .021, .030), 0, .72, trama='favo', escala=26, relevo=.5))

# ============ 1 · QUASAR: mago do vazio
def quasar(cab, cor, L):
    pano = tinta('manto', (.060, .012, .19), 0, .62, trama='tecido', escala=48, relevo=.12, sujo=.75, cor2=((.018, .006, .06), -1.2, .2)); forro = tinta('forro', (.012, .006, .03), 0, .9); ouro = tinta('prata', (.52, .42, .80), 1., .24, gasto=(.9, .85, 1.)); arm = tinta('arm', (.035, .018, .085), .75, .32, .4, gasto=(.55, .45, .85)); lu = tinta('lu', L, luz=6.)
    def fora(p):
        x, y, z = p; bico = caps(p, (0, -.30, 1.00), (0, -.56, .86), .20, .05); d = une(.20, el(p, (0, .10, .44), (.62, .66, .66)), el(p, (0, .28, .72), (.40, .50, .48)), el(p, (0, .05, -.15), (.56, .52, .42))); d = une(.22, d, bico)
        return d + .012 * np.sin(9 * z + 5 * y + 3 * x) * np.clip(-z + .5, 0, 1)
    def boca(p): x, y, z = p; return np.maximum(poli(x, z, [(0, .97), (.16, .88), (.33, .62), (.385, .32), (.33, .0), (.19, -.26), (0, -.36)]) + .02 + .10 * np.clip(y + .5, 0, 1), y - .30)
    esculpe('capuz', lambda p: tira(.05, tira(.03, fora(p), fora(p) + .055 + 9 * np.clip(p[1] - .15, 0, 1)), boca(p)), (.75, -.80, .90, -.60, 1.25), pano, cab)
    esculpe('debrum', lambda p: corta(.012, casca(fora(p), .004, .050), np.abs(boca(p) - .034) - .022, p[1] - .1), (.62, -.85, .2, -.5, 1.15), ouro, cab, vox=.010)
    esculpe('sombra', lambda p: el(p, (0, .06, .32), (.47, .42, .66)), (.55, -.45, .55, -.45, 1.05), tinta('vazio', (.0015, .001, .004), 0, 1., sujo=0), cab)
    # máscara quebrada que flutua na sombra + olhos
    mask = lambda p: une(.10, el(p, (0, -.10, .36), (.33, .34, .42)), el(p, (0, -.36, .02), (.10, .09, .13)), caps(p, (0, -.44, .42), (0, -.50, .16), .02, .035))
    olh = [(.055, .335), (.13, .372), (.285, .470), (.245, .355), (.14, .305)]
    esculpe('mascara', lambda p: sulco(tira(.012, corta(.012, casca(mask(p), 0, .04), poli(p[0], p[2], [(0, .60), (.10, .70), (.20, .60), (.31, .62), (.30, .25), (.16, .02), (.07, -.13), (0, -.10)]), p[1] + .05), np.maximum(poli(p[0], p[2], olh) - .012, p[1])), p[0] - .5 * (p[2] - .02), .006, .03), (.40, -.62, .0, -.22, .80), arm, cab, vox=.008)
    esculpe('olhos', lambda p: corta(.004, casca(mask(p), -.022, .02), poli(p[0], p[2], olh) - .010, p[1]), (.36, -.55, .0, .25, .52), lu, cab, vox=.006)
    esculpe('runa', lambda p: corta(.003, casca(mask(p), .024, .012), une(0, np.abs(poli(p[0], p[2], [(0, .66), (.045, .58), (0, .50)])) - .007, np.maximum(np.abs(p[0]) - .006, np.abs(p[2] - .30) - .12)), p[1]), (.12, -.62, .0, .1, .75), lu, cab, vox=.005)
    # manto, gola alta de placas e joia
    def manto(p): x, y, z = p; d = une(.18, tronco(p, 1.05, 1.25), el(p, (0, .08, -.80), (.92, .60, .42))); a = np.arctan2(x, -y); return corta(.03, d + .020 * np.sin(17 * a) * np.clip(-z - .55, 0, .5) * 2, -(z + 1.2))
    esculpe('manto', manto, CORPO, pano, cor)
    for k, (h, l) in enumerate(((.30, .42), (.18, .56))):
        esculpe('gola%d' % k, lambda p: corta(.012, casca(el(p, (0, .16, -.62), (.56 + .10 * k, .56 + .05 * k, .52)), .03 * k, .035), poli(p[0], p[2], [(.16 + .10 * k, -.98), (.30 + .1 * k, -.62), (.50 + .1 * k, -.10 - .14 * k), (.80, -.30 - .1 * k), (.84, -1.0)]), -(p[1] + .56)), (.95, -.62, .8, -1.15, .1), arm, cor)
    ombreira(cor, arm, lu, x=.98, z=-.86, r=(.42, .46, .36), camadas=3)
    jo = lambda p, e: (np.abs(p[0]) * 1.5 + np.abs(p[2] + .92) + np.abs(p[1] + .53) * 1.2 - .15 * e) * .55
    esculpe('joia', lambda p: jo(p, 1), (.2, -.75, -.3, -1.1, -.7), lu, cor, vox=.006); esculpe('engaste', lambda p: corta(.01, tira(.01, cx([p[0], p[1] + .46, p[2] + .92], (.19, .06, .21), .05), np.abs(p[0]) * 1.5 + np.abs(p[2] + .92) - .165), np.abs(p[0]) * 1.35 + np.abs(p[2] + .92) - .25), (.3, -.6, -.3, -1.2, -.6), ouro, cor, vox=.008)
    # cristais em órbita
    cr = tinta('cristal', (.30, .06, .95), 0, .06, 1., luz=1.6, sujo=0)
    for a, h, e in ((-62, .92, 1.), (58, 1.02, .75), (102, .40, .62), (-104, .30, .8)):
        c = np.array([math.sin(math.radians(a)) * .98, -.05 - math.cos(math.radians(a)) * .40, h]); varre('cristal', [c + np.array([0, 0, -.17 * e]), c, c + np.array([.02, 0, .24 * e])], lambda t, e=e: .066 * e * (t == .5) + .001, cr, cab, n=2, g=5).data.polygons.foreach_set('use_smooth', [False] * 12)

# ============ 3 · VEGA: streamer
def vega(cab, cor, L):
    M = _materiais(); pele = tinta('pele', (.93, .47, .32), 0, .45, sujo=0, pele=.35, trama='grao', escala=180, relevo=.02); labio = tinta('labio', (.62, .10, .15), 0, .25, .5, sujo=0); cab_ = tinta('cabelo', (.78, .030, .21), 0, .32, .2, trama='fio', escala=48, relevo=.16, sujo=.5, cor2=((.30, .02, .36), -.9, .25)); cil_ = tinta('cilio', (.045, .008, .025), 0, .5, sujo=0)
    casco = tinta('casco', (.86, .82, .90), .1, .28, 1., gasto=None, sujo=.25); rosa = tinta('rosa', (.85, .09, .34), .1, .3, 1.); lu = tinta('lu', L, luz=5.); pano = tinta('jaqueta', (.055, .035, .10), .1, .42, .3, trama='tecido', escala=55, relevo=.08)
    rosto(cab, pele, labio, (.22, .01, .42), (1., .10, .50), cil_)
    # cabelo: base, franja, laterais e volume de trás
    esculpe('couro', lambda p: corta(.03, el(p, (0, .09, .55), (.535, .565, .545)), -une(.05, np.maximum(poli(p[0], p[2], [(0, .80), (.22, .74), (.40, .52), (.44, .1), (.4, -.3), (0, -.3)]), p[1] - .02))), (.6, -.6, .75, -.1, 1.15), cab_, cab)
    esculpe('nuca', lambda p: une(.12, el(p, (0, .30, .25), (.50, .38, .62)), el(p, (0, .34, -.25), (.42, .26, .45))) + .014 * np.sin(26 * p[0]), (.6, -.1, .8, -.75, .95), cab_, cab)
    fr = [(-62, 20, -30, .115), (-50, 27, -26, .12), (-36, 33, -10, .13), (-22, 30, -18, .13), (-9, 36, -4, .12), (5, 24, -14, .13), (17, 38, 10, .11), (30, 30, 14, .13), (44, 26, 12, .12), (58, 16, 6, .115)]
    for a1, e1, de, l in fr: mecha([no_cranio(18 + a1 * .15, 80, .05), no_cranio(18 + (a1 - 18) * .62, 64, .10), no_cranio(a1 - 4, e1 + 10, .115), no_cranio(a1 + de * .35, e1 - 20, .085)], l, cab_, cab)
    def lado(s):
        for k, (y, x, zf, l) in enumerate(((-.26, .50, -.62, .10), (-.12, .57, -.78, .12), (.10, .60, -.88, .13), (-.33, .43, -.18, .07))): mecha([no_cranio(s * (50 + 14 * k), 55, .06), (s * (x + .02), y, .42), (s * (x + .03), y - .05, .0), (s * (x - .05), y - .10 - .04 * k, (zf - .1) * .6), (s * (x + .05 - .05 * k), y - .16, zf)], l, cab_, cab, n=36)
    par(lado)
    for a in (-24, 10, 34): mecha([no_cranio(a, 74, .07), no_cranio(a * 2.4, 88, .13), no_cranio(180 - a, 62, .10), no_cranio(180 - a, 20, .06)], .14, cab_, cab)
    mecha([no_cranio(8, 80, .05), no_cranio(-20, 88, .22), (-.16, -.08, 1.24)], .035, cab_, cab, chato=.7)
    fone(cab, casco, M['escuro'], lu, M['metal'], z=.30, x=.545)
    # orelhas de gato no arco
    def orelha(p, e): q = giro(p, (.375, .05, 1.09), 0, 24, 0); return poli(q[0], q[2], [(-.17 * e, -.10 * e), (-.02, .27 * e), (.17 * e, -.10 * e)]) - .012, q[1]
    esculpe('orelha', lambda p: (lambda a: tira(.01, corta(.03, a[0], np.abs(a[1]) - .055), np.maximum(orelha(p, .66)[0], a[1] + .02)))(orelha(p, 1.)), (.75, -.1, .2, .9, 1.5), casco, cab, vox=.008); esculpe('orelha_luz', lambda p: (lambda a: corta(.01, a[0], np.abs(a[1] + .012) - .012))(orelha(p, .64)), (.75, -.1, .2, .9, 1.5), lu, cab, vox=.008)
    # jaqueta com gola alta aberta, zíper e listras de luz
    esculpe('blusa', lambda p: tronco(p, .86, .92), CORPO, M['malha'], cor)
    jaq = lambda p: tronco(p, .90, 1.02) - .035
    esculpe('jaqueta', lambda p: sulco(tira(.02, corta(.02, casca(jaq(p), 0, .05), p[2] + .34), np.maximum(poli(p[0], p[2], [(0, -.1), (.26, -.3), (.20, -.75), (.06, -1.25), (0, -1.25)]), p[1])), p[0] - .60 + .25 * p[2], .006), CORPO, pano, cor)
    gola = lambda p: el(p, (0, .13, -.50), (.44, .44, .40))
    esculpe('gola', lambda p: corta(.02, casca(gola(p), 0, .055), -(p[2] + .66), p[2] + .27 - .12 * np.clip(p[1], -1, 1), -(poli(p[0], p[2], [(0, .2), (.30, .0), (.12, -.9), (0, -.9)]) if True else 0) if False else -np.where(p[1] < 0, poli(p[0], p[2], [(0, .2), (.30, .0), (.12, -.9), (0, -.9)]), 9)), (.6, -.5, .7, -.75, .0), pano, cor)
    esculpe('gola_luz', lambda p: corta(.004, casca(gola(p), .03, .016), np.abs(p[2] + .315 - .12 * np.clip(p[1], -1, 1)) - .011, -np.where(p[1] < 0, poli(p[0], p[2], [(0, .2), (.33, .0), (.14, -.9), (0, -.9)]), 9)), (.6, -.55, .7, -.6, .0), lu, cor, vox=.007)
    esculpe('faixa', lambda p: corta(.008, casca(jaq(p), .030, .026), une(0, np.abs(p[0] - .88 - .18 * p[2]) - .045), -(p[2] + 1.19)), CORPO, rosa, cor); esculpe('faixa_luz', lambda p: corta(.004, casca(jaq(p), .034, .022), np.abs(p[0] - .80 - .18 * p[2]) - .010, -(p[2] + 1.19)), CORPO, lu, cor, vox=.009)

# ============ 0 · NOVA: exploradora
def nova(cab, cor, L):
    M = _materiais(); pele = tinta('pele', (.30, .105, .050), 0, .42, sujo=0, pele=.25, trama='grao', escala=180, relevo=.02); labio = tinta('labio', (.36, .055, .06), 0, .28, .5, sujo=0); pr = tinta('cabelo', (.03, .26, .85), .0, .32, .3, trama='fio', escala=48, relevo=.16, sujo=.6, cor2=((.012, .03, .28), .1, .8)); cil_ = tinta('cilio', (.010, .008, .012), 0, .5, sujo=0)
    casco = tinta('casco', (.72, .76, .84), .05, .32, .8, gasto=(.35, .38, .45), sujo=.5); azul = tinta('azul', (.012, .085, .52), .1, .32, 1., gasto=(.5, .6, .8)); lu = tinta('lu', L, luz=6.); ouro = tinta('ouro', (.85, .48, .14), 1., .22)
    rosto(cab, pele, labio, (.0, .12, .55), (.10, .80, 1.), cil_)
    esculpe('risca', lambda p: corta(.003, casca(rosto_d(p), .004, .012), une(0, np.maximum(np.abs(p[2] - .175) - .007, np.abs(p[0] - .25) - .055), np.maximum(np.abs(p[2] - .140) - .007, np.abs(p[0] - .245) - .035)), p[1] + .1), (.36, -.6, -.1, .1, .22), lu, cab, vox=.005)
    esculpe('couro', lambda p: corta(.03, el(p, (0, .09, .55), (.525, .555, .535)), -une(.05, np.maximum(poli(p[0], p[2], [(0, .84), (.22, .78), (.40, .56), (.44, .1), (.4, -.3), (0, -.3)]), p[1] - .02)), -(p[2] - .02)), (.6, -.6, .75, -.1, 1.15), pr, cab)
    # cabelo curto jogado para um lado
    for k, (a0, a1, e1, l) in enumerate(((-30, 8, 34, .12), (-34, 26, 30, .13), (-38, 44, 22, .13), (-44, 60, 8, .13), (-50, 74, -4, .12), (-36, -14, 44, .10), (-48, -42, 36, .10), (-62, -62, 18, .11))): mecha([no_cranio(a0, 66 + k, .05), no_cranio((a0 + a1) / 2, 72, .15), no_cranio(a1, e1 + 18, .15), no_cranio(a1 + 6, e1 - 12, .07)], l, pr, cab)
    for a in range(80, 290, 22): mecha([no_cranio(a, 70, .07), no_cranio(a, 38, .11), no_cranio(a, 4, .08), no_cranio(a + 5, -28, .0)], .13, pr, cab)
    # visor aberto sobre a testa e comunicador
    vis = lambda p: el(p, (0, .06, .58), (.60, .68, .56))
    esculpe('oculos', lambda p: corta(.02, casca(vis(p), .05, .055), poli(p[0], p[2], [(0, .72), (.16, .70), (.40, .67), (.64, .58), (.64, .70), (.40, .83), (0, .87)]), p[1] - .05), (.75, -.85, .15, .55, 1.1), casco, cab, vox=.009)
    esculpe('lente', lambda p: corta(.012, casca(vis(p), .078, .03), poli(p[0], p[2], [(0, .75), (.16, .73), (.38, .705), (.53, .66), (.50, .73), (.36, .805), (0, .838)]), p[1]), (.75, -.88, .1, .6, 1.1), tinta('lente', (.01, .16, .75), .85, .08, 1., luz=.25, sujo=0), cab, vox=.008)
    fone(cab, casco, M['escuro'], lu, M['metal'], z=.30, x=.515)
    # traje: anel do capacete, peitoral, mangueiras
    esculpe('traje', lambda p: (lambda d: d + .010 * np.sin(38 * p[2]) * np.clip(p[0] - .62, 0, .2) * 5)(tronco(p, .92, 1.08)), CORPO, tinta('traje', (.62, .66, .74), 0, .62, trama='tecido', escala=50, relevo=.12), cor)
    esculpe('gola', lambda p: caps(p, (0, .115, -.12), (0, .15, -.60), .215, .285) + .010 * np.sin(70 * p[2]), (.4, -.3, .55, -.62, .12), M['escuro'], cor)
    for z, R, g, m in ((-.50, .47, .060, casco), (-.41, .455, .022, ouro), (-.585, .52, .035, azul)): esculpe('anel', lambda p: toro(giro(p, (0, .10, z), 8), R, g, 2), (.65, -.55, .75, z - .2, z + .2), m, cor, vox=.010)
    pe = lambda p: tronco(p, .92, 1.10)
    esculpe('peitoral', lambda p: sulco(sulco(corta(.03, casca(pe(p), .035, .07), poli(p[0], p[2], [(0, -.72), (.34, -.70), (.62, -.80), (.60, -1.22), (0, -1.24)]), p[1]), p[0] - .30 + .4 * (p[2] + .95), .007, .02), p[2] + 1.10, .006, .02), CORPO, casco, cor)
    esculpe('painel', lambda p: corta(.012, casca(pe(p), .075, .05), poli(p[0], p[2], [(0, -.80), (.17, -.80), (.21, -.88), (.17, -1.03), (0, -1.03)]), p[1]), (.3, -.7, .0, -1.15, -.7), azul, cor, vox=.008)
    esculpe('painel_luz', lambda p: corta(.004, casca(pe(p), .10, .03), une(0, np.sqrt(p[0] ** 2 + (p[2] + .915) ** 2) - .050, np.maximum(np.abs(p[0] - .125) - .018, np.abs(p[2] + .915) - .05)), p[1]), (.3, -.75, .0, -1.15, -.7), lu, cor, vox=.006)
    ombreira(cor, casco, lu, x=.98, z=-.86, r=(.36, .38, .32), camadas=2)
    esculpe('remendo', lambda p: (lambda q: corta(.006, casca(el(q, (0, 0, 0), (.36, .38, .32)), .024, .022), np.abs(q[2] - .235) - .035))(giro(p, (.98, .13, -.86), 0, 24)), (1.55, -.45, .75, -1.1, -.35), azul, cor, vox=.010)
    par(lambda s: varre('mangueira', [(s * .30, -.40, -1.0), (s * .52, -.52, -.92), (s * .60, -.34, -.66), (s * .48, .02, -.56)], lambda a: .034 + .005 * math.sin(a * 110), M['escuro'], cor, n=90))

# ============ 2 · TITÃ: mecha
def titan(cab, cor, L):
    M = _materiais(); am = tinta('amarelo', (.80, .22, .010), .1, .40, .5, gasto=(.42, .40, .38), sujo=.7); gr = tinta('grafite', (.045, .047, .055), .8, .42, gasto=(.55, .55, .58)); lu = tinta('lu', L, luz=8.); br = tinta('branco', (.70, .68, .62), .1, .4, .3, gasto=(.3, .3, .3))
    k0 = lambda p: corta(.09, cx(giro(p, (0, .05, .20), -4), (.40, .43, .42), .13), p[2] - .52 - .25 * (p[1] + .4), (p[0] * .8 - p[2] * .35 - .36))
    esculpe('cabeca', lambda p: sulco(sulco(tira(.02, k0(p), np.maximum(poli(p[0], p[2], [(0, .16), (.20, .16), (.40, .24), (.40, .355), (.20, .30), (0, .30)]), p[1] + .27)), p[0] - .15, .007, .02), p[2] - .42 - .2 * p[1], .007, .02), (.55, -.6, .65, -.35, .75), am, cab, vox=min(E.VOX, .012))
    esculpe('fundo', lambda p: cx([p[0], p[1] + .20, p[2] - .24], (.37, .10, .14), .02), (.45, -.4, .0, .05, .42), M['escuro'], cab); esculpe('olho', lambda p: corta(.006, cx([p[0], p[1] + .315, p[2] - .24], (.36, .02, .12), .01), poli(p[0], p[2], [(0, .205), (.20, .205), (.36, .27), (.36, .315), (.20, .258), (0, .258)])), (.42, -.4, -.2, .1, .4), lu, cab, vox=.006)
    # mandíbula blindada, respiros e crista com sensor
    esculpe('mandibula', lambda p: sulco(tira(.012, corta(.035, cx(giro(p, (0, -.10, -.06), 10), (.33, .40, .19), .06), (p[0] + .55 * -p[2] * .5 - .32)), *[np.maximum(np.abs(p[0] - .09 - .10 * k) - .024, np.maximum(np.abs(p[2] + .07) - .075, p[1] + .30)) for k in (0, 1)], np.maximum(np.abs(p[0]) - .010, p[1] + .30)), p[2] + .175, .006), (.5, -.65, .5, -.35, .2), gr, cab, vox=.010)
    esculpe('testa', lambda p: corta(.02, cx(giro(p, (0, -.12, .545), 13), (.13, .36, .10), .03), np.abs(p[0]) + .3 * p[2] - .30), (.3, -.6, .5, .3, .85), br, cab, vox=.010); esculpe('sensor', lambda p: cx(giro(p, (0, -.46, .50), 13), (.055, .05, .030), .01), (.12, -.6, -.3, .4, .6), lu, cab, vox=.006)
    esculpe('orelha', lambda p: une(.0, cil([p[0] - .45, p[1] - .06, p[2] - .18], .17, .07, 0, .03), cil([p[0] - .53, p[1] - .06, p[2] - .18], .10, .04, 0, .02), cx(giro(p, (.47, .16, .52), -14, 4), (.035, .07, .30), .02)), (.65, -.2, .5, -.1, .95), gr, cab, vox=.010); esculpe('orelha_luz', lambda p: une(0, toro([p[0] - .52, p[1] - .06, p[2] - .18], .13, .012, 0), cx(giro(p, (.508, .13, .60), -14, 4), (.008, .02, .16), .006)), (.65, -.2, .5, -.1, .95), lu, cab, vox=.007)
    # tronco de máquina
    esculpe('nucleo', lambda p: une(.05, tronco(p, 1., 1.3), cil([p[0], p[1] - .1, p[2] + .35], .30, .20, 2)) + .012 * np.sign(np.sin(60 * p[2])) * (p[2] > -.6), CORPO, M['escuro'], cor)
    bl = lambda p: corta(.06, cx(giro(p, (0, -.05, -.86), -12), (.66, .50, .36), .10), p[0] * .7 + p[2] * .75 + .16, -(p[2] + 1.2))
    esculpe('peito', lambda p: sulco(sulco(tira(.03, bl(p), cil([p[0], p[1] + .50, p[2] + .92], .185, .12, 1), np.maximum(poli(p[0], p[2], [(.30, -.76), (.56, -.80), (.52, -.86), (.30, -.83)]), p[1] + .40), np.maximum(poli(p[0], p[2], [(.30, -.89), (.51, -.92), (.47, -.98), (.30, -.96)]), p[1] + .40)), p[0] - .25, .008, .022), p[2] + 1.07, .008, .022), (.8, -.85, .7, -1.24, -.35), am, cor, vox=min(E.VOX, .012))
    esculpe('reator', lambda p: une(0, toro([p[0], p[1] + .515, p[2] + .92], .150, .028, 1), toro([p[0], p[1] + .50, p[2] + .92], .085, .016, 1)), (.25, -.62, -.35, -1.15, -.7), gr, cor, vox=.007); esculpe('reator_luz', lambda p: une(0, cil([p[0], p[1] + .46, p[2] + .92], .060, .03, 1), toro([p[0], p[1] + .485, p[2] + .92], .117, .012, 1)), (.25, -.62, -.35, -1.15, -.7), lu, cor, vox=.006)
    # ombros enormes: caixa blindada com faixa branca, parafusos e escapamento
    omb = lambda p: giro(p, (1.02, .10, -.60), 0, 10, 0)
    def cxo(p): q = omb(p); return corta(.07, cx(q, (.40, .47, .38), .10), q[0] * .75 + q[2] * .75 - .42, q[1] * -.7 + q[2] * .7 - .46, -q[0] * .6 - q[2] * .8 - .38)
    esculpe('ombro', lambda p: (lambda q: sulco(sulco(cxo(p), q[2] + .12, .008, .025), q[1] + .12, .008, .025))(omb(p)), (1.52, -.55, .75, -1.1, .0), am, cor, vox=min(E.VOX, .012)); esculpe('ombro_faixa', lambda p: (lambda q: corta(.008, casca(cxo(p), .012, .03), np.abs(q[1] - .10) - .07, -(q[2] + .08)))(omb(p)), (1.52, -.55, .75, -1.1, .0), br, cor)
    esculpe('ombro_luz', lambda p: (lambda q: corta(.004, casca(cxo(p), .006, .02), np.abs(q[2] + .12) - .012, np.abs(q[1]) - .34))(omb(p)), (1.52, -.55, .75, -1.1, .0), lu, cor, vox=.009)
    esculpe('parafusos', lambda p: (lambda q: np.minimum.reduce([el(q, (a, -.455, b), (.030, .022, .030)) for a in (-.26, .24) for b in (-.26, .05)]))(omb(p)), (1.52, -.55, .0, -1.1, .0), gr, cor, vox=.008)
    esculpe('braco', lambda p: une(.0, caps(p, (1.02, .1, -.9), (1.08, .08, -1.4), .21), toro([p[0] - 1.05, p[1] - .09, p[2] + 1.08], .21, .03, 2)) if False else corta(.02, une(0, caps(p, (1.02, .1, -.9), (1.08, .08, -1.4), .21), toro([p[0] - 1.05, p[1] - .09, p[2] + 1.10], .21, .03, 2)), -(p[2] + 1.2)), (1.45, -.2, .5, -1.24, -.7), gr, cor)
    par(lambda s: (varre('escape', [(s * .52, .48, -.70), (s * .56, .52, -.2), (s * .66, .56, .20)], lambda a: .085 + .012 * (a > .8), gr, cor, n=24), varre('escape_luz', [(s * .655, .558, .185), (s * .662, .562, .215)], lambda a: .062, lu, cor, n=2), varre('pistao', [(s * .30, -.10, -.42), (s * .27, -.12, -.12)], lambda a: .038 if a < .5 else .022, M['metal'], cor, n=16)))

# ============ 4 · ÓRION: robô caçador de olho único
def orion(cab, cor, L):
    M = _materiais(); az = tinta('azul', (.010, .060, .36), .55, .28, 1., gasto=(.45, .65, .9)); br = tinta('claro', (.62, .72, .84), .15, .28, 1., gasto=(.3, .35, .4)); lu = tinta('lu', L, luz=7.); vi = tinta('vidro', (.003, .010, .02), .6, .05, 1., sujo=0)
    k = lambda p: une(.16, el(p, (0, .10, .42), (.46, .58, .44)), el(p, (0, -.10, .24), (.40, .46, .30)), el(p, (0, .42, .50), (.24, .40, .24)))
    esculpe('cranio', lambda p: sulco(sulco(tira(.03, k(p), np.maximum(poli(p[0], p[2], [(0, .06), (.22, .08), (.40, .20), (.44, .34), (.34, .50), (.16, .57), (0, .585)]), p[1] + .10) if False else np.maximum(poli(p[0], p[2], [(0, .06), (.22, .08), (.40, .20), (.44, .34), (.34, .50), (.16, .57), (0, .585)]), np.maximum(p[1] + .10, -(k(p) + .05)))), p[0] - .13 - .1 * p[1], .007, .02), p[1] - .22 - .4 * (p[2] - .4), .007, .02), (.6, -.7, .95, -.15, .98), az, cab, vox=min(E.VOX, .012))
    esculpe('visor', lambda p: corta(.012, casca(k(p), -.036, .03), poli(p[0], p[2], [(0, .05), (.22, .07), (.42, .19), (.46, .34), (.35, .51), (.16, .58), (0, .595)]), p[1] + .05), (.55, -.62, .1, -.05, .7), vi, cab, vox=.010)
    esculpe('moldura', lambda p: corta(.01, casca(k(p), .008, .045), np.abs(poli(p[0], p[2], [(0, .06), (.22, .08), (.40, .20), (.44, .34), (.34, .50), (.16, .57), (0, .585)]) - .022) - .020, p[1] + .02), (.58, -.68, .1, -.1, .75), br, cab, vox=.009)
    # olho: lentes em camadas
    c = (0, -.50, .335); E1 = lambda p: [p[i] - c[i] for i in range(3)]
    esculpe('lente_aro', lambda p: une(.0, tira(.006, cil(E1(p), .185, .075, 1, .02), cil([p[0], p[1] + .60, p[2] - c[2]], .145, .06, 1, .01)), toro([p[0], p[1] + .56, p[2] - c[2]], .105, .014, 1)), (.25, -.65, -.35, .1, .6), M['metal'], cab, vox=.006); esculpe('lente_luz', lambda p: une(0, toro([p[0], p[1] + .568, p[2] - c[2]], .152, .010, 1), el(p, (0, -.535, c[2]), (.070, .040, .070))), (.25, -.65, -.35, .1, .6), lu, cab, vox=.005)
    esculpe('iris', lambda p: corta(.002, cil([p[0], p[1] + .54, p[2] - c[2]], .10, .012, 1, .004), -(np.abs(np.sin(4 * np.arctan2(p[2] - c[2], p[0] + 1e-6))) * .06 - .012)), (.25, -.65, -.35, .1, .6), M['escuro'], cab, vox=.005, simetrico=False)
    pontos = [(.30, .24), (.345, .30), (.26, .17)]; esculpe('pontos', lambda p: corta(.002, casca(k(p), -.018, .02), np.minimum.reduce([np.sqrt((p[0] - a) ** 2 + (p[2] - b) ** 2) - .015 for a, b in pontos]), p[1]), (.45, -.6, .1, .1, .4), lu, cab, vox=.005)
    esculpe('queixo', lambda p: sulco(corta(.02, casca(une(.08, k(p), el(p, (0, -.33, .02), (.17, .16, .13))), .012, .06), poli(p[0], p[2], [(0, .01), (.20, .03), (.36, .10), (.30, -.06), (.14, -.16), (0, -.17)]), p[1] + .02), p[0] - .09, .006), (.5, -.65, .1, -.25, .2), br, cab, vox=.009)
    # antenas em lâmina e disco lateral
    esculpe('disco', lambda p: une(0, cil([p[0] - .455, p[1] - .13, p[2] - .33], .165, .055, 0, .03), cil([p[0] - .52, p[1] - .13, p[2] - .33], .075, .03, 0, .01)), (.7, -.2, .5, .1, .6), br, cab, vox=.008); esculpe('disco_luz', lambda p: toro([p[0] - .510, p[1] - .13, p[2] - .33], .115, .012, 0), (.7, -.2, .5, .1, .6), lu, cab, vox=.006)
    lam = [(.02, .30), (.20, .36), (.50, 1.02), (.56, 1.30), (.36, .98)]
    esculpe('antena', lambda p: corta(.02, np.abs(p[0] - .50 - .16 * (p[2] - .3)) - .022, poli(p[1], p[2], lam)), (.85, -.1, .75, .2, 1.4), az, cab, vox=.009); esculpe('antena_luz', lambda p: corta(.004, np.abs(p[0] - .50 - .16 * (p[2] - .3)) - .028, np.abs(poli(p[1], p[2], [(.36, 1.0), (.56, 1.31), (.558, 1.31), (.358, 1.0)])) - .012, -(p[2] - .72)), (.85, -.1, .75, .5, 1.4), lu, cab, vox=.007)
    # corpo esguio com cabos no pescoço e capa curta
    esculpe('nucleo', lambda p: tronco(p, .86, .82), CORPO, M['malha'], cor); par(lambda s: [varre('cabo', [(s * (.10 + .06 * j), -.10 + .10 * j, .02), (s * (.15 + .06 * j), -.12 + .10 * j, -.28), (s * (.20 + .07 * j), -.16 + .10 * j, -.60)], lambda a: .028 + .004 * math.sin(a * 90), (M['escuro'], M['metal'])[j % 2], cor, n=70) for j in range(3)])
    pe = lambda p: une(.10, tronco(p, .86, .95), el(p, (0, -.16, -.86), (.40, .30, .26)))
    esculpe('peito', lambda p: sulco(corta(.025, casca(pe(p), .02, .07), poli(p[0], p[2], [(0, -.70), (.18, -.60), (.52, -.62), (.70, -.76), (.46, -1.02), (.16, -1.22), (0, -1.22)]), p[1] - .05), p[0] - .10 - .3 * (p[2] + 1.1), .007, .025), CORPO, az, cor); esculpe('peito2', lambda p: corta(.012, casca(pe(p), .062, .03), poli(p[0], p[2], [(.10, -.74), (.24, -.67), (.48, -.69), (.56, -.76), (.30, -.80)]), p[1]), CORPO, br, cor, vox=.010); esculpe('peito_luz', lambda p: corta(.004, casca(pe(p), .052, .03), une(0, poli(p[0], p[2], [(0, -.80), (.055, -.86), (0, -1.0)]), np.maximum(np.abs(p[2] + .86 - .30 * (p[0] - .3)) - .009, np.abs(p[0] - .32) - .14)), p[1]), (.6, -.75, .0, -1.1, -.7), lu, cor, vox=.007)
    ombreira(cor, az, lu, x=.92, z=-.82, r=(.34, .42, .40), camadas=3, abre=8)

# ============ 5 · COMETA: piloto de corrida
def cometa(cab, cor, L):
    M = _materiais(); pele = tinta('pele', (.80, .36, .21), 0, .45, sujo=0, pele=.3, trama='grao', escala=180, relevo=.02); rui = tinta('cabelo', (.72, .035, .008), 0, .32, .2, trama='fio', escala=48, relevo=.16, sujo=.6, cor2=((.20, .004, .006), .1, .7)); cil_ = tinta('cilio', (.05, .008, .004), 0, .5, sujo=0)
    ver = tinta('vermelho', (.62, .010, .012), .15, .30, 1., gasto=(.5, .5, .52)); br = tinta('branco', (.82, .82, .84), .05, .32, .8, gasto=(.4, .4, .42)); lu = tinta('lu', L, luz=6.); pan = tinta('cachecol', (.78, .74, .68), 0, .75, trama='tecido', escala=44, relevo=.25)
    rosto(cab, pele, None, (.40, .06, .004), (1., .42, .03), cil_, menino=1., sobr=.022, sobra=1.7)
    esculpe('curativo', lambda p: corta(.004, casca(rosto_d(p, 1.), .006, .014), np.maximum(np.abs(p[2] - .205) - .020, np.abs(p[0]) - .060), p[1] + .1), (.1, -.62, -.1, .15, .26), br, cab, vox=.005)
    esculpe('couro', lambda p: corta(.03, el(p, (0, .09, .55), (.52, .555, .53)), -une(.05, np.maximum(poli(p[0], p[2], [(0, .82), (.24, .76), (.42, .58), (.45, .1), (.4, -.3), (0, -.3)]), p[1] - .02)), -(p[2] - .06)), (.6, -.6, .75, -.1, 1.15), rui, cab)
    random.seed(5)
    for fila, (y, n, h) in enumerate(((-.36, 6, .30), (-.24, 7, .40), (-.08, 7, .46), (.10, 7, .44), (.28, 6, .38), (.44, 5, .28))):
        for k in range(n):
            u = (k + .5 * (fila % 2) + .25) / n * 2 - 1; x = .44 * u * math.sqrt(max(.1, 1 - ((y - .06) / .60) ** 2)); q = 1 - ((x / .50) ** 2 + ((y - .06) / .56) ** 2); b = np.array([x, y, .52 + .49 * math.sqrt(max(.03, q))]); hh = h * random.uniform(.8, 1.2) * (1 - .30 * abs(u)); t = .34 * u + random.uniform(-.05, .05) + .06
            mecha([b - np.array([x * .15, 0, .10]), b + np.array([t * .30, -.05, hh * .45]), b + np.array([t * .75, .06, hh * .85]), b + np.array([t * 1.25, .30, hh * 1.02])], random.uniform(.078, .100), rui, cab, chato=.62, n=22)
    for a in range(85, 280, 24): mecha([no_cranio(a, 50, .05), no_cranio(a, 24, .10), no_cranio(a, -2, .12), no_cranio(a, -22, .10)], .14, rui, cab)
    for a, e1, l in ((-46, 26, .075), (-26, 32, .08), (-8, 24, .085), (12, 34, .075), (34, 28, .08)): mecha([no_cranio(a * .8, 60, .05), no_cranio(a, 46, .15), no_cranio(a + 5, e1, .115)], l, rui, cab)
    # óculos de corrida na testa
    of = lambda p: el(p, (0, .06, .56), (.545, .605, .54))
    ar = [(.030, .665), (.07, .600), (.20, .575), (.335, .600), (.365, .680), (.30, .765), (.12, .785), (.045, .750)]
    esculpe('oculos', lambda p: tira(.012, corta(.02, casca(of(p), .07, .11), une(.03, poli(p[0], p[2], ar) - .035, np.maximum(p[0] - .06, np.abs(p[2] - .70) - .03)), p[1]), np.maximum(poli(p[0], p[2], ar) + .008, -(of(p) - .085))), (.5, -.85, .0, .48, .9), ver, cab, vox=.008); esculpe('lentes', lambda p: corta(.006, casca(of(p), .090, .02), poli(p[0], p[2], ar), p[1]), (.5, -.85, .0, .5, .9), tinta('lente', (1., .28, .01), .75, .06, 1., luz=.5, sujo=0), cab, vox=.007)
    esculpe('tira', lambda p: corta(.008, casca(of(p), .035, .035), np.abs(p[2] - .68 - .10 * p[1]) - .055, -(p[1] + .36 - .0 * p[0])), (.68, -.4, .75, .5, .9), M['escuro'], cab, vox=.010)
    fone(cab, ver, M['escuro'], lu, M['metal'], z=.27, x=.525)
    # cachecol ao vento
    def cac(p): x, y, z = p; a = np.arctan2(x, -y); return une(.05, toro([x, y - .10, z + .40 + .10 * y], .33, .125, 2), toro([x * .95, y - .12, z + .55 - .10 * x - .08 * y], .39, .125, 2)) + .014 * np.sin(11 * a + 16 * z) + .008 * np.sin(23 * a)
    esculpe('cachecol', cac, (.65, -.60, .85, -.85, -.15), pan, cor, simetrico=False)
    for d, l in ((0, .17), (.10, .13)): varre('ponta', [(.28, .42, -.42 - d), (.62, .72, -.30 - d), (.92, .86, -.06 - 1.4 * d), (1.22, .92, -.20 - d), (1.46, 1.0, .08 - 2 * d)], lambda a, l=l: l * (.75 + .35 * a) * (1 - max(0, a - .96) * 12), pan, cor, chato=.16, centro=(.6, 0, -3), n=44)
    # macacão de corrida
    esculpe('macacao', lambda p: tronco(p, .95, 1.06), CORPO, tinta('macacao', (.030, .028, .034), .1, .46, .2, trama='tecido', escala=52, relevo=.12), cor); pe = lambda p: tronco(p, .95, 1.08)
    esculpe('peito', lambda p: sulco(corta(.02, casca(pe(p), .028, .06), poli(p[0], p[2], [(0, -.62), (.40, -.66), (.70, -.80), (.52, -.92), (.40, -1.22), (0, -1.22)]), p[1]), p[0] - .012, .007), CORPO, ver, cor); esculpe('faixas', lambda p: corta(.006, casca(pe(p), .062, .02), np.minimum(np.abs(p[0] - .17) - .032, np.abs(p[0] - .245) - .012), -(p[2] + 1.19), p[2] + .66, p[1]), CORPO, br, cor, vox=.010)
    esculpe('raio', lambda p: corta(.004, casca(pe(p), .062, .026), np.minimum.reduce([np.maximum(np.abs(p[2] + .86 + .09 * k + .45 * (p[0] - .42)) - .012, np.abs(p[0] - .40) - .075) for k in range(3)]), p[1]), (.6, -.7, .1, -1.2, -.7), lu, cor, vox=.007)
    ombreira(cor, ver, None, x=.98, z=-.86, r=(.36, .40, .32), camadas=2); esculpe('ombro_faixa', lambda p: (lambda q: corta(.006, casca(el(q, (0, 0, 0), (.36, .40, .32)), .024, .022), np.minimum(np.abs(q[1] + .02) - .055, np.abs(q[1] + .115) - .014), -(q[2] - .12)))(giro(p, (.98, .13, -.86), 0, 24)), (1.55, -.45, .75, -1.1, -.35), br, cor, vox=.010)

# ============ 6 · PULSAR: alienígena reptiliano
def pulsar(cab, cor, L):
    M = _materiais(); es = tinta('escama', (.050, .34, .085), 0, .38, .35, trama='escama', escala=17, relevo=.35, sujo=.75, cor2=((.26, .46, .10), -.45, .25)); osso = tinta('osso', (.50, .54, .30), 0, .42, .2, sujo=.7, trama='grao', escala=30, relevo=.2); lu = tinta('lu', L, luz=6.); den = tinta('dente', (.82, .80, .64), 0, .25, .6, sujo=.2); br = tinta('brilho', (1, 1, 1), luz=3.)
    EO = (.262, -.30, .43); fe = [(.115, .400), (.185, .480), (.30, .530), (.405, .515), (.375, .415), (.27, .355), (.17, .355)]
    def cr(p):
        x, y, z = p; d = une(.22, el(p, (0, .16, .50), (.43, .56, .44)), el(p, (0, -.32, .19), (.27, .42, .21)), el(p, (.17, .0, .10), (.23, .34, .24)))
        d = une(.09, d, el(p, (0, -.60, .235), (.155, .13, .105)), caps(p, (.115, -.52, .44), (.40, -.18, .60), .055, .070)); d = une(.05, d, el(p, EO, (.165, .160, .155))); d = tira(.03, d, np.maximum(poli(x, z, fe), y))
        return tira(.02, d, el(p, (.070, -.725, .285), (.030, .035, .017)))
    boca = lambda p: np.maximum(np.abs(p[2] - .110 - .20 * np.clip(-.35 - p[1], -1, 0) ** 2 * 2 - .10 * p[0] - .22 * np.clip(p[1] + .55, 0, 1) ** 1.5) - .009, p[1] + .10)
    esculpe('cabeca', lambda p: une(.08, tira(.012, cr(p), boca(p)), caps(p, (0, .12, .05), (0, .18, -.65), .22, .27)), (.66, -.85, .85, -.65, 1.02), es, cab, vox=min(E.VOX, .011))
    o = vidro_olho((.55, .20, .0), (1., .82, .05), 'fenda', .150); par(lambda s: (setattr(esfera((s * EO[0], EO[1], EO[2]), .150, o, cab), 'rotation_euler', (math.radians(-4), 0, s * math.radians(24))), esfera((s * .262 - .020, -.446, .495), .018, br, cab)))
    par(lambda s: [varre('dente', [(s * x, y, .125 + t), (s * x * 1.01, y - .01, .05 + t)], lambda a, l=l: l * (1 - a) + .001, den, cab, n=6) for x, y, l, t in ((.150, -.655, .024, .0), (.225, -.50, .020, .02))])
    # cristas de osso, espinhos e guelras acesas
    for a, b, l in ((0, .30, .075), (.16, .36, .085), (.33, .40, .09), (.50, .36, .085), (.66, .30, .075)): an = -.35 + 2.0 * a; c = np.array([0, .16 + .54 * math.sin(an), .50 + .43 * math.cos(an)]); u = np.array([0, math.sin(an) * .8 + .45, math.cos(an)]); varre('espinho', [c - u * .06, c + u * b * .5, c + u * b * .9 + np.array([0, .10, -.02])], lambda t, l=l: l * (1 - t) ** .8 + .002, osso, cab, chato=1.6, n=12)
    par(lambda s: [varre('chifre', [(s * .33, .10 + .12 * k, .72 - .20 * k), (s * (.52 + .02 * k), .24 + .14 * k, .84 - .22 * k), (s * (.62 + .03 * k), .50 + .16 * k, .90 - .24 * k), (s * (.60 + .03 * k), .72 + .12 * k, 1.02 - .26 * k)], lambda a, k=k: (.082 - .014 * k) * (1 - a) ** .8 + .002 + .004 * math.sin(a * 60) * (1 - a), osso, cab, n=40) for k in range(3)])
    esculpe('guelra', lambda p: corta(.004, casca(cr(p), -.002, .022), np.minimum.reduce([np.maximum(np.abs(p[1] - .02 - .075 * k + .35 * (p[2] - .16)) - .014, np.abs(p[2] - .16) - .10 + .02 * k) for k in range(3)]), -(p[0] - .2)), (.6, -.2, .4, .0, .4), lu, cab, vox=.007)
    esculpe('pintas', lambda p: corta(.004, casca(cr(p), .0, .016), np.minimum.reduce([np.sqrt((p[0] - a) ** 2 + (p[1] - b) ** 2) - c for a, b, c in ((.06, -.42, .016), (.075, -.33, .020), (.095, -.22, .024), (.12, -.09, .026))]), -(p[2] - .4)), (.3, -.6, .1, .4, 1.), lu, cab, vox=.006)
    fone(cab, tinta('casco', (.030, .034, .040), .3, .3, 1., gasto=(.4, .6, .45)), M['escuro'], lu, M['metal'], z=.36, x=.49) if False else None
    # armadura leve de batedor
    esculpe('nucleo', lambda p: tronco(p, .98, 1.12), CORPO, M['malha'], cor); pe = lambda p: une(.06, tronco(p, .98, 1.16)); ar = tinta('armadura', (.035, .042, .045), .7, .34, .4, gasto=(.45, .55, .45)); vd = tinta('verde', (.02, .24, .07), .3, .32, .8, gasto=(.5, .6, .45))
    esculpe('gola', lambda p: corta(.02, casca(el(p, (0, .16, -.56), (.52, .50, .34)), 0, .07), p[2] + .40 - .25 * p[1], -(p[2] + .80)), (.7, -.5, .8, -.9, -.1), ar, cor); esculpe('gola_luz', lambda p: corta(.004, casca(el(p, (0, .16, -.56), (.52, .50, .34)), .034, .02), np.abs(p[2] + .46 - .25 * p[1]) - .011), (.7, -.5, .8, -.9, -.1), lu, cor, vox=.008)
    esculpe('peito', lambda p: sulco(corta(.025, casca(pe(p), .02, .08), poli(p[0], p[2], [(.03, -.74), (.44, -.68), (.68, -.80), (.56, -1.0), (.10, -1.06)]), p[1]), p[0] - .46 - .5 * (p[2] + .9), .007, .025), CORPO, vd, cor); esculpe('abdome', lambda p: corta(.02, casca(pe(p), .015, .06), poli(p[0], p[2], [(0, -1.10), (.50, -1.04), (.46, -1.22), (0, -1.22)]), p[1]), CORPO, ar, cor); esculpe('nucleo_luz', lambda p: corta(.004, casca(pe(p), .055, .03), une(0, poli(p[0], p[2], [(.14, -.86), (.36, -.80), (.40, -.83), (.16, -.90)]), poli(p[0], p[2], [(.14, -.93), (.30, -.885), (.34, -.915), (.16, -.97)])), p[1]), (.6, -.75, .0, -1.1, -.7), lu, cor, vox=.007)
    ombreira(cor, vd, None, x=.98, z=-.86, r=(.36, .40, .32), camadas=3); par(lambda s: [varre('garra', [(s * (.92 + .10 * k), .02 + .10 * k, -.58 - .05 * k), (s * (1.04 + .12 * k), .04 + .10 * k, -.42 - .06 * k), (s * (1.22 + .12 * k), .10 + .1 * k, -.32 - .08 * k)], lambda a: .055 * (1 - a) + .002, osso, cor, n=14) for k in range(3)])

# ============ 7 · ECLIPSE: samurai
def eclipse(cab, cor, L):
    M = _materiais(); laca = tinta('laca', (.010, .010, .013), .35, .20, 1., gasto=(.45, .30, .12)); ouro = tinta('ouro', (.88, .50, .13), 1., .24, gasto=(1., .8, .5), sujo=.75); cord = tinta('cordao', (.50, .012, .016), 0, .7, trama='tecido', escala=60, relevo=.4); lu = tinta('lu', L, luz=7.); vz = tinta('vazio', (.002, .002, .003), 0, .9, sujo=0); den = tinta('dente', (.90, .74, .42), 1., .2)
    # casco canelado (kabuto)
    def dom(p): x, y, z = p; a = np.arctan2(x, y - .08); return el(p, (0, .08, .54), (.53, .60, .48)) - .010 * np.abs(np.sin(8 * a)) ** 6
    esculpe('kabuto', lambda p: corta(.015, dom(p), -(p[2] - .50 - .10 * np.clip(p[1], -1, 0))), (.65, -.65, .8, .3, 1.1), laca, cab, vox=min(E.VOX, .010)); esculpe('topo', lambda p: une(0, toro([p[0], p[1] - .08, p[2] - 1.01], .075, .025, 2), el(p, (0, .08, 1.02), (.055, .055, .05))), (.15, -.1, .3, .9, 1.12), ouro, cab, vox=.007)
    aba = lambda p: el(giro(p, (0, -.02, .50), 14), (0, 0, 0), (.62, .72, .20)); esculpe('aba', lambda p: corta(.01, casca(aba(p), 0, .035), p[1] + .22 + .25 * p[0], -(p[2] - .44 + .0 * p[1]), p[2] - .72), (.7, -.85, .1, .3, .8), laca, cab, vox=.010); esculpe('aba_ouro', lambda p: corta(.004, casca(aba(p), .010, .045), np.abs(p[2] - .452) - .014, p[1] + .20 + .25 * p[0]), (.7, -.85, .1, .3, .8), ouro, cab, vox=.008)
    # nuca em lâminas (shikoro) com cordões
    for k in range(4):
        sh = lambda p, k=k: el(p, (0, .10, .52), (.60 + .075 * k, .64 + .075 * k, .95)); esculpe('shikoro%d' % k, lambda p: corta(.012, casca(sh(p), 0, .032), np.abs(p[2] - .42 + .135 * k) - .082, -(p[1] + .22 - .04 * k)), (.95, -.4, 1.05, -.25, .6), laca, cab); esculpe('cordao%d' % k, lambda p: corta(.006, casca(sh(p), .014, .022), np.abs(p[2] - .375 + .135 * k) - .017, -(p[1] + .20 - .04 * k), -(np.abs(np.sin(17 * np.arctan2(p[0], p[1]))) - .32) * .06), (.95, -.4, 1.05, -.25, .6), cord, cab, vox=.010)
    par(lambda s: esculpe('fuki', lambda p: corta(.01, np.abs(giro(p, (.66, -.20, .50), 0, 0, -42)[1]) - .020, poli(giro(p, (.66, -.20, .50), 0, 0, -42)[0], p[2], [(-.12, .36), (-.12, .62), (.06, .68), (.16, .58), (.10, .40)])), (.95, -.5, .1, .3, .75), ouro, cab, vox=.008) if s > 0 else None)
    # lua dourada e emblema
    def lua(p): x, z = p[0], p[2] - 1.02; q = np.sqrt(x * x + z * z); return np.maximum(q - .55, -(np.sqrt(x * x + (z - .17) ** 2) - .475))
    esculpe('lua', lambda p: corta(.012, np.abs(p[1] + .60 - .10 * (p[2] - .6) - .35 * p[0] ** 2) - .020, lua(p)), (.62, -.75, -.2, .4, 1.62), ouro, cab, vox=.008); esculpe('emblema', lambda p: une(0, cil([p[0], p[1] + .60, p[2] - .60], .095, .05, 1, .012), toro([p[0], p[1] + .65, p[2] - .60], .070, .012, 1)), (.15, -.72, -.5, .45, .75), ouro, cab, vox=.006); esculpe('emblema_luz', lambda p: cil([p[0], p[1] + .645, p[2] - .60], .045, .015, 1, .005), (.15, -.72, -.5, .45, .75), lu, cab, vox=.005)
    # sombra do rosto, olhos e máscara (menpo)
    esculpe('sombra', lambda p: el(p, (0, .05, .28), (.43, .43, .50)), (.5, -.45, .55, -.3, .82), vz, cab); fr = lambda p: el(p, (0, .05, .28), (.43, .45, .50))
    esculpe('olhos', lambda p: corta(.004, casca(fr(p), .006, .02), poli(p[0], p[2], [(.055, .340), (.17, .352), (.315, .425), (.26, .345), (.15, .300)]), p[1]), (.42, -.55, .0, .25, .5), lu, cab, vox=.005)
    mp = lambda p: une(.07, el(p, (0, .02, .16), (.41, .50, .38)), el(p, (0, -.44, -.02), (.16, .11, .12)), caps(p, (0, -.47, .28), (0, -.60, .165), .035, .060), el(p, (.20, -.36, .20), (.15, .12, .09)), caps(p, (.09, -.52, .150), (.27, -.36, .02), .022, .018))
    bm = [(0, .085), (.10, .078), (.20, .115), (.215, .045), (.12, -.005), (0, .005)]
    esculpe('menpo', lambda p: tira(.012, corta(.02, casca(mp(p), 0, .06), poli(p[0], p[2], [(0, .30), (.055, .29), (.13, .245), (.26, .270), (.44, .36), (.46, .05), (.30, -.14), (.12, -.22), (0, -.23)]), p[1] - .10), np.maximum(poli(p[0], p[2], bm), p[1])), (.55, -.75, .2, -.3, .45), laca, cab, vox=.008); esculpe('menpo_friso', lambda p: corta(.004, casca(mp(p), .030, .024), np.minimum(np.abs(poli(p[0], p[2], bm) - .020) - .009, np.maximum(np.abs(poli(p[0], p[2], [(0, .30), (.055, .29), (.13, .245), (.26, .270), (.44, .36), (.46, .05), (.30, -.14), (.12, -.22), (0, -.23)]) + .014) - .009, -(p[2] - .20))), p[1]), (.55, -.75, .1, -.3, .45), ouro, cab, vox=.007)
    esculpe('boca', lambda p: corta(.004, casca(mp(p), -.045, .02), poli(p[0], p[2], bm) - .02, p[1]), (.3, -.7, .0, -.1, .2), vz, cab, vox=.009); par(lambda s: [varre('dente', [(s * x, y, z0), (s * x, y - .015, z1)], lambda a, l=l: l * (1 - a) ** .7 + .001, den, cab, n=6) for x, y, z0, z1, l in ((.035, -.535, .085, .035, .020), (.080, -.525, .085, .035, .020), (.150, -.485, .115, .005, .028), (.058, -.53, .0, .045, .018), (.110, -.51, .0, .055, .022))])
    par(lambda s: varre('bigode', [(s * .10, -.56, .118), (s * .22, -.56, .10), (s * .33, -.52, .14), (s * .40, -.50, .22)], lambda a: .020 * (1 - a) + .002, ouro, cab, n=20)); par(lambda s: varre('no', [(s * .30, -.36, -.08), (s * .16, -.44, -.26), (s * .02, -.45, -.34)], lambda a: .024, cord, cab, n=20)); par(lambda s: varre('borla', [(s * .02, -.45, -.33), (s * .06, -.49, -.52), (s * .07, -.52, -.72)], lambda a: .026 + .030 * (a > .35) * a, cord, cab, n=26))
    # couraça de lâminas e ombros sode
    esculpe('nucleo', lambda p: tronco(p, .96, 1.1), CORPO, M['malha'], cor); pe = lambda p: tronco(p, .96, 1.18)
    for k in range(4): esculpe('do%d' % k, lambda p: corta(.012, casca(pe(p), .010 + .012 * k, .05), poli(p[0], p[2], [(0, -.66 - .135 * k), (.62, -.66 - .135 * k), (.60, -.80 - .135 * k), (0, -.80 - .135 * k)]), -(p[2] + 1.22), p[1] - .1), CORPO, laca, cor); esculpe('docord%d' % k, lambda p: corta(.004, casca(pe(p), .040 + .012 * k, .02), np.abs(p[2] + .690 + .135 * k) - .016, p[0] - .60, -(np.abs(np.sin(24 * p[0])) - .35) * .04, p[1] - .1), CORPO, cord, cor, vox=.010)
    esculpe('gola', lambda p: corta(.015, casca(el(p, (0, .14, -.58), (.46, .46, .34)), 0, .06), p[2] + .38 - .2 * p[1], -(p[2] + .74)), (.6, -.5, .75, -.85, -.1), ouro, cor)
    om = lambda p: giro(p, (.88, .06, -.70), 0, -14, 14)
    for k in range(5): esculpe('sode%d' % k, lambda p: (lambda q: corta(.012, np.abs(q[0] - .10 - .035 * k + .55 * q[1] ** 2) - .020, np.abs(q[1]) - .36, np.abs(q[2] - .22 + .145 * k) - .088))(om(p)), (1.6, -.55, .7, -1.3, -.1), laca, cor, vox=.012); esculpe('sodecord%d' % k, lambda p: (lambda q: corta(.004, np.abs(q[0] - .124 - .035 * k + .55 * q[1] ** 2) - .012, np.abs(q[1]) - .34, np.abs(q[2] - .205 + .145 * k) - .016, -(np.abs(np.sin(26 * q[1])) - .35) * .04))(om(p)), (1.6, -.55, .7, -1.3, -.1), cord, cor, vox=.010)
    esculpe('sodetopo', lambda p: (lambda q: corta(.012, np.abs(q[0] - .06 + .55 * q[1] ** 2) - .05, np.abs(q[1]) - .38, np.abs(q[2] - .325) - .040))(om(p)), (1.6, -.55, .7, -1.3, -.1), ouro, cor, vox=.010)

FEITO = {0: nova, 1: quasar, 2: titan, 3: vega, 4: orion, 5: cometa, 6: pulsar, 7: eclipse}
BAIXA = (-.09, 0, -.03, -.09, -.07, -.08, -.11, -.05)  # quanto a cabeça desce em direção aos ombros
def monta(i):
    cab, cor = vazio('cabeca'), vazio('corpo'); FEITO[i](cab, cor, LUZ[i]); cab.location.z = BAIXA[i]; return cab, cor
