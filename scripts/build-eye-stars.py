"""Build the CC BY-SA 4.0 immersive sky extension from Astronexus HYG v4.1.
Source: https://github.com/astronexus/HYG-Database/blob/main/hyg/CURRENT/hygdata_v41.csv
Usage: python scripts/build-eye-stars.py path/to/hygdata_v41.csv
"""
import csv
import json
from pathlib import Path
import sys

stars = []
polar = []
with open(sys.argv[1], encoding="utf-8", newline="") as source:
    for row in csv.DictReader(source):
        mag = float(row["mag"])
        if 7 < mag <= 11 and abs(float(row["dec"])) >= 75:
            polar.append([float(row["ra"]), float(row["dec"]), mag])
        if 6 < mag <= 7:
            stars.append([float(row["ra"]), float(row["dec"]), mag,
                          float(row["ci"]) if row["ci"] else None])
stars.sort(key=lambda star: star[2])
output = Path(__file__).resolve().parents[1] / "src" / "hygEyeStars.json"
output.write_text(json.dumps(stars, separators=(",", ":")) + "\n", encoding="utf-8")
print(len(stars), "additional stars")
output.with_name("hygPolarStars.json").write_text(
    json.dumps(polar, separators=(",", ":")) + "\n", encoding="utf-8")
