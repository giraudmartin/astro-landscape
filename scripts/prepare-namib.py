"""Run from the repo with Blender --background --factory-startup --disable-autoexec -P scripts/prepare-namib.py"""
from pathlib import Path
import tempfile
import zipfile
import bpy
import bmesh
import sys

source = Path(sys.argv[sys.argv.index('--')+1]) if '--' in sys.argv else Path.home()/'Downloads/namibian_desert_dry_vegetation_blender.zip'
out = Path.home()/'Sadr3D-Private'/'Namib'
out.mkdir(parents=True,exist_ok=True)
with zipfile.ZipFile(source) as archive, tempfile.TemporaryDirectory() as work:
    for i in [6,1,2,3,4,5]:
        ident = f'namib0{i}'
        prefix = f'namibian_desert_dry_vegetation_blender/DryTree0{i}/'
        def extract(suffix):
            return archive.extract(next(n for n in archive.namelist() if n.startswith(prefix) and n.endswith(suffix)),work)
        bpy.ops.wm.open_mainfile(filepath=extract('.blend'),load_ui=False,use_scripts=False)
        obj, = [o for o in bpy.context.scene.objects if o.type=='MESH']
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
        mesh = obj.data
        low = min(v.co.z for v in mesh.vertices)
        print(ident,low,tuple(obj.dimensions),flush=True)
        # Cut away the pale salt pan captured around each root system.
        cut = low + [0,.38,.07,.17,.41,.26,.34][i]
        bm=bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.bisect_plane(bm,geom=list(bm.verts)+list(bm.edges)+list(bm.faces),
            plane_co=(0,0,cut),plane_no=(0,0,1),clear_inner=True)
        for v in bm.verts:
            v.co.z -= cut + .025
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
        if len(mesh.polygons)>26000:
            mod=obj.modifiers.new('Reduce','DECIMATE')
            mod.ratio=26000/len(mesh.polygons)
            bpy.ops.object.modifier_apply(modifier=mod.name)
        mat=bpy.data.materials.new(ident)
        mat.use_nodes=True
        nodes=mat.node_tree.nodes
        link=mat.node_tree.links.new
        shader=nodes.get('Principled BSDF')
        shader.inputs['Roughness'].default_value=.92
        for kind,res in [('diffuse',2048),('normal',1024)]:
            tex=nodes.new('ShaderNodeTexImage')
            im=bpy.data.images.load(extract('_'+kind+'.png'),check_existing=False)
            tex.image=im
            if kind=='normal':
                im.colorspace_settings.name='Non-Color'
                bump=nodes.new('ShaderNodeNormalMap')
                bump.inputs['Strength'].default_value=.65
                link(tex.outputs[0],bump.inputs['Color'])
                link(bump.outputs[0],shader.inputs['Normal'])
            else:
                link(tex.outputs[0],shader.inputs['Base Color'])
            im.scale(res,res)
            im.filepath_raw=str(Path(work)/(ident+kind+'.png'))
            im.file_format='PNG'
            im.save()
        mesh.materials.clear()
        mesh.materials.append(mat)
        for face in mesh.polygons:
            face.material_index=0
            face.use_smooth=True
        bpy.ops.export_scene.gltf(filepath=str(out/(ident+'.glb')),use_selection=True,export_format='GLB',export_image_format='JPEG',export_jpeg_quality=87)
