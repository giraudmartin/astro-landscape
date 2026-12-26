"""Run with Blender -b original.blend --disable-autoexec -P scripts/prepare-human.py
then node scripts/pack-humans.mjs. Never save changes to the source file.
"""
import bpy, bmesh, json, math
from pathlib import Path
from mathutils import Matrix, Vector
import numpy as np

out = Path('artifacts/human')
out.mkdir(parents=True, exist_ok=True)
obj = bpy.data.objects['Male_Doll']
bones = bpy.data.objects['Male-Doll-Rig'].data.bones
# The separate facial shells (including teeth and eyes) are wholly above the neck.
bm = bmesh.new()
bm.from_mesh(obj.data)
remaining = set(bm.verts)
discard = []
while remaining:
    shell = [remaining.pop()]
    for v in shell:
        for edge in v.link_edges:
            w = edge.other_vert(v)
            if w in remaining:
                remaining.remove(w)
                shell.append(w)
    if min(v.co.z for v in shell) > 1.6:
        discard.extend(shell)
bmesh.ops.delete(bm, geom=discard, context='VERTS')
bm.to_mesh(obj.data)
bm.free()
for mod in obj.modifiers:
    if mod.type == 'ARMATURE':
        mod.show_viewport = False
    if mod.type == 'SUBSURF':
        mod.levels = 2
bpy.context.view_layer.update()
mesh = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
positions = np.array([v.co[:] for v in mesh.vertices])
triangles = [t.vertices[:] for t in mesh.loop_triangles]
weights = {}
for v in mesh.vertices:
    for g in v.groups:
        name = obj.vertex_groups[g.group].name
        if g.weight and name in bones and bones[name].use_deform:
            weights.setdefault(name, []).append((v.index, g.weight))
# Tapered smooth cranium, independent of the face rig.
head = []
rings, segments = 32, 48
base = len(positions)
for i in range(rings+1):
    a = math.pi*(i/rings-.5)
    r = math.cos(a)*(.95+.13*math.sin(a))
    for j in range(segments):
        h = j*math.tau/segments
        head.append((.095*r*math.cos(h), .01+.123*r*math.sin(h), 1.751+.146*math.sin(a)))
        if i:
            x = base+(i-1)*segments+j
            y = base+(i-1)*segments+(j+1)%segments
            if i>1: triangles.append((x,y,x+segments))
            if i<rings: triangles.append((y,y+segments,x+segments))
np.array(triangles,dtype='<u4').tofile(out/'indices.bin')

def rotation(axis, angle, pivot):
    t = Matrix.Translation(pivot)
    return t @ Matrix.Rotation(math.radians(angle),4,axis) @ t.inverted()

def joint(name):
    return bones['DEF-'+name].head_local

def reach(parent, start, middle, end, target, pole):
    """Solve two bone IK in the bend plane without stretching either segment."""
    a,b,c = (parent @ p for p in (start,middle,end))
    axis = (target-a).normalized()
    length = (target-a).length
    upper,lower = (b-a).length,(c-b).length
    assert abs(upper-lower)<length<upper+lower, (length,upper+lower)
    along = (upper**2-lower**2+length**2)/(2*length)
    side = (pole-axis*pole.dot(axis)).normalized()
    hinge = a+axis*along+side*math.sqrt(upper**2-along**2)
    def align(origin,src,dst):
        t = Matrix.Translation(origin)
        return t @ src.rotation_difference(dst).to_matrix().to_4x4() @ t.inverted()
    first = align(a,b-a,hinge-a) @ parent
    second = align(hinge,first @ end-hinge,target-hinge) @ first
    return first,second

# FK in armature space. Each transform maps bind coordinates to the posed frame.
# Constants are degrees. Positive pitch raises the gaze, legs flex toward -Y.
presets = dict(standing=(0,0,1), stargazing=(38,5,5), victory=(21,3,9),
               pointing=(36,3,6), sitting=(25,-7,4), summit=(14,2,13),
               photographer=(-14,-6,3),adjusting=(-24,-17,4))
convert = Matrix.Rotation(-math.pi/2,4,'X')
for pose,(pitch,bend,spread) in presets.items():
    seat = pose=='sitting'
    photo = pose in ('photographer','adjusting')
    adjusting = pose=='adjusting'
    camera = Vector((0,-.594,1.38) if adjusting else (0,-.565,1.56))
    torso = rotation('X',-bend,joint('spine.001'))
    neck = torso @ rotation('X',-(pitch-bend)*.42,joint('spine.004'))
    skull = neck @ rotation('X',-(pitch-bend)*.58,joint('spine.005'))
    transforms = {'spine':Matrix.Identity(4),'spine.001':torso,'spine.002':torso,
                  'spine.003':torso,'spine.004':neck,'spine.005':skull,'spine.006':skull}
    sockets = {}
    def socket(name,m,p):
        sockets[name] = convert @ m @ Matrix.Translation(p) @ convert.inverted()
    socket('head', skull,(0,.01,1.751))
    if photo: socket('camera',Matrix.Identity(4),camera)
    socket('back',torso,(0,.151,1.43))
    socket('chest',torso,(0,-.116,1.43))
    for s,side in [(1,'.L'),(-1,'.R')]:
        def pivot(part): return joint(part+side)
        def rot(part,axis,angle): return rotation(axis,angle,pivot(part))
        def setbone(part,m):
            transforms[part+side] = transforms[part+side+'.001'] = m
        setbone('pelvis',Matrix.Identity(4))
        setbone('breast',torso)
        thigh = rot('thigh','Y',-s*spread) @ rot('thigh','X',(-88 if s==1 else -83) if seat else -2)
        shin = thigh @ rot('shin','X',(94 if s==1 else 76) if seat else 2)
        foot = shin @ rot('foot','Y',s*spread) @ rot('foot','X',(-6 if s==1 else 7) if seat else 0)
        if photo:
            ankle = pivot('foot').copy()
            ankle.x += s*(.046 if adjusting else .024)
            ankle.y += (-.19 if s==1 else .275) if adjusting else -.083*s
            ankle.z += .06 if adjusting else .013
            thigh,shin = reach(Matrix.Identity(4),pivot('thigh'),pivot('shin'),pivot('foot'),
                               ankle,Vector((s*.22,-1,0)))
            foot = Matrix.Translation(ankle-pivot('foot'))
        for part,m in [('thigh',thigh),('shin',shin),('foot',foot),('toe',foot)]: setbone(part,m)
        point = pose=='pointing' and s==-1
        high = pose=='victory'
        lift,open_arm,forward,elbow = (0,-8,-4,-10)
        if pose=='summit': lift,open_arm,forward,elbow = (2,4,0,-8)
        if high: lift,open_arm,forward,elbow = (16,108,-5,-5)
        if point: lift,open_arm,forward,elbow = (12,-9,-124,-12)
        if seat: lift,open_arm,forward,elbow = (0,-14,-32,-29)
        shoulder = torso @ rot('shoulder','Y',-s*lift)
        arm = shoulder @ rot('upper_arm','Y',-s*open_arm) @ rot('upper_arm','X',forward)
        fore = arm @ rot('forearm','X',elbow)
        wrist = fore @ rot('hand','Y',s*(-14 if high else 6))
        grip = photo and (s==-1 or adjusting)
        if grip:
            target = camera+Vector((-.093,.116,-.024) if s==-1 else (.059,.096,-.168))
            arm,fore = reach(shoulder,pivot('upper_arm'),pivot('forearm'),pivot('hand'),
                             target,Vector((s*.46,.25,-1)))
            # Orient palm along the body grip or around the ball head knob.
            hand = pivot('hand')
            wrist = Matrix.Translation(target) @ Matrix.Rotation(math.radians(-88),4,'X') @ Matrix.Translation(-hand)
        elif photo:
            arm = shoulder @ rot('upper_arm','Y',s*6) @ rot('upper_arm','X',-13)
            fore = arm @ rot('forearm','X',-13)
            wrist = fore
        setbone('shoulder',shoulder)
        setbone('upper_arm',arm)
        setbone('forearm',fore)
        setbone('hand',wrist)
        socket('handLeft' if s==1 else 'handRight',wrist,pivot('hand'))
        for i in range(1,5): setbone('palm.%02d'%i,wrist)
        for finger in ['f_index','f_middle','f_ring','f_pinky','thumb']:
            angles = (4,5,2)
            if grip:
                angles = (12,25,18) if finger!='thumb' else (-10,7,5)
            if point:
                angles = (-11,-6,-10) if finger=='f_index' else (48,63,29)
                if finger=='thumb': angles = (20,13,9)
            f = wrist
            for i,angle in enumerate(angles,1):
                part = finger+'.%02d'%i
                f = f @ rot(part,'Y',s*angle)
                if point and finger=='thumb': f = f @ rot(part,'X',14)
                setbone(part,f)
    # Linear blend skinning using only the actual deform groups after subdivision.
    result = np.zeros_like(positions)
    total = np.zeros(len(positions))
    for name,pairs in weights.items():
        m = np.array(transforms.get(name[4:],skull))
        idx,w = np.array(pairs).T
        idx = idx.astype(int)
        result[idx] += (positions[idx] @ m[:3,:3].T + m[:3,3])*w[:,None]
        total[idx] += w
    assert total.min()>0
    result /= total[:,None]
    h = np.array(skull)
    vertices = np.vstack([result,np.array(head)@h[:3,:3].T+h[:3,3]]) @ np.array(convert)[:3,:3].T
    if pose=='standing': scale = 1.75/np.ptp(vertices[:,1])
    offset = vertices[:,1].min()
    vertices[:,1] -= offset
    vertices *= scale
    vertices.astype('<f4').tofile(out/(pose+'.bin'))
    data = {}
    for key,m in sockets.items():
        m.translation = (m.translation-Vector((0,offset,0)))*scale
        data[key] = [round(x,6) for col in m.col for x in col]
    data['seat'] = round((.88-offset)*scale,5)
    (out/(pose+'.json')).write_text(json.dumps(data))
    print(pose,vertices.min(0),vertices.max(0))
