"""Prepare metre-scale derivatives of Poly Haven rocks. Keep original UV islands."""
import numpy as np
import open3d as o3d
import trimesh as tm
from PIL import Image
from sources import cache
from hands import simplify


def scan(name,budget,size):
    source=tm.load_scene(cache/name/(name+'.gltf'),process=False).to_geometry()
    source.merge_vertices(merge_norm=True,merge_tex=False)
    indices,faces=np.unique(simplify(source.vertices,source.faces,budget),return_inverse=True)
    material=source.visual.material
    for attr,n in [('baseColorTexture',size),('normalTexture',size),('metallicRoughnessTexture',size//2)]:
        tex=getattr(material,attr).convert('RGB').resize((n,n),Image.Resampling.LANCZOS)
        setattr(material,attr,tex)
    material.metallicFactor=0.
    material.roughnessFactor=1.
    material.occlusionTexture=material.metallicRoughnessTexture
    return tm.Trimesh(source.vertices[indices],faces.reshape(-1,3),process=False,
                      vertex_normals=source.vertex_normals[indices],
                      visual=tm.visual.TextureVisuals(uv=source.visual.uv[indices],material=material))


def fit(mesh,dimensions,angle):
    mesh.apply_translation(-mesh.bounds.mean(0))
    if mesh.extents[0]<mesh.extents[2]:
        mesh.apply_transform(tm.transformations.rotation_matrix(np.pi/2,[0,1,0]))
    mesh.apply_scale(np.array(dimensions)/mesh.extents)
    mesh.apply_transform(tm.transformations.rotation_matrix(angle,[0,1,0]))
    return mesh


def boulder():
    return fit(scan('boulder_01',13000,768),[1.95,.77,1.39],0)


def cairn():
    stones=[scan(name,2100,384) for name in ('stone_01','rock_07')]
    previous=None
    y=0
    for i,(width,height) in enumerate([(1.14,.38),(.82,.23),(.69,.21),(.56,.18),(.4,.17),(.28,.16),(.16,.15)]):
        base=stones[i%2]
        mesh=fit(base.copy(),[width,height,width*.76],.47*i)
        mesh.visual.material=base.visual.material
        # Seat each stone on the actual upper surface of the previous one.
        mesh.apply_translation([.032*np.sin(i),y+height/2,.016*np.cos(i)])
        if previous is not None:
            # Drop vertically until the closest part of the two scans touches.
            a,b=mesh.bounds
            x,z=np.mgrid[a[0]:b[0]:100j,a[2]:b[2]:100j]
            def sample(obj,origin,direction):
                scene=o3d.t.geometry.RaycastingScene()
                scene.add_triangles(np.ascontiguousarray(obj.vertices,'f'),np.ascontiguousarray(obj.faces,'uint32'))
                rays=np.stack([x,z*0+origin,z,x*0,x*0+direction,x*0],axis=-1)
                return scene.cast_rays(o3d.core.Tensor(rays.astype('f')))['t_hit'].numpy()
            gap=sample(previous,3,-1)+sample(mesh,0,1)-3
            mesh.apply_translation([0,-np.min(gap)-.004,0])
        previous=mesh
        y=mesh.bounds[1,1]
        yield mesh
