"""Generate original metre-scale study models. Requires numpy, Pillow and trimesh."""
from pathlib import Path
from io import BytesIO
import numpy as np
from PIL import Image, ImageDraw
import trimesh as tm
from surface import maps, normal, shade

out = Path(__file__).parent / 'models'
rng = np.random.default_rng(42)
pi, sin, cos = np.pi, np.sin, np.cos
scene = tm.Scene()


def noise(n, size=512):
    a = rng.standard_normal((n, n)).astype('f')
    return np.asarray(Image.fromarray(a).resize((size, size), Image.Resampling.BICUBIC))


def material(col, texture=None, mask=False):
    # glTF stores linear factors, while the palette is specified in sRGB.
    rgb = np.asarray(col)/255
    col = np.round(255*np.where(rgb<=.04045,rgb/12.92,((rgb+.055)/1.055)**2.4)).astype(int)
    return tm.visual.material.PBRMaterial(
        baseColorFactor=[*col, 255], baseColorTexture=texture, doubleSided=True,
        metallicFactor=0., roughnessFactor=.86, alphaMode='MASK' if mask else 'OPAQUE',
        alphaCutoff=.45)


def grid(fn, n, m, mat):
    v, u = np.mgrid[0:1:complex(m+1), 0:1:complex(n+1)]
    points = np.stack(np.broadcast_arrays(*fn(u, v)), -1).reshape(-1, 3)
    i = np.arange((n+1)*m).reshape(m, -1)[:, :-1].ravel()
    f = np.vstack([np.c_[i, i+1, i+n+1], np.c_[i+1, i+n+2, i+n+1]])
    mesh = tm.Trimesh(points, f, process=False)
    mesh.visual = tm.visual.TextureVisuals(uv=np.c_[u.ravel(), v.ravel()], material=mat)
    scene.add_geometry(mesh)


def tube(path, radius, mat, steps=32, sides=6):
    pts = np.array([path(t) for t in np.linspace(0, 1, steps+1)])
    def unit(a):
        return a / np.linalg.norm(a, axis=1, keepdims=True)
    tangent = unit(np.gradient(pts, axis=0))
    ref = np.eye(3)[np.argmin(np.max(abs(tangent), axis=0))]
    b = unit(np.cross(tangent, ref))
    c = np.cross(b, tangent)
    def surface(u, v):
        r = radius(v) if callable(radius) else radius
        p = pts[:, None] + b[:, None]*(r*cos(2*pi*u))[..., None] + c[:, None]*(r*sin(2*pi*u))[..., None]
        return p.transpose(2, 0, 1)
    grid(surface, sides, steps, mat)


def compact(buffers, tree):
    """Keep standard glTF attributes and avoid an external decoder."""
    keys = list(buffers)
    for accessor in tree['accessors'].values():
        if accessor['componentType'] != 5125:
            continue
        key = keys[accessor['bufferView']]
        values = np.frombuffer(buffers[key], dtype='<u4')
        if values.max() < 65535:
            data = values.astype('<u2').tobytes()
            buffers[key] = data + bytes(-len(data) % 4)
            accessor['componentType'] = 5123
    seen = {}
    for i,image in enumerate(tree.get('images', [])):
        # Trimesh may reference the same byte range from multiple materials.
        index = image['bufferView']
        if index in seen:
            image['mimeType'] = tree['images'][seen[index]]['mimeType']
            continue
        seen[index] = i
        key = keys[image['bufferView']]
        texture = Image.open(BytesIO(buffers[key]))
        if texture.mode == 'RGB':
            stream = BytesIO()
            texture.save(stream, format='JPEG', optimize=True, quality=82)
            data = stream.getvalue()
            buffers[key] = data + bytes(-len(data) % 4)
            image['mimeType'] = 'image/jpeg'
    for texture in tree.get('textures', []):
        image = tree['images'][texture['source']]
        texture['source'] = seen[image['bufferView']]


def save(name):
    global scene
    # Merge all panels with identical materials to minimise draw calls.
    merged = tm.Scene()
    groups = {}
    for g in scene.geometry.values():
        groups.setdefault(id(g.visual.material), []).append(g)
    for group in groups.values():
        mesh = tm.util.concatenate(group)
        mat = group[0].visual.material
        uv = np.vstack([g.visual.uv for g in group]) if mat.baseColorTexture else None
        mesh.visual = tm.visual.TextureVisuals(uv=uv, material=mat)
        # Preserve UV seams and flat-shaded edges when welding identical vertices.
        mesh.vertex_normals = mesh.vertex_normals.copy()
        mesh.merge_vertices(merge_norm=False, merge_tex=False)
        merged.add_geometry(mesh)
    merged.apply_translation([0, -merged.bounds[0, 1], 0])
    shade(merged,name)
    path = out / (name+'.glb')
    path.write_bytes(tm.exchange.gltf.export_glb(merged, include_normals=True,
                                                 buffer_postprocessor=compact))
    print(name, merged.extents.round(3), sum(len(x.faces) for x in merged.geometry.values()), path.stat().st_size)
    scene = tm.Scene()


def tent():
    # Fine creases fan out from tension points. Store the small folds in the
    # normal map so they react to the sun instead of baking a shadow direction.
    b,a=np.mgrid[-1:1:512j,-1:1:512j]
    wrinkles=noise(64)*.065+noise(190)*.027
    for x,z in [(-1,-1),(1,-1),(-1,1),(1,1),(0,-1),(0,1)]:
        dx,dz=a-x,b-z
        radius=np.hypot(dx,dz)
        theta=np.arctan2(dz,dx)+.058*noise(5)
        wrinkles+=(np.sin(21*theta+6*radius)+.36*np.sin(47*theta-4*radius))*np.exp(-3.2*radius)*1.32
    weave=220+noise(512)*4+noise(13)*6+wrinkles*19
    weave[::4]-=6
    weave[:,::4]-=6
    fabric = Image.fromarray(weave.clip(0,255).astype('uint8')).convert('RGB')
    fly = material([226, 130, 45], fabric)
    fly.normalTexture = normal(wrinkles)
    fly.roughnessFactor = .49
    hem = material([44, 49, 51])
    door = material([48, 54, 53], fabric)
    door.normalTexture = maps('cloth')[1]
    seam = material([173, 71, 20])
    cord = material([255, 202, 105])

    def shell(a, b):
        h = cos(1.43*a)*cos(1.43*b)
        fold = .004*sin(44*a+8*b)*sin(11*b)*b**4 + .003*sin(61*b+4*a)*a**4
        # Tension ridges running from each stake to the crossing poles.
        fold += .014*sin(36*(abs(a)-abs(b)))*np.exp(-5*abs(abs(a)-abs(b)))
        fold -= .039*sin(pi*a)**2*cos(1.38*b)**2
        pull=.016*sin(19*a+7*b)*sin(6*b)+.009*cos(34*a-13*b)
        return np.array([1.13*sin(1.38*a)*(1-.08*(1-b*b)),
                         .065+1.12*h+fold, .79*sin(1.4*b)*(1-.07*(1-a*a))+pull*b*b*(1-b*b)])

    grid(lambda u,v:shell(2*u-1,1-2*v), 60, 48, fly)
    for sign in (-1, 1):
        for side in (True, False):
            def edge(t):
                return shell(2*t-1,sign) if side else shell(sign,2*t-1)
            grid(lambda u,v:(edge(u)[0], edge(u)[1]*v, edge(u)[2]), 48, 2, hem)
            tube(edge, .009, hem, 48)
        tube(lambda t:shell(2*t-1,sign*(2*t-1))+[0,.013,0], .012, hem, 64, 8)
        tube(lambda t:shell(sign*.76,2*t-1)+[sign*.003,.003,0], .004, seam)
        for end in (-1,1):
            start = shell(.69*sign,.69*end)
            stake = np.array([sign*1.48,.02,end*1.11])
            tube(lambda t:start*(1-t)+stake*t,.0025,cord,2)
            tube(lambda t:stake+[.025*t*sign,.06*t,0],.006,hem,1)
            tube(lambda t:start*(.26-.04*t)+stake*(.74+.04*t),.009,seam,1)
            for f in [.12,.29,.45,.61,.85]:
                tube(lambda t:shell(sign*(f+.026*t),end*(f+.026*t))+[0,.01,0],.017,seam,2)

    def opening(t,v):
        a = .55*(2*t-1)
        b = 1 - .63*sin(pi*t)**.65*v
        return shell(a,b)+np.array([0,.007,.012])[(slice(None),)+(None,)*np.ndim(t)]
    grid(opening, 50, 20, door)
    tube(lambda t:opening(t,1),.012,hem,56)
    tube(lambda t:opening(t,.97)+[0,.007,.005],.004,cord,56)
    tube(lambda t:opening(.5,t),.006,hem)
    for s in (-1,1):
        tube(lambda t:opening(.5+.018*s,t),.003,cord,25)
        tube(lambda t:opening(.5,.91)+[s*.016*sin(pi*t),-.067*t,.018],.004,seam,10)
    # Tensioned ridge vent with piping.
    def hood(u,v):
        return (-.38+.76*u,1.22-.095*(2*u-1)**2-.07*v, .05+.26*v)
    grid(hood,24,4,fly)
    tube(lambda t:hood(t,1),.008,seam)
    grid(lambda u,v:(hood(u,1)[0],hood(u,1)[1]-.08*v,.31-.025*v),24,2,hem)
    # Rear storm vent with a dark mesh insert and an overhanging rain flap.
    def vent(u,v):
        x=2*u-1
        a=x*(.16+.106*v)
        b=-.385-.18*v-.093*x*x
        px,py,pz=shell(a,b)
        return px,py+.016+.055*(1-x*x)*v,pz-.012-.081*v*(1-x*x)
    grid(vent,28,8,fly)
    def mesh(u,v):
        x,y,z=vent(u,1)
        return x,y-.128*v*(1-(2*u-1)**2),z+.025*v
    grid(mesh,28,3,hem)
    tube(lambda t:vent(t,1),.006,hem,32)
    for sign in (-1,1):
        tube(lambda t:shell(sign*(.14+.34*t),-.385-.615*t)+[0,.003,-.005],.004,seam,42)
        tube(lambda t:vent((sign+1)/2,t),.005,seam,10)
    tube(lambda t:shell(0,-.57-.43*t)+[0,.003,-.004],.004,seam)
    save('bivouac')


def stone():
    from scans import boulder
    scene.add_geometry(boulder())
    save('granite')


def fir():
    bark = material([137,109,84],maps('bark')[0])
    bark.normalTexture=maps('bark')[1]
    branches = material([101,76,51])
    tube(lambda t:[.07*sin(5*t),6.4*t,.04*t],lambda t:.127*(1-t)**1.25+.008,bark,24,14)
    img = Image.new('RGBA',(768,384))
    draw = ImageDraw.Draw(img)
    def twig(x,y,a,length,depth):
        d = np.array([cos(a),sin(a)])
        end = np.array([x,y])+length*d
        draw.line([(x,y),tuple(end)],(78,66,43,255),[1,3,7][depth])
        for frac in np.linspace(.02,1,[14,11,16][depth]):
            for side in (-1,1):
                p = np.array([x,y])+length*d*frac
                angle = a+side*rng.uniform(.36,1.17)
                if depth:
                    twig(*p,angle,length*(.33 if depth==2 else .43)*(1-.74*frac)*rng.uniform(.68,1.1),depth-1)
                else:
                    q = p+rng.uniform(4,11)*np.array([cos(angle),sin(angle)])
                    k = rng.uniform(.58,1.32)
                    draw.line([tuple(p),tuple(q)],tuple(int(c*k) for c in (79,112,71))+(255,),2)
    twig(2,192,0,745,2)
    needles = material([255]*3,img.quantize(colors=48).convert('RGBA'),True)
    for i in range(30):
        h = .84+i*.187
        for j in range(8):
            a = (j+rng.random()*.55)*pi/4+i*2.4
            length = (1-h/6.55)**.76*rng.uniform(.91,1.87)
            base = h+rng.uniform(-.135,.135)
            slope = rng.uniform(-.72,-.16)+.53*h/6.4
            tube(lambda t:[.07*sin(5*base/6.4)+length*t*cos(a),base+length*t*(slope+.21*t**3),.04*base/6.4+length*t*sin(a)],lambda t:.018*(1-t)+.002,branches,4,4)
            for angle in [rng.uniform(-.5,.5),rng.uniform(1.1,2.)]:
                def branch(u,v):
                    w = (v-.5)*length*.47
                    r = u*length
                    return (.07*sin(5*base/6.4)+r*cos(a)-w*sin(a)*cos(angle),
                            base+r*(slope+.21*u**3)+w*sin(angle),
                            .04*base/6.4+r*sin(a)+w*cos(a)*cos(angle))
                grid(branch,5,1,needles)
    save('sapin')


if __name__ == '__main__':
    tent()
    stone()
    fir()
