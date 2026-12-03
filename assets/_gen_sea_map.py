"""Generate Southeast Asia map using GeoPandas naturalearth_lowres."""
import geopandas as gpd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

OUT = r"d:\proj\boat-sea\assets\sea-map.png"

# Use test data from geopandas source
SHP = r"D:\git\geopandas\geopandas\tests\data\naturalearth_lowres\naturalearth_lowres.shp"
world = gpd.read_file(SHP)
print(f"World countries: {len(world)}")

# Bbox: China coast + SEA (lon 100-140, lat 2-33)
minx, maxx = 100, 140
miny, maxy = 2, 33

# Clip
sea = world.cx[minx:maxx, miny:maxy]
print(f"Clipped countries: {len(sea)}")
print(sea["name"].tolist())

# Plot
fig, ax = plt.subplots(figsize=(16, 10), dpi=150)
ax.set_xlim(minx, maxx)
ax.set_ylim(miny, maxy)
ax.set_aspect("equal")
ax.axis("off")

# Ocean background
ax.set_facecolor("#1a4a6a")
fig.patch.set_facecolor("#1a4a6a")

# Land fill
sea.plot(ax=ax, color="#c9b896", edgecolor="#8b7355", linewidth=0.8)

plt.tight_layout(pad=0)
plt.savefig(OUT, dpi=150, bbox_inches="tight", pad_inches=0, facecolor="#1a4a6a")
print(f"Saved to {OUT}")
