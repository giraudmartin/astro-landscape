"""Download CC0 source assets only during offline preparation."""
from pathlib import Path
import json
from urllib.request import Request, urlopen
from urllib.parse import urlparse

cache = Path(__file__).resolve().parents[2]/'artifacts'/'objets'/'sources'
textures = {'wood':'rough_wood','bark':'pine_bark','masonry':'old_stone_wall_02',
            'slate':'roof_slates_02','cloth':'denim_fabric_03'}
scans = ['boulder_01','rock_07','stone_01']


def read(url):
    assert urlparse(url).hostname in ['api.polyhaven.com','dl.polyhaven.org','raw.githubusercontent.com']
    with urlopen(Request(url,headers={'User-Agent':'Sphere3D-local-asset-study/1.0'}),timeout=45) as r:
        return r.read()


def download(name):
    folder=cache/name
    folder.mkdir(exist_ok=True,parents=True)
    spec=json.loads(read('https://api.polyhaven.com/files/'+name))
    if name=='kloppenheim_06':
        files={'environment.jpg':spec['tonemapped']}
    elif name in scans:
        model=spec['gltf']['1k']['gltf']
        files={name+'.gltf':model,**model['include']}
    else:
        files={key+'.jpg':spec[key]['1k']['jpg'] for key in ('Diffuse','nor_gl','arm')}
    for file,meta in files.items():
        dest=(folder/file).resolve()
        assert dest.is_relative_to(folder)
        if dest.exists() and dest.stat().st_size==meta['size']:
            continue
        dest.parent.mkdir(exist_ok=True,parents=True)
        data=read(meta['url'])
        assert len(data)==meta['size'],file
        dest.write_bytes(data)
    print(name,flush=True)


def makehuman():
    base='https://raw.githubusercontent.com/makehumancommunity/makehuman/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data/'
    cache.mkdir(exist_ok=True,parents=True)
    for path in ['3dobjs/base.obj','targets/macrodetails/caucasian-male-young.target']:
        (cache/Path(path).name).write_bytes(read(base+path))


if __name__=='__main__':
    makehuman()
    for name in scans+list(textures.values())+['kloppenheim_06']:
        download(name)
    from PIL import Image
    with Image.open(cache/'kloppenheim_06'/'environment.jpg') as image:
        image.thumbnail((1024,512), Image.Resampling.LANCZOS)
        image.save(Path(__file__).with_name('environment.jpg'),quality=88,optimize=True)
