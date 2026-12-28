"""Head from MakeHuman CC0 core topology and adult morph, in metres."""
import numpy as np
from PIL import Image
import trimesh as tm
from sources import cache


def portrait():
    lines=(cache/'base.obj').read_text().split('g helper-tights')[0].splitlines()
    v=np.array([l.split()[1:] for l in lines if l.startswith('v ')],float)
    t=np.loadtxt(cache/'caucasian-male-young.target')
    v[t[:,0].astype(int)]+=t[:,1:]
    f=np.array([[int(a.split('/')[0])-1 for a in l.split()[1:]] for l in lines if l.startswith('f ')])
    f=f[np.min(v[f,1],axis=1)>6.93]
    ids,faces=np.unique(f,return_inverse=True)
    pos=(v[ids]-[0,8.22,.55])*.1
    # Tuck the cut neck edge inside the jacket collar.
    neck=np.clip((-.094-pos[:,1])/.029,0,1)*np.clip((.056-pos[:,2])/.025,0,1)
    pos[:,1]+=neck*.008
    pos[:,0]*=1-.32*neck
    pos[:,2]*=1-.42*neck
    # Parametrize a wraparound stubble mask, with a seam behind the head.
    angles=np.arctan2(pos[:,0],pos[:,2])/(2*np.pi)+.5
    uv=np.c_[angles,(pos[:,1]+.14)/.28]
    faces=faces.reshape(-1,4)
    wrap=np.ptp(angles[faces],axis=1)>.5
    for i in np.unique(faces[wrap]):
        if angles[i]<.5:
            faces[wrap[:,None]&(faces==i)]=len(pos)
            pos=np.vstack((pos,pos[i]))
            uv=np.vstack((uv,uv[i]+[1,0]))
    y,a=np.mgrid[.14:-.14:256j,-np.pi:np.pi:512j]
    a=np.abs(a)
    rng=np.random.default_rng(42)
    noise=rng.standard_normal(y.shape)
    skin=np.array([189,131,99])*(1+noise[:,:,None]*.036)
    edge=-.063+.028*np.exp(-(a/.245)**2)+.052*np.clip(a/1.26,0,1)**3
    beard=np.minimum.reduce([edge-y, .011*(1.34-a), y+.13])
    hair=np.minimum(y+.041+.042*(a-1.6),.04*(a-1.68))
    coverage=np.maximum(beard,hair)
    mask=np.clip(.5+coverage*129+noise*.115,0,1)
    lip=np.exp(-((y+.065)/.007)**2-(a/.205)**4)
    mask*=1-lip
    color=skin*(1-mask[:,:,None])+np.array([61,44,36])*(1+.32*noise[:,:,None])*mask[:,:,None]
    color-=lip[:,:,None]*[28,54,31]
    texture=Image.fromarray(color.clip(5,255).astype('uint8'))
    mat=tm.visual.material.PBRMaterial(name='portrait',baseColorTexture=texture,
                                     metallicFactor=0.,roughnessFactor=.72)
    return tm.Trimesh(pos,faces,process=False,visual=tm.visual.TextureVisuals(uv=uv,material=mat))
