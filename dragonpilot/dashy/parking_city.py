"""Offline GPS lookup for counties covered by TDX roadside parking.

The bundled coordinates are a subset of the NLSC county boundaries distributed
under Taiwan's Open Government Data License v1.0. The file includes its source
and release URL. Coordinates use longitude, latitude order.
"""
from functools import cache
import gzip
import json
from pathlib import Path


@cache
def _polygons():
  with gzip.open(Path(__file__).with_name('parking_counties.json.gz'), 'rt', encoding='utf-8') as file:
    counties = json.load(file)['counties']

  polygons = []
  for city, city_polygons in counties.items():
    for exterior, *holes in city_polygons:
      longitudes, latitudes = zip(*exterior)
      bounds = min(longitudes), min(latitudes), max(longitudes), max(latitudes)
      polygons.append((city, bounds, exterior, holes))
  return polygons


def _inside_ring(longitude, latitude, ring):
  inside = False
  previous_lon, previous_lat = ring[-1]
  for lon, lat in ring:
    if (lat > latitude) != (previous_lat > latitude):
      crossing = lon + (latitude - lat) * (previous_lon - lon) / (previous_lat - lat)
      if longitude < crossing:
        inside = not inside
    previous_lon, previous_lat = lon, lat
  return inside


def city_at(latitude, longitude):
  for city, (west, south, east, north), exterior, holes in _polygons():
    if (west <= longitude <= east and south <= latitude <= north
        and _inside_ring(longitude, latitude, exterior)
        and not any(_inside_ring(longitude, latitude, hole) for hole in holes)):
      return city
  return None
