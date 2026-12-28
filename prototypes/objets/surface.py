"""Tileable material studies and static hemisphere visibility for Sphere GLBs."""
from functools import lru_cache

import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates, gaussian_filter
import open3d as o3d


@lru_cache(maxsize=None)
def maps(kind):
    from sources import cache,textures
    if kind in textures:
        root=cache/textures[kind]
        n={'cloth':384,'masonry':768,'slate':512,'wood':512,'bark':512}[kind]
        def tile(key):
            im=Image.open(root/(key+'.jpg')).convert('RGB').resize((n,n),Image.Resampling.LANCZOS)
            return np.asarray(im,dtype=float)
        color=tile('Diffuse')
        relief=tile('nor_gl')
        ao=tile('arm')[:,:,0:1]/255
        if kind=='wood':
            color,relief,ao=[np.rot90(a).copy() for a in (color,relief,ao)]
            relief[:,:,:2]=np.stack([255-relief[:,:,1],relief[:,:,0]],axis=-1)
        # Keep the measured variation and tint it with the object's base colour.
        if kind=='cloth':
            color=color.mean(2,keepdims=True).repeat(3,axis=2)
        color=color*({'cloth':223,'wood':183,'bark':176}.get(kind,193)/color.mean())
        color*=.45+.55*ao
        return Image.fromarray(color.clip(5,255).astype('uint8')),Image.fromarray(relief.astype('uint8'))
    n = 384 if kind=='cactus' else 256
    y,x = np.mgrid[:n,:n]/n
    rng = np.random.default_rng(907)
    def noise(h,w=None,warp=0):
        w = w or h
        return map_coordinates(rng.normal(size=(h,w)), [(y+warp)*h,x*w], mode='grid-wrap')
    cloud = noise(6)*.6+noise(17)*.32+noise(41)*.19
    grit = noise(n)
    if kind=='cactus':
        ribs = np.cos(x*14*2*np.pi)
        buds = np.exp(-((x*14+.5)%1-.5)**2*95-((y*52+.5)%1-.5)**2*36)
        height = .7*ribs+buds*2+.09*grit
        value = 187+31*ribs+cloud*18+grit*7+buds*54
    else:
        height = .84*cloud+.41*noise(71)+.31*grit
        value = 192+height*25+grit*9
    return Image.fromarray(value.clip(32,255).astype('uint8')).convert('RGB'), normal(height)


def normal(height):
    h = gaussian_filter(height,.78,mode='wrap')
    dx = np.roll(h,1,1)-np.roll(h,-1,1)
    dy = np.roll(h,-1,0)-np.roll(h,1,0)
    v = np.stack((dx,dy,np.ones_like(h)*1.8),axis=-1)
    v /= np.linalg.norm(v,axis=-1,keepdims=True)
    return Image.fromarray(np.round(127.5*(1+v)).astype('uint8'))


def shade(scene, name):
    """Bake a distance-weighted ambient occlusion term into glTF COLOR_0."""
    casting = o3d.t.geometry.RaycastingScene()
    radius = min(1.7,max(.16,scene.extents[1]*.28))
    for mesh in scene.geometry.values():
        if mesh.visual.material.alphaMode=='MASK':
            continue
        casting.add_triangles(np.ascontiguousarray(mesh.vertices,'f'),
                              np.ascontiguousarray(mesh.faces,np.uint32))
    count = 80
    j = np.arange(count)
    z = 2*(j+.5)/count-1
    r = np.sqrt(1-z*z)
    directions = np.c_[r*np.cos(j*2.399963),r*np.sin(j*2.399963),z].astype('f')
    for mesh in scene.geometry.values():
        v = mesh.vertices.astype('f')
        n = mesh.vertex_normals.astype('f')
        material = mesh.visual.material
        if material.alphaMode=='MASK':
            # Avoid solid rectangular shadows from the foliage cards.
            ao = .45+.45*np.minimum(1,np.linalg.norm(v[:,[0,2]],axis=1)/1.1+v[:,1]*.065)
        else:
            offset = min(.003,radius*.005)
            rays = np.empty((len(v),count,6),dtype='f')
            rays[:,:,:3] = (v+n*offset)[:,None,:]
            rays[:,:,3:] = directions
            distance = casting.cast_rays(o3d.core.Tensor(rays))['t_hit'].numpy()
            weights = np.maximum(0,n@directions.T)
            blocked = np.sum(weights*np.maximum(0,1-distance/radius)**2,axis=1)
            ao = np.clip(1-1.08*blocked/np.maximum(weights.sum(axis=1),.01),.31,1)
            if name in ('bivouac','observateur'):
                ao = np.maximum(.64,ao)
        ao *= 1-.22*np.exp(-np.maximum(v[:,1],0)/(radius*.18))
        rgba = np.full((len(v),4),255,dtype=np.uint8)
        rgba[:,:3] = np.round(255*ao[:,None])
        mesh.visual.vertex_attributes['color'] = rgba
