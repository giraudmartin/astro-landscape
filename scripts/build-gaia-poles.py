"""Rebuild the polar-scope supplement from ESA Gaia DR3 (Gaia Collaboration, DPAC).

Run python scripts/build-gaia-poles.py [local-gaia-export.csv]
"""
import csv
import io
import json
import math
from pathlib import Path
import sys
import urllib.parse
import urllib.request

query = """SELECT ra,dec,pmra,pmdec,phot_g_mean_mag FROM gaiadr3.gaia_source
WHERE phot_g_mean_mag >= 5 AND ((dec > 85 AND phot_g_mean_mag <= 12)
OR (dec < -82 AND phot_g_mean_mag <= 10))"""
if len(sys.argv) > 1:
    source = open(sys.argv[1], encoding="utf-8", newline="")
else:
    params = urllib.parse.urlencode(dict(REQUEST="doQuery", LANG="ADQL", FORMAT="csv",
                                         MAXREC=100000, QUERY=query))
    source = io.TextIOWrapper(urllib.request.urlopen(
        "https://gea.esac.esa.int/tap-server/tap/sync?" + params, timeout=90))

stars = []
with source:
    for row in csv.DictReader(source):
        ra, dec, mag = (float(row[k]) for k in ("ra", "dec", "phot_g_mean_mag"))
        if mag < 5 or not ((dec > 85 and mag <= 12) or (dec < -82 and mag <= 10)):
            continue
        # Propagate ICRS J2016.0 to the app's J2000 epoch in the tangent plane.
        # Gaia pmra already includes cos(dec). Avoid division close to the poles.
        a, d = math.radians(ra), math.radians(dec)
        east, north = (math.radians(-16*float(row[k] or 0)/3600000) for k in ("pmra","pmdec"))
        radial = math.cos(d) - north*math.sin(d)
        ra = (a + math.atan2(east, radial)) % math.tau
        dec = math.atan2(math.sin(d) + north*math.cos(d), math.hypot(radial, east))
        stars.append([round(math.degrees(ra)/15, 6), round(math.degrees(dec), 6), round(mag, 2)])

if not all(any(s[1]*sign > 89 for s in stars) for sign in (-1, 1)):
    raise ValueError("Incomplete Gaia export")
stars.sort(key=lambda s: (-s[2], s[0], s[1]))
output = Path(__file__).resolve().parents[1] / "src" / "gaiaPolarStars.json"
output.write_text(json.dumps(stars, separators=(",", ":")) + "\n", encoding="utf-8")
print(len(stars), "Gaia sources before HYG matching")
