"""Sphere outdoor studies. Coordinates are in metres, +Y up, +Z front."""
import numpy as np
from numpy import sin, cos, pi, array as V
from scipy.interpolate import CubicSpline
import generate as g
from hands import hand

rng = np.random.default_rng(2026)
both = (-1, 1)


def mat(color, grain=None, name=None):
    texture,relief = g.maps(grain) if grain else (None,None)
    m = g.material(list(bytes.fromhex(color)), texture)
    m.normalTexture = relief
    if grain=='wood':
        m.roughnessFactor=.69
    m.name = name or color
    return m


wood, darkwood, stone = mat('b98355','wood'), mat('765038','wood'), mat('aca499','rock')
iron, steel, snow, rubber = map(mat,['343638','949699','e3dfd2','191b1d'])
glass, lamp, red = mat('182932',name='window'), mat('fff1cf',name='lamp'), mat('ac3927',name='red')
glass.roughnessFactor = .15
steel.roughnessFactor = .28
steel.metallicFactor = .46


def add(mesh,m):
    # Per-face UV projection for hard edges.
    mesh = mesh.copy()
    mesh.unmerge_vertices()
    p = mesh.vertices
    uv = np.c_[p[:,0]+p[:,2],p[:,1]+.4*p[:,2]]
    mesh.visual = g.tm.visual.TextureVisuals(uv=uv,material=m)
    g.scene.add_geometry(mesh)


def box(p,d,m,rot=0,axis=(0,0,1),bevel=0):
    # Local planar UVs follow the long axis of each board before rotation.
    half = V(d)*.5
    R = g.tm.transformations.rotation_matrix(rot,axis)[:3,:3]
    if not bevel and (m in (wood,darkwood) and max(d)>.5 and min(d)>.025):
        bevel = min(.008,min(d)*.12)
    if not bevel and m in (steel,iron) and min(d)>.07:
        bevel = min(d)*.1
    bevel = min(bevel,min(d)*.4)
    if not bevel:
        mesh=g.tm.creation.box(d)
        mesh.unmerge_vertices()
        pos=mesh.vertices.copy()
        norms=mesh.vertex_normals.copy()
    else:
        # Rounded edges with explicit face normals and a shared corner fan.
        pos=[]; norms=[]; faces=[]
        for i in range(3):
            for sign in both:
                j,k=(i+1)%3,(i+2)%3
                if sign<0:j,k=k,j
                first=len(pos)
                for a,b in [(-1,-1),(1,-1),(1,1),(-1,1)]:
                    v=np.zeros(3)
                    v[i]=sign*half[i]
                    v[j]=a*(half[j]-bevel)
                    v[k]=b*(half[k]-bevel)
                    pos.append(v)
                    norms.append(np.eye(3)[i]*sign)
                faces.extend([[first,first+1,first+2],[first,first+2,first+3]])
        pos=V(pos)
        norms=V(norms)
        from scipy.spatial import ConvexHull
        for indices in ConvexHull(pos).simplices:
            if len(set(indices//4))==1:continue
            u,v,w=pos[indices]
            if np.dot(np.cross(v-u,w-u),u)<0:indices=indices[::-1]
            faces.append(indices)
        mesh=g.tm.Trimesh(pos,faces,process=False)
    uv=np.zeros((len(pos),2))
    for i in range(3):
        which=np.abs(norms[:,i])>.9
        j,k=sorted([a for a in range(3) if a!=i],key=lambda a:-d[a])
        if m not in (wood,darkwood) and i!=1:
            j,k=(2 if i==0 else 0),1
        uv[which]=pos[which][:,[j,k]]
    uv += [p[0]+p[2],p[1]+p[0]*.39]
    uv /= [1.32,.48] if m in (wood,darkwood) else [2.4,1.9]
    mesh.vertices=pos@R.T+V(p)
    mesh.vertex_normals=norms@R.T
    mesh.visual=g.tm.visual.TextureVisuals(uv=uv,material=m)
    g.scene.add_geometry(mesh)


def rod(a,b,r,m,n=10):
    add(g.tm.creation.cylinder(r,segment=[a,b],sections=n),m)


def line(a,b,r,m,n=8):
    g.tube(lambda t:V(a)*(1-t)+V(b)*t,r,m,1,n)


def loft(rows,m,n=24,power=1,wrinkle=0):
    # Sections are y, half-width, half-depth, centre X, centre Z.
    y,w,d,x,z = V(rows).T[:,:,None]
    def shape(u,v):
        def sp(a):
            return np.sign(a)*abs(a)**power
        r = 1+wrinkle*sin(6*pi*u+42*v)*sin(11*pi*v)
        return x+w*r*sp(cos(2*pi*u)),y,z-d*r*sp(sin(2*pi*u))
    g.grid(shape,n,len(rows)-1,m)


def oval(p,d,m,n=16):
    x,y,z=p
    a,b,c=d
    loft([(y+b*sin(t),a*cos(t),c*cos(t),x,z) for t in np.linspace(-pi/2,pi/2,11)],m,n)


def nature():
    bark = mat('948070','bark')
    twig = mat('655343')
    def branch(origin,vec,r,depth):
        length=np.linalg.norm(vec)
        pts=[origin]
        for j in range(6):
            pts.append(pts[-1]+vec/6+rng.normal(0,length*.037,3))
        spline=CubicSpline(np.linspace(0,1,7),pts)
        g.tube(spline,lambda t:r*(1.15-.99*t)*(1+.08*cos(t*22)),bark if depth else twig,14 if depth else 5,6 if depth<2 else 14)
        if depth:
            for j in range(3 if depth<3 else 9):
                a=j*2.4+rng.random()
                t=.23+.74*(j+rng.random()*.55)/(3 if depth<3 else 9)
                direction=V([cos(a),rng.uniform(-.45,1.1),sin(a)])*.39+vec/length*.21
                branch(spline(t),direction*length*(1.22-.66*t),r*(.52-.26*t),depth-1)
    branch(V([0.,0.,0.]),V([.18,5.,-.2]),.31,3)
    for i in range(9):
        a=i*2.4
        g.tube(lambda t:[cos(a)*t,.38*(1-t)**3,sin(a)*t],lambda t:.19*(1-t)+.014,bark,8,8)
    g.save('arbre-mort')

    green=mat('668450','cactus')
    def stem(points,r):
        path=CubicSpline(np.linspace(0,1,len(points)),points)
        def surface(u,v):
            t=v*.999
            p=path(t)
            tangent=path(t,1)
            tangent/=np.linalg.norm(tangent,axis=-1,keepdims=True)
            b=np.cross(tangent,[0,0,1])
            b/=np.linalg.norm(b,axis=-1,keepdims=True)
            c=np.cross(b,tangent)
            a=u*2*pi
            rad=r*(1+.085*cos(a*14))*(1-.12*v)*np.sqrt(1-np.maximum(0,(v-.92)/.08)**2)
            return (p+(rad*cos(a))[...,None]*b+(rad*sin(a))[...,None]*c).transpose(2,0,1)
        g.grid(surface,56,20,green)
    stem([[0,0,0],[.04,2,0],[0,4,.06],[.06,5.6,0]],.25)
    for s,h,k,z in [(-1,1.8,4.55,0),(1,2.4,4.9,.05),(-.49,2.8,3.98,.67),(.56,1.42,3.18,-.54)]:
        stem([[0,h,0],[.62*s,h+.12,z*.7],[.81*s,h+.52,z],[.85*s,(h+.55+k)/2,z],[.83*s,k,z]],.163)
    g.save('cactus')

    from scans import cairn
    for mesh in cairn():
        g.scene.add_geometry(mesh)
    g.save('cairn')


def trails():
    for s in both:
        x=s*.682
        for z in both:
            line([x,.03,z*.244],[x,.44,z*.15],.027,iron)
            box([x,.014,z*.244],[.087,.026,.072],iron)
        box([x,.413,0],[.064,.05,.51],iron)
        line([x,.38,-.2],[x,.928,-.342],.027,iron)
        for j in range(5):
            rod([x,.463,j*.105-.21],[x,.47,j*.105-.21],.009,steel)
    for j in range(5):
        box([0,.45,j*.105-.21],[1.84,.032,.094],wood)
    for j in range(3):
        box([0,.598+j*.13,-.224-j*.034],[1.84,.113,.034],wood,-.255,(1,0,0))
    line([-.68,.33,0],[.68,.33,0],.021,iron)
    g.save('banc')

    box([0,1.22,0],[.112,2.44,.112],darkwood)
    box([0,2.45,0],[.14,.033,.14],iron)
    for j,s in enumerate([1,-1,1]):
        y=2.24-.207*j
        box([s*.315,y,.081],[.87,.17,.047],wood)
        tri=g.tm.Trimesh([[.75*s,y-.085,.056],[.885*s,y,.056],[.75*s,y+.085,.056],
                          [.75*s,y-.085,.105],[.885*s,y,.105],[.75*s,y+.085,.105]],
                         [[0,1,2],[3,5,4],[0,3,4],[0,4,1],[1,4,5],[1,5,2]])
        add(tri,wood)
        for dy in [-.043,.043]:
            rod([0,y+dy,.104],[0,y+dy,.115],.012,iron)
        for k,m in enumerate([snow,red]):
            box([s*.679,y+.022-k*.044,.108],[.084,.044,.005],m)
        for k in both:
            box([s*.788,y+k*.023,.109],[.071,.012,.005],snow,-k*s*.68)
    box([0,1.17,.06],[.096,.097,.012],snow)
    box([0,1.17,.069],[.074,.074,.01],red,pi/4)
    g.save('panneau')

    box([0,1.63,0],[.198,3.26,.19],darkwood)
    box([0,2.32,0],[1.97,.19,.186],wood)
    for s in both:
        box([0,2.32,s*.101],[.48,.126,.019],iron)
        box([0,2.32,s*.101],[.126,.48,.019],iron)
        for x,y in [(.181,0),(-.181,0),(0,.18),(0,-.18)]:
            rod([x,2.32+y,0],[x,2.32+y,.12*s],.017,steel)
        line([s*.8,0,s*.65],[0,1.84,0],.007,steel)
    box([0,.18,0],[.255,.36,.25],iron)
    box([0,3.275,0],[.224,.035,.224],steel)
    g.save('croix')


def hiker():
    skin, cap = mat('bd8363'),mat('485360','cloth')
    shell=mat('dc7527','cloth')
    pants=mat('34404b','cloth')
    for s in both:
        x=s*.175
        z=.074*s
        loft([(y,w,d,x,z+offset) for y,w,d,offset in [
            (0,0,0,.043),(.003,.066,.148,.043),(.032,.068,.15,.043),(.046,.065,.148,.043)
        ]],rubber,20,.71)
        loft([(y,w,d,x,z+offset) for y,w,d,offset in [
            (.03,.064,.148,.043),(.068,.063,.14,.039),(.084,.059,.127,.026),
            (.11,.055,.084,-.004),(.175,.056,.067,-.008),(.18,0,0,0)
        ]],darkwood,20,.76)
        for i in range(4):
            line([x-.035,.095+i*.011,z+.117-i*.013],[x+.035,.095+i*.011,z+.117-i*.013],.003,stone)
        loft([(y,w,w*1.17,x*(1-.46*y),z*(1-y)+dz) for y,w,dz in [
            (.12,.058,0),(.145,.069,0),(.167,.06,0),(.19,.064,0),(.24,.057,0),
            (.345,.072,-.01),(.425,.067,.009),(.47,.071,.016),(.49,.068,.022),
            (.52,.073,.019),(.56,.076,.013),(.7,.087,0),(.814,.09,-.017),(.91,.065,0)
        ]],pants,24,.87,.047)
    loft([(y,w,d,0,z) for y,w,d,z in [
        (.796,0,0,0),(.799,.216,.16,-.012),(.817,.222,.16,-.013),(.865,.213,.157,-.014),
        (.924,.214,.151,-.015),(1.01,.188,.128,-.021),(1.04,.195,.133,-.02),
        (1.13,.185,.126,-.016),(1.25,.204,.137,-.012),(1.33,.217,.145,-.009),
        (1.39,.216,.127,-.018),(1.435,.171,.098,-.021),(1.463,.086,.084,-.017)
    ]],shell,32,.78,.024)
    g.tube(CubicSpline([0,.22,.38,.55,.81,1],[[0,.8,.153],[0,.93,.143],[0,1.04,.119],[0,1.15,.117],[0,1.32,.145],[0,1.45,.091]]),.005,iron,18)
    for s in both:
        line([s*.12,.961,.096],[s*.165,1.112,.054],.007,iron)
    # Tailored climbing pack, lid, lower compartment and harness.
    pack = mat('265659','cloth')
    strap = mat('273238')
    def pocket(y,z,w,h,d,m):
        loft([(y+h*sin(t),w*cos(t)**.47,d*cos(t)**.47,0,z)
              for t in np.linspace(-pi/2,pi/2,11)],m,20,.62)
    pocket(1.209,-.217,.174,.298,.117,pack)
    pocket(1.177,-.31,.135,.173,.055,pack)
    pocket(1.421,-.235,.184,.088,.128,strap)
    pocket(.998,-.226,.172,.086,.117,strap)
    # Stitched pocket and compression cord on the rear of the pack.
    for i in range(3):
        y=1.106+i*.058
        for side in both:
            line([side*.079,y,-.365],[-side*.079,y+.058,-.365],.0026,stone,6)
    box([0,1.426,-.364],[.063,.028,.006],pack)
    box([0,1.425,-.368],[.041,.006,.003],stone)
    for side in both:
        path=CubicSpline(np.linspace(0,1,11),[
            [side*.108,.953,-.268],[side*.14,1.2,-.18],[side*.134,1.433,-.11],
            [side*.13,1.464,.018],[side*.127,1.407,.112],[side*.128,1.338,.142],
            [side*.129,1.248,.135],[side*.13,1.12,.112],[side*.162,1.02,.105],
            [side*.214,.971,.016],[side*.167,1,-.114]])
        def webbing(u,v):
            x,y,z=path(v).transpose(2,0,1)
            w=.048*(u-.5)
            return x+side*w,y,z-.32*w+.004*sin(pi*u)
        g.grid(webbing,4,36,strap)
        box([side*.129,1.249,.14],[.054,.051,.021],rubber,bevel=.004)
        box([side*.083,1.213,-.36],[.024,.36,.011],strap)
        box([side*.083,1.319,-.37],[.036,.037,.014],steel)
        pocket_x=side*.16
        line([pocket_x,1.049,-.195],[pocket_x,1.278,-.195],.038,steel,12)
        rod([pocket_x,1.265,-.195],[pocket_x,1.299,-.195],.031,strap)
    box([0,1.248,.142],[.265,.019,.012],strap)
    box([0,1.248,.153],[.047,.031,.013],rubber)
    loft([(.93,.224,.168,0,-.013),(.986,.221,.162,0,-.013)],strap)
    box([0,.956,.162],[.067,.05,.024],rubber)
    oval([0,1.415,-.076],[.153,.103,.101],shell)
    for side in both:
        # Reinforced cargo pockets and zip tabs.
        box([side*.19,.687,-.01],[.039,.137,.129],pants,bevel=.014)
        box([side*.209,.74,-.01],[.014,.042,.137],strap,bevel=.005)
        line([side*.127,1.375,.131],[side*.113,1.252,.144],.003,strap)
        line([side*.113,1.252,.144],[side*.119,1.229,.147],.005,steel)
    loft([(1.43,.068,.07,0,0),(1.503,.076,.08,.011,0),(1.522,.078,.082,.014,0),
          (1.535,.074,.078,.014,0),(1.547,.076,.079,.014,0),(1.564,.068,.065,.016,0)],pants,32,1,.04)
    loft([(1.384,.119,.114,0,0),(1.459,.114,.101,0,0),(1.502,.092,.093,0,0),
          (1.51,.079,.081,0,0)],shell)
    # Incline the head as a unit. The daypack and cap read from behind.
    before=set(g.scene.geometry)
    from portrait import portrait
    g.scene.add_geometry(portrait())
    lenses=mat('203339',name='window')
    lenses.roughnessFactor=.22
    def sp(x):
        return np.sign(x)*abs(x)**.72
    for side in both:
        def lens(u,v):
            x=.036+.032*v*sp(cos(u*2*pi))
            y=.001+.019*v*sp(sin(u*2*pi))+.034*(x-.033)
            return side*x,y,.113-5*x*x-.003*v*v
        g.grid(lens,32,4,lenses)
        g.tube(lambda t:lens(t,1),.0025,strap,32)
        g.tube(CubicSpline([0,.52,.9,1],[[side*.068,.007,.087],[side*.079,.009,.041],
                                          [side*.078,.009,-.002],[side*.076,.002,-.016]]),.0028,strap,10)
    line([-.009,.009,.11],[.009,.009,.11],.003,strap)
    def dome(u,v):
        a=u*2*pi
        r=cos(v*pi/2)**.78
        return .083*r*cos(a),.018+.105*sin(v*pi/2)+.018*r*sin(a),.112*r*sin(a)-.003
    g.grid(lambda u,v:dome(1-u,v),40,14,cap)
    g.tube(lambda t:dome(t,0),.0027,cap,40)
    for i in range(6):
        g.tube(lambda t:dome(i/6,t),.00092,cap,14)
    oval([0,.124,-.003],[.006,.003,.006],cap)
    def brim(u,v):
        x=2*u-1
        return .077*x,.037-.021*x*x-.009*v,.026+(.147-.048*x*x)*v
    g.grid(brim,28,5,cap)
    g.tube(lambda t:brim(t,1),.0022,cap,28)
    g.tube(lambda t:brim(t,.96),.00063,strap,28)
    transform=g.tm.transformations.euler_matrix(-.5,1.1,0)
    transform[:3,3]=[.021,1.588,0]
    for key in set(g.scene.geometry)-before:
        g.scene.geometry[key].apply_transform(transform)
    for s in both:
        pts = [[.142,1.349,0],[.26,1.42,.022],[.436,1.566,.076],[.55,1.689,.11],[.665,1.836,.145]] if s>0 else [
            [-.135,1.352,0],[-.22,1.308,0],[-.272,1.088,-.03],[-.279,.981,.017],[-.283,.835,.068]]
        curve=CubicSpline(np.linspace(0,1,5),pts)
        def sleeve(v):
            return np.interp(v,[0,.12,.19,.48,.56,.9,.935,1],[.064,.083,.086,.067,.072,.052,.046,.032])*(1+.029*sin(58*v))
        g.tube(curve,sleeve,shell,30,16)
        # Gather the shell against a narrower wrist cuff.
        g.tube(lambda t:curve(.935+.084*t),lambda t:.046-.012*t,pants,4,16)
        g.tube(lambda t:curve(1.019+.004*t),lambda t:.034*(1-t),pants,1,16)
        hand(curve(1.007),curve(1,1),s>0,skin)
    # Face the sky, away from the viewer, with the raised arm in profile.
    for mesh in g.scene.geometry.values():
        mesh.apply_transform(g.tm.transformations.rotation_matrix(-2.87,[0,1,0]))
    g.save('observateur')


def wind():
    white=mat('dddeda')
    loft([(0,2.1,2.1,0,0),(74,1.25,1.25,0,0)],white,40)
    for y in [12,34,56]:
        rod([0,y,0],[0,y+.085,0],2.12-.85*y/74,steel,36)
    box([0,1.25,2.085],[1.14,2.5,.09],steel)
    box([0,74.55,-1.65],[3.38,3.2,8.5],white,bevel=.6)
    for side in both:
        for i in range(9):
            box([side*1.692,74.6,-4.75+.155*i],[.046,1.05,.076],steel)
        line([side,76.1,-3],[side,77.45,-3],.038,steel)
        line([side*1.28,77.43,-3],[side*.72,77.43,-3],.04,steel)
    for i in range(4):
        box([0,.125+i*.22,2.88-.2*i],[1.27,.09,.39],steel)
    rod([0,76.16,-4],[0,76.61,-4],.23,red)
    oval([0,74.5,3.12],[1.96,1.96,2.75],white)
    for a in [0,2*pi/3,-2*pi/3]:
        def blade(u,v):
            angle=2*pi*u
            span=1.5+37*v
            chord=np.interp(v,[0,.08,.23,.7,.98,1],[.77,1.08,1.51,.79,.27,.01])
            x=chord*cos(angle)+1.2*v**3
            dz=(.65*(1-v)+.07)*sin(angle)+.35*chord*cos(angle)*(1-v)
            return x*cos(a)-span*sin(a),74.5+span*cos(a)+x*sin(a),3.22+dz+.7*v
        g.grid(lambda u,v:blade(u,.91*v),20,28,white)
        g.grid(lambda u,v:blade(u,.91+v*.046),20,2,mat('ac3927',name='paint'))
        g.grid(lambda u,v:blade(u,.956+.044*v),20,2,white)
    g.save('eolienne')


def buildings(chapel):
    wall=mat('ddd2bc','masonry') if chapel else darkwood
    roof=mat('59616b','slate') if chapel else mat('893d30')
    w,d,h,r=(2.76,4.16,4.2,2.34) if chapel else (5.4,3.65,4.62,2.54)
    def gable(x,y,z,a,b,rise):
        mesh=g.tm.Trimesh([[x+i*a,y+j*rise,z+k*b] for k in both for i,j in [(-1,0),(1,0),(0,1)]],
                         [[0,2,1],[3,4,5],[0,1,4],[0,4,3]])
        add(mesh,wall)
        angle=np.arctan2(rise,a)
        for s in both:
            box([x+s*a*.54,y+rise*.46,z],[np.hypot(a,rise)*1.12,.166,2*b+.87],roof,-s*angle)
            for k in both:
                box([x+s*a*.54,y+rise*.46-.105,z+k*(b+.395)],[np.hypot(a,rise)*1.12,.205,.14],darkwood,-s*angle)
        line([x,y+rise+.094,z-b-.44],[x,y+rise+.094,z+b+.44],.119,roof)
    box([0,h/2,0],[2*w,h,2*d],wall)
    box([0,.364,0],[2*w+.17,.728,2*d+.17],stone)
    gable(0,h,0,w,d,r)
    def window(x,y,z,side=0):
        def panel(dx,dy,dz,a,b,c,m):
            if side:
                box([x+side*dz,y+dy,z+dx],[c,b,a],m)
            else:
                box([x+dx,y+dy,z+dz],[a,b,c],m)
        panel(0,0,.063,1.15,1.43,.156,wood)
        panel(0,0,.151,.958,1.22,.041,glass)
        panel(0,0,.183,.053,1.28,.052,snow)
        panel(0,.15,.183,.97,.059,.052,snow)
        panel(0,-.737,.124,1.37,.096,.295,stone)
        if not chapel:
            for s in both:
                panel(.849*s,0,.085,.49,1.39,.118,roof)
                for k in both:
                    panel(.849*s,.5*k,.15,.47,.059,.04,iron)
    for s in both:
        for z in [-d*.58,0,d*.58]:
            window(s*w,2.075,z,s)
    box([0,1.22,d+.103],[1.73,2.44,.22],stone)
    for j in range(10):
        box([(j-4.5)*.136,1.213,d+.231],[.131,2.12,.104],darkwood if j%3 else wood)
    for s in both:
        for y in [.52,1.895]:
            box([.421*s,y,d+.291],[.516,.066,.044],iron)
        oval([.13*s,1.22,d+.34],[.052,.052,.054],steel)
    box([0,.089,d+.3],[2.12,.178,.782],stone)
    if chapel:
        rod([0,2.38,d],[0,2.38,d+.217],.861,stone,36)
        rod([0,2.38,d+.213],[0,2.38,d+.243],.67,darkwood,36)
        for radius,depth,m in [(.699,.144,stone),(.524,.18,glass)]:
            rod([0,4.57,d],[0,4.57,d+depth],radius,m,40)
        for a in np.arange(4)*pi/4:
            box([0,4.57,d+.2],[1.082,.055,.06],wood,a)
        for s in both:
            box([s*.642,6.807,d-.27],[.33,2.19,.55],wall)
        box([0,7.88,d-.27],[1.62,.29,.55],wall)
        gable(0,8,d-.27,.84,.3,.62)
        loft([(7,.34,.34,0,d-.27),(7.137,.254,.254,0,d-.27),(7.55,.18,.18,0,d-.27),(7.75,0,0,d*0,d-.27)],iron)
        box([0,9,d-.27],[.083,1.06,.083],iron)
        box([0,9.189,d-.27],[.58,.077,.082],iron)
    else:
        for j in range(24):
            y=.81+j*.157
            box([0,y,0],[2*w+.062,.024,2*d+.064],wood)
        for s in both:
            for k in both:
                for y in [1.459,3.645]:
                    window(k*3.239,y,s*d if s>0 else -d-.22)
        window(0,4.21,d)
        box([0,2.624,d+.64],[10.23,.155,1.45],wood)
        box([0,3.6,d+1.301],[10.23,.114,.114],wood)
        for x in np.linspace(-5,5,39):
            box([x,3.101,d+1.297],[.118,.932,.081],wood)
        for s in both:
            box([s*4.841,1.325,d+1.191],[.217,2.65,.217],darkwood)
        box([3.06,5.75,-1.84],[.812,3.62,.837],stone)
        box([3.06,7.627,-1.84],[1,.159,1],iron)
    # Standing seams, ridge flashing and stone base courses.
    for side in both:
        for zi in np.linspace(-d-.36,d+.36,18):
            line([0,h+r+.115,zi],[side*w*1.093,h-r*.093+.115,zi],.024,iron,5)
        for y in [.24,.49]:
            box([0,y,side*(d+.086)],[2*w+.17,.014,.011],darkwood)
    g.save('chapelle' if chapel else 'refuge')


def vehicle(van):
    body=mat('398883' if van else '968567',name='enamel')
    body.roughnessFactor=.29
    body.metallicFactor=.15
    trim=snow if van else body
    tire=.334 if van else .419
    axle=1.301 if van else 1.382
    # Length is X. Rounded sections blend into the belt line and rain gutter.
    def shell(rows,m):
        loft([(y,w,d,x,0) for y,w,d,x in rows],m,56,.19 if van else .105)
    box([0,.42,0],[3.99,.24,1.395],iron)
    shell([(.415,2.067,.78,0),(.49,2.175,.85,0),(.76,2.201,.865,0),
           (1.078,2.19,.864,0),(1.132,2.15,.85,0),(1.132,0,0,0)],body)
    start=1.994 if van else 1.147
    end=-2.094
    top=1.913 if van else 1.934
    inset=.23 if van else .373
    mid=(start+end)/2
    length=(start-end)/2
    shell([(1.08,length+.063,.859,mid),(1.184,length,.848,mid),
           (top-.114,length-inset/2,.779,mid-inset/2),(top,length-inset/2,.77,mid-inset/2)],trim)
    shell([(top-.044,length-inset/2+.065,.805,mid-inset/2),
           (top+.039,length-inset/2+.065,.803,mid-inset/2),
           (top+.121,length-inset/2-.022,.692,mid-inset/2),
           (top+.16,0,0,mid-inset/2)],snow)
    # Radiused window apertures and narrow rubber gaskets. A skewed
    # leading edge follows the windshield instead of leaving a blank pillar.
    def pane(origin,width,height,radius,up,across,skew=0):
        points=[]
        for i in range(4):
            sx,sy=[(1,1),(-1,1),(-1,-1),(1,-1)][i]
            for a in np.linspace(i*pi/2,(i+1)*pi/2,6):
                x=sx*(width/2-radius)+radius*cos(a)
                y=sy*(height/2-radius)+radius*sin(a)
                points.append([x-skew*(y/height+.5)*(x/width+.5),y])
        points=V(points)
        def contour(scale,shift):
            return V(origin)+shift+scale*(points[:,0,None]*V(across)+points[:,1,None]*V(up))
        normal=V(np.cross(across,up))
        if np.dot(normal,origin)<0:normal=-normal
        edge=contour(1,normal*.007)
        inner=contour(.936,normal*.016)
        for outside,inside,finish in [
                (contour(1.025,-normal*.035),edge,trim),
                (edge,inner,rubber),(inner,contour(.924,normal*.017),steel),
                (contour(.924,normal*.017),contour(.001,normal*.018),glass)]:
            indices=np.arange(len(points))
            nxt=(indices+1)%len(points)
            faces=np.vstack([np.c_[indices,nxt,nxt+len(points)],
                             np.c_[indices,nxt+len(points),indices+len(points)]])
            verts=np.vstack([outside,inside])
            if np.dot(np.cross(verts[1]-verts[0],verts[len(points)]-verts[0]),normal)<0:
                faces=faces[:,::-1]
            mesh=g.tm.Trimesh(verts,faces,process=False)
            mesh.visual=g.tm.visual.TextureVisuals(uv=np.zeros((len(verts),2)),material=finish)
            g.scene.add_geometry(mesh)
    amber=mat('db7a1a')
    lens=mat('b7cccf')
    lens.roughnessFactor=.22
    # Sculpted steel sill and front apron.
    box([2.157,.686,0],[.095,.326,1.56],body,bevel=.03)
    for s in both:
        box([0,.565,s*.866],[1.84,.045,.02],steel if van else rubber)
        if van:
            box([0,1.046,s*.868],[4.02,.067,.013],snow)
        else:
            for j in range(4):
                box([1.62+j*.058,1.131,s*.676],[.034,.112,.147],rubber)
        box([0,1.089,s*.861],[4.19,.033,.024],steel if van else iron)
        box([0,.459,s*.885],[1.68,.083,.167],iron)
        for k in both:
            x=k*axle
            z=s*.86
            def wheel(u,v):
                a=u*2*pi
                b=v*2*pi
                r=tire-.087+.087*cos(b)
                return x+r*cos(a),tire+r*sin(a),z+.133*sin(b)
            g.grid(wheel,40,12,rubber)
            def hub(rad,depth,finish):
                rod([x,tire,z],[x,tire,z+depth*s],rad,finish,24)
            hub(tire-.131,.079,iron)
            hub(tire*.543,.112,steel if van else iron)
            hub(tire*.337,.123,snow if van else steel)
            hub(.064,.139,steel if van else iron)
            for a in np.arange(6)*pi/3:
                xx=x+.104*cos(a)
                y=tire+.104*sin(a)
                line([xx,y,z+.12*s],[xx,y,z+.135*s],.014,rubber)
            if not van:
                for a in np.arange(24)*pi/12:
                    box([x+tire*.979*cos(a),tire+tire*.979*sin(a),z],[.047,.062,.243],rubber,a)
            def arch(u,v):
                a=u*pi
                r=tire+.067+.043*v
                return x+r*cos(a),tire+r*sin(a),z+s*(.162-.075*v)
            g.grid(arch,36,2,body if van else iron)
            g.grid(lambda u,v:(arch(u,0)[0],arch(u,0)[1],z+s*.161*v),36,1,rubber)
            # Tire sidewalls, polished rim lip and stamped ventilation holes.
            for rr,depth,m in [(tire*.57,.111,steel),(tire*.75,.132,rubber),(tire*.85,.126,rubber)]:
                g.tube(lambda t:[x+rr*cos(2*pi*t),tire+rr*sin(2*pi*t),z+s*depth],.006,m,32,4)
            for a in np.arange(8)*pi/4:
                xx=x+tire*.452*cos(a)
                yy=tire+tire*.452*sin(a)
                line([xx,yy,z+s*.109],[xx,yy,z+s*.121],.021,rubber,8)
                rod([xx,yy,z+s*.12],[xx,yy,z+s*.121],.021,rubber,8)
        edges=np.linspace(end+.157,start-.062,5 if van else 4)
        for j,(a,b) in enumerate(zip(edges,edges[1:])):
            front=j==len(edges)-2
            pane([(a+b)/2,1.503,s*.831],b-a-.096,.613,.075 if van else .037,
                 [0,1,-s*.104],[1,0,0],inset if front else 0)
            if j==0 or front:
                xx=b-(.34 if not front else inset+.17)
                box([xx,1.503,s*.854],[.022,.558,.018],rubber,-s*.104,(1,0,0))
            box([a,.826,s*.872],[.009,.544,.012],iron)
            if front or j==1:
                box([a+.155,.985,s*.881],[.19,.06,.025],rubber,bevel=.009)
                box([a+.155,.992,s*.905],[.146,.025,.02],steel)
        if van:
            for j in range(8):
                box([-1.908+j*.041,.85,s*.864],[.018,.172,.016],iron,-.12)
        line([start-.401,1.28,s*.805],[start-.319,1.369,s*1.039],.017,iron)
        box([start-.314,1.431,s*1.056],[.097,.197,.133],iron)
        for k in both:
            box([2.191*k,.485,0],[.169,.145,1.819],snow if van else iron,bevel=.039)
            box([2.188*k,.944,s*.651],[.043,.089,.147],red)
        rod([2.122,.796,s*.571],[2.256,.796,s*.571],.151,iron,24)
        rod([2.252,.796,s*.571],[2.265,.796,s*.571],.119,lamp,24)
        box([-2.187,.761,s*.663],[.058,.222,.103],red)
        pane([start-inset*.5+.022,1.495,s*.362],.702,.622,.051,
             [-inset/.635,1,0],[0,0,1])
        line([start+.061,1.19,s*.541],[start+.006,1.347,s*.26],.011,rubber)
        line([start+.026,1.322,s*.079],[start-.009,1.383,s*.52],.012,iron)
        box([2.205,1.012,s*.579],[.042,.065,.149],amber,bevel=.018)
        box([-2.21,.872,s*.672],[.024,.071,.089],amber)
        # Recessed headlamp reflectors and metal surrounds.
        g.tube(lambda t:[2.267,.796+.134*sin(t*2*pi),s*.571+.134*cos(t*2*pi)],.012,steel,28,5)
        for k in range(-2,3):
            yy=.796+k*.036
            half=(.113**2-(k*.036)**2)**.5
            line([2.267,yy,s*.571-half],[2.267,yy,s*.571+half],.003,lens,4)
    pane([end-.016,1.502,0],1.393,.543,.061,[0,1,0],[0,0,1])
    box([2.238,.557,0],[.046,.108,.41],snow)
    if van:
        for i in range(5):
            box([2.215,.744+i*.049,0],[.026,.018,.578],iron)
        for s in both:
            line([2.225,.667,0],[2.178,1.097,s*.697],.018,snow)
            box([2.291,.508,s*.497],[.09,.193,.085],iron,bevel=.027)
        # Luggage rack with timber slats.
        for z in np.linspace(-.65,.65,9):
            box([-.57,2.151,z],[2.558,.038,.12],wood)
        for s in both:
            line([-1.85,2.258,.68*s],[.74,2.258,.68*s],.022,steel)
            for x in [-1.77,-.514,.653]:
                line([x,1.92,.771*s],[x,2.258,.68*s],.019,steel)
    else:
        box([2.218,.809,0],[.04,.421,.822],rubber)
        for s in both:
            line([2.288,.461,s*.43],[2.303,1.041,s*.43],.034,iron)
            line([2.303,1.041,s*.43],[2.303,.984,s*.776],.026,iron)
            line([2.303,.984,s*.776],[2.28,.49,s*.776],.026,iron)
            box([2.304,.55,s*.36],[.14,.161,.122],iron,bevel=.024)
        line([2.303,1.041,-.43],[2.303,1.041,.43],.034,iron)
        line([2.303,.691,-.43],[2.303,.691,.43],.024,iron)
        for j in range(9):
            box([2.231,.809,(j-4)*.085],[.032,.388,.034],steel)
        box([1.619,1.135,0],[1.069,.093,1.61],body,bevel=.031)
        for s in both:
            line([-2,2.189,.726*s],[.721,2.189,.726*s],.041,iron)
            for x in np.linspace(-1.91,.677,6):
                line([x,1.916,.762*s],[x,2.189,.726*s],.023,iron)
        box([-.626,2.294,0],[2.55,.276,1.414],mat('59614a','cloth'),bevel=.091)
        for x in [-1.47,.202]:
            box([x,2.303,0],[.074,.284,1.439],iron)
        for z in np.linspace(-.52,.52,4):
            rod([.602,2.187,z],[.761,2.187,z],.112,iron,20)
            rod([.761,2.187,z],[.78,2.187,z],.086,lamp,20)
        rod([-2.462,1.012,0],[-2.15,1.012,0],.405,rubber,36)
        rod([-2.471,1.012,0],[-2.462,1.012,0],.236,steel,28)
        line([1.44,1,.846],[.937,1.958,.871],.057,iron)
        box([.94,1.98,.875],[.224,.117,.144],rubber,bevel=.035)
    g.save('van' if van else 'expedition')


if __name__ == '__main__':
    nature()
    trails()
    hiker()
    wind()
    buildings(True)
    buildings(False)
    vehicle(True)
    vehicle(False)
