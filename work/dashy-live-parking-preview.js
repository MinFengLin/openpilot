'use strict';

(() => {
  const base = 'https://tdx.transportdata.tw/api/basic/v1/Parking/OnStreet';
  const staticFeeds = new Map();

  async function fetchFeed(feed, city, cache = 'default') {
    const response = await fetch(base + '/' + feed + '/City/' + city + '?$format=JSON', {
      cache,
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      const error = new Error('TDX HTTP ' + response.status);
      error.httpStatus = response.status;
      throw error;
    }
    return response.json();
  }

  const spotKey = row => JSON.stringify([row.ParkingSegmentID, row.ParkingSpotID]);

  window.dashyParkingPreview = async ({city, position}) => {
    let staticData;
    let live;
    try {
      [staticData, live] = await Promise.all([
        staticFeeds.get(city) || fetchFeed('ParkingSpot', city),
        fetchFeed('ParkingSpotAvailability', city, 'no-store'),
      ]);
    } catch (error) {
      if (error.httpStatus === 429) return {status: 'tdx_rate_limited'};
      if (error.httpStatus === 401 || error.httpStatus === 403) return {status: 'tdx_access_denied'};
      if (error.name === 'TimeoutError') return {status: 'tdx_timeout'};
      throw error;
    }
    if (!Array.isArray(staticData.ParkingSegmentSpots) || !Array.isArray(live.CurbSpotParkingAvailabilities)) {
      throw new Error('Unexpected TDX parking response');
    }
    staticFeeds.set(city, staticData);

    const updated = live.SrcUpdateTime || live.UpdateTime;
    const age = Date.now() - Date.parse(updated);
    if (!(age >= 0 && age <= 600000)) return {status: 'stale', updated};

    const free = new Set(live.CurbSpotParkingAvailabilities
      .filter(row => row.SpotStatus === 2 && row.ServiceStatus !== 2 && row.DeviceStatus !== 0)
      .map(spotKey));
    const [latitude, longitude] = position;
    const longitudeScale = Math.cos(latitude * Math.PI / 180);
    const spaces = [];
    for (const row of staticData.ParkingSegmentSpots) {
      if (row.SpaceType !== 1 || !free.has(spotKey(row))) continue;
      const {PositionLat: lat, PositionLon: lon} = row.Position || {};
      const distance = Math.hypot(lat - latitude, (lon - longitude) * longitudeScale) * 111195;
      if (distance <= 1000) {
        spaces.push({id: row.ParkingSpotID, latitude: lat, longitude: lon, distance: Math.round(distance), updated});
      }
    }
    spaces.sort((a, b) => a.distance - b.distance);
    return {status: 'ok', position, updated, count: spaces.length, spaces: spaces.slice(0, 50)};
  };
})();
