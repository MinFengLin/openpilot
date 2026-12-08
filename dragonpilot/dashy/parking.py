"""Nearby roadside car spaces from the TDX static and live parking feeds."""
import math
import threading
import time

import requests

from dragonpilot.selfdrive.controls.lib.tdx import freeway_lanes, tdx_auth, tdx_live

CITIES = {
  'Taipei': '臺北市', 'NewTaipei': '新北市', 'Taichung': '臺中市',
  'Tainan': '臺南市', 'Kaohsiung': '高雄市', 'PingtungCounty': '屏東縣',
  'HualienCounty': '花蓮縣',
}
RADIUS_M = 1000
LIVE_MAX_AGE_S = 600


def _spot_key(row):
  return row.get('ParkingSegmentID'), row.get('ParkingSpotID')


def nearby_spaces(static, live, latitude, longitude):
  reported = live.get('SrcUpdateTime') or live['UpdateTime']
  available = set()
  for row in live['CurbSpotParkingAvailabilities']:
    if (row.get('SpotStatus') == 2 and row.get('ServiceStatus') != 2
        and row.get('DeviceStatus') != 0):
      available.add(_spot_key(row))

  spaces = []
  for row in static['ParkingSegmentSpots']:
    key = _spot_key(row)
    if not all(key) or key not in available or row.get('SpaceType') != 1:
      continue
    position = row.get('Position') or {}
    lat = position.get('PositionLat')
    lon = position.get('PositionLon')
    if not (isinstance(lat, (int, float)) and -90 <= lat <= 90
            and isinstance(lon, (int, float)) and -180 <= lon <= 180):
      continue
    distance = math.hypot(lat - latitude, (lon - longitude) * math.cos(math.radians(latitude))) * 111195
    if distance <= RADIUS_M:
      spaces.append({
        'id': key[1], 'segment': key[0], 'latitude': lat, 'longitude': lon,
        'distance': round(distance), 'updated': reported,
      })
  return sorted(spaces, key=lambda space: space['distance'])[:50]


class ParkingClient:
  def __init__(self):
    self.position = None
    self._client = tdx_live.TdxLiveClient()
    self._lock = threading.Lock()
    self._credentials = None
    self._static = {}
    self._live = {}
    self._retry_at = {}

  def lookup(self, city, credentials, latitude, longitude, *, refresh_live=False):
    with self._lock:
      if credentials != self._credentials:
        self._credentials = credentials
        self._static.clear()
        self._live.clear()
        self._retry_at.clear()

      if time.monotonic() < self._retry_at.get(city, 0):
        return {'status': 'unavailable'}

      now = time.time()
      try:
        static = self._static.get(city)
        live = None if refresh_live else self._live.get(city)
        if static is None or live is None or now >= min(static[0], live[0]):
          if not self._client.prepare(credentials):
            return {'status': 'unavailable'}
          base = 'v1/Parking/OnStreet'
          if static is None or now >= static[0]:
            data = self._client.fetch(f'{base}/ParkingSpot/City/{city}', 'ParkingSegmentSpots', now, max_age=None)
            static = self._static[city] = (now + 3600, data)
          if live is None or now >= live[0]:
            data = self._client.fetch(f'{base}/ParkingSpotAvailability/City/{city}',
                                      'CurbSpotParkingAvailabilities', time.time(), max_age=LIVE_MAX_AGE_S)
            live = self._live[city] = (now + 60, data)
      except (requests.RequestException, ValueError):
        self._retry_at[city] = time.monotonic() + 30
        return {'status': 'unavailable'}

      now = time.time()
      updated = live[1].get('SrcUpdateTime') or live[1]['UpdateTime']
      if not freeway_lanes.is_fresh_timestamp(updated, now, LIVE_MAX_AGE_S):
        return {'status': 'stale', 'updated': updated}
      return {'status': 'ok', 'updated': updated, 'spaces': nearby_spaces(static[1], live[1], latitude, longitude)}
