"""Build the diffuse naked-eye layer from NASA's original 32K panorama."""
import argparse
from pathlib import Path

import Imath
import numpy as np
import OpenEXR
from scipy.ndimage import gaussian_filter1d

from build_milkyway_tiles_from_exr import write_exr_half_zip

ROOT = Path(__file__).resolve().parents[1]


def reduce_source(path):
    # Read scanline strips so a 32K float RGB allocation is never needed.
    f = OpenEXR.InputFile(str(path))
    try:
        box = f.header()['dataWindow']
        if (box.min.x, box.min.y, box.max.x, box.max.y) != (0, 0, 32767, 16383):
            raise ValueError('Expected original 32768 x 16384 NASA panorama')
        sky = np.empty((1024, 2048, 3), np.float32)
        for y in range(0, 16384, 128):
            channels = f.channels(['R', 'G', 'B'], Imath.PixelType(Imath.PixelType.FLOAT), y, y+127)
            rgb = [np.frombuffer(c, np.float32).reshape(8, 16, 2048, 16) for c in channels]
            # Reject the same bright pixels in every channel to preserve hue.
            luma = sum(k * c for c, k in zip(rgb, (.15, .65, .20)))
            blocks = luma.transpose(0, 2, 1, 3).reshape(8, 2048, 256)
            cutoff = np.partition(blocks, 247, axis=-1)[:, :, 247]
            keep = luma <= cutoff[:, None, :, None]
            for i, channel in enumerate(rgb):
                sky[y//16:y//16+8, :, i] = channel.mean(axis=(1, 3), where=keep)
        return np.maximum(sky, 0)
    finally:
        f.close()


# Angular smoothing in degrees, shoulder contrast and output tile width.
PROFILES = {'A': (0.10, 1.15, 1024), 'B': (0.88, 0.9, 512), 'C': (1.7, 0.65, 512)}


def generate(base, profile, dest):
    degrees, contrast, size = PROFILES[profile]
    sigma = degrees * base.shape[0] / 180
    # Longitude wraps. Increase the horizontal footprint at high declination.
    sky = base.copy()
    for i, row in enumerate(sky):
        scale = np.sin(np.pi * (i + .5) / len(sky))
        row[:] = gaussian_filter1d(row, sigma / max(.05, scale), axis=0, mode='wrap')
    sky = gaussian_filter1d(sky, sigma, axis=0, mode='reflect')
    # Compress bright knots without losing the major dust lanes.
    sky = contrast * .014 * np.log1p(sky / .014)
    if size == 512:
        sky = sky.reshape(512, 2, 1024, 2, 3).mean(axis=(1, 3))
    for x, tile in enumerate(np.hsplit(sky, 2)):
        write_exr_half_zip(dest/'z0'/f'{x}_0.exr', tile)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--compare', action='store_true', help='Write all variants to artifacts only')
    args = parser.parse_args()
    base = reduce_source(args.source)
    if args.compare:
        for name in PROFILES:
            generate(base, name, ROOT/'artifacts/eye'/name)
    else:
        generate(base, 'A', ROOT/'public/sky/tiles/milkyway-eye')
