"""Reproject the two outer Z4 rows into orthographic polar disks.

Run after build_milkyway_tiles_from_exr.py. The source stays linear HDR.
Each disk spans the same 11.25 degree radius as one Z4 tile row.
"""
import numpy as np
from build_milkyway_tiles_from_exr import (
    DEFAULT_OUT, TILE_SIZE, load_exr_rgb, write_exr_half_zip,
)


def shrink_axis(image, axis):
    """Area average four linear HDR samples into three equal-width pixels."""
    a, b, c, d = (np.moveaxis(image, axis, 0)[i::4] for i in range(4))
    result = np.empty((len(a)*3, *a.shape[1:]), dtype=image.dtype)
    result[0::3] = .75*a + .25*b
    result[1::3] = .5*(b+c)
    result[2::3] = .25*c + .75*d
    return np.moveaxis(result, 0, axis)


def build(name, row):
    n = TILE_SIZE
    src = np.concatenate([load_exr_rgb(DEFAULT_OUT / 'z4' / f'{i}_{row}.exr')
                          for i in range(32)], axis=1)
    if row:
        src = src[::-1]
    # One disk texel spans many source longitudes near the axis. Integrate
    # that footprint, wrapping at the RA seam, instead of picking one column.
    prefix = np.zeros((n, 32*n+1, 3), dtype=np.float64)
    np.cumsum(src, axis=1, out=prefix[:, 1:])
    out = np.zeros((2*n, 2*n, 3), dtype=np.float32)
    limit = np.pi/16
    step = np.sin(limit)/n
    axis = (np.arange(2*n) + .5 - n)*step
    for start in range(0, 2*n, 32):
        x, z = np.meshgrid(axis, -axis[start:start+32])
        r = np.hypot(x, z)
        u = (-np.arctan2(z, -x) / (2*np.pi) % 1) * src.shape[1]
        v = np.clip(np.arcsin(r)*n/limit - .5, 0, n-1)
        width = step * src.shape[1] / (2*np.pi*r)
        def integral(y, column):
            wraps, c = np.divmod(column, src.shape[1])
            i = c.astype(int)
            return (prefix[y, i] + (c-i)[..., None]*src[y, i]
                    + wraps[..., None]*prefix[y, -1])

        def average(y):
            return (integral(y, u+width/2) - integral(y, u-width/2)) / width[..., None]

        y = v.astype(int)
        a = average(y)
        rgb = a + (average(np.minimum(y+1, n-1)) - a)*(v-y)[..., None]
        rgb[r > np.sin(limit)] = 0
        out[start:start+32] = rgb
    write_exr_half_zip(DEFAULT_OUT / f'{name}.exr', out)
    mobile = shrink_axis(shrink_axis(out, 1), 0)
    write_exr_half_zip(DEFAULT_OUT / f'{name}-mobile.exr', mobile)


if __name__ == '__main__':
    build('north', 0)
    build('south', 15)
