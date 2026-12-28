"""Model the palms, webbing and articulated fingers in millimetres."""
import subprocess
from pathlib import Path

import numpy as np
from skimage.measure import marching_cubes
import generate as g


def simplify(vertices, faces, triangles):
    # Decimate after blending the digits into a single continuous surface.
    code = """
        import { MeshoptSimplifier as opt } from 'meshoptimizer'
        import { readFileSync } from 'node:fs'
        await opt.ready
        const bytes = readFileSync(0)
        const n = Number(process.argv[1])
        const v = new Float32Array(bytes.buffer, bytes.byteOffset, n)
        const f = new Uint32Array(bytes.buffer, bytes.byteOffset+n*4, bytes.length/4-n)
        const [out] = opt.simplify(f, v, 3, 3*Number(process.argv[2]), .008)
        process.stdout.write(Buffer.from(out.buffer, out.byteOffset, out.byteLength))
    """
    result = subprocess.run(
        ['node', '--input-type=module', '-e', code, str(vertices.size), str(triangles)],
        input=vertices.astype('<f4').tobytes()+faces.astype('<u4').tobytes(),
        cwd=Path(__file__).parent, stdout=subprocess.PIPE, check=True)
    return np.frombuffer(result.stdout, dtype='<u4').reshape(-1, 3)


def hand(wrist, direction, raised, skin):
    step = 2
    origin = np.array([-90, -44, -90])
    xyz = np.mgrid[-90:80:2, -44:218:2, -90:52:2].astype('f')
    field = np.full(xyz.shape[1:], 500, dtype='f')

    def blend(distance, k):
        nonlocal field
        field = np.minimum(field, distance) - np.maximum(0, k-abs(distance-field))**2/(4*k)

    def pad(center, radii, k):
        q = sum(((p-c)/r)**2 for p,c,r in zip(xyz, center, radii))
        blend((np.sqrt(q)-1)*min(radii), k)

    def digit(points):
        for i,(start,end) in enumerate(zip(points,points[1:])):
            a,b = np.array(start),np.array(end)
            d = b-a
            t = np.clip(sum((p-c)*v for p,c,v in zip(xyz,a,d))/np.dot(d[:3],d[:3]),0,1)
            r = a[3]+t*d[3]
            distance = np.sqrt(sum((p-c-t*v)**2 for p,c,v in zip(xyz,a,d)))-r
            blend(distance, 4 if i==0 else 1.4)

    pad((0,5,0),(29,38,19),9)
    pad((0,55,0),(39,57,17),10)
    pad((-2,83,1),(41,24,15),8)
    pad((-18,45,-10),(21,34,14),7)
    if raised:
        # Index on the thumb edge, angled away from the curled fingers.
        digit([(-24,74,3,12),(-29,101,4,10),(-35,140,5,9),(-38,162,4,8),(-40,181,2,7.4)])
        digit([(-23,37,-5,15),(-40,55,-12,13),(-57,73,-15,10.5),(-66,92,-14,8.7)])
        for x,y,r in [(-8,100,10),(11,96,9.4),(28,87,8.1)]:
            digit([(x,75,1,r+2),(x,y,3,r),(x+1,y+18-x*.17,-7,r-.3),
                   (x+2,y+29-x*.3,-20,r-.5),(x,y+24-x*.32,-36+x*.14,r-1),
                   (x-2,y+16-x*.33,-42+x*.16,r-1.4),(x-4,y-x*.31,-39+x*.19,r-1.9)])
    else:
        digit([(-19,38,-8,15),(-36,60,-14,12),(-45,84,-20,10),(-45,105,-28,8)])
        for x,y,r in [(-28,96,9.4),(-9,100,10),(11,96,9.2),(29,87,8)]:
            digit([(x,74,1,r+2),(x,y,3,r),(x*1.04,y+35,-9-x*.25,r-.9),
                   (x*1.05,y+52,-26-x*.38,r-1.8),(x,y+60,-43-x*.48,r-2.5)])

    vertices, faces, normals, _ = marching_cubes(field, 0, gradient_direction='ascent')
    vertices = origin+vertices*step
    faces = simplify(vertices,faces,1850 if raised else 1150)
    y = direction/np.linalg.norm(direction)
    x = np.cross(y, [0,0,1] if raised else [-1,0,0])
    x /= np.linalg.norm(x)
    basis = np.column_stack((x,y,np.cross(x,y)))
    # The sculpt is right-handed. The raised arm is the hiker's left:
    # mirror the palm in wrist space, keeping the thumb on the upper edge.
    if raised:
        basis[:,2] *= -1
    basis = basis @ g.tm.transformations.rotation_matrix(-.35 if raised else .22,[0,1,0])[:3,:3]
    assert (np.linalg.det(basis) < 0) == raised
    ids, index = np.unique(faces.ravel(), return_inverse=True)
    mesh = g.tm.Trimesh(wrist+vertices[ids] @ basis.T*.001, index.reshape(-1,3), process=False)
    if mesh.volume < 0:
        mesh.invert()
    mesh.vertex_normals = -normals[ids] @ basis.T
    mesh.visual = g.tm.visual.TextureVisuals(uv=np.zeros((len(ids),2)),material=skin)
    g.scene.add_geometry(mesh)
