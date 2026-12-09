'use strict';

const form = document.querySelector('form');
const city = document.querySelector('#city');
const submit = form.querySelector('button');
const status = document.querySelector('#status');
const list = document.querySelector('ol');
const mapElement = document.querySelector('#parking-map');
const mapNote = document.querySelector('#map-note');
const messages = {
  no_gps: '目前沒有車機 GPS 定位，取得定位後可再查詢。',
  no_parking_city: '目前位置無法配對到有逐格空位資料的縣市，可手動選擇縣市。',
  no_credentials: '請先在 Dashy 設定中儲存 TDX 金鑰。',
  unavailable: '目前無法取得最新車位資料，請稍後再試。',
  tdx_rate_limited: 'TDX 暫時限制查詢（429）。訪客模式每個來源 IP 每日最多查詢 20 次。',
  tdx_access_denied: 'TDX 拒絕這次公開查詢。請確認訪客存取權限。',
  tdx_timeout: 'TDX 查詢逾時，請稍後再試。',
};
const timeFormat = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false,
});
let map;
let markers;
let mapCity;
let automaticCity = false;

function updateMap(position, spaces, resolvedCity) {
  const L = window.L;
  if (!L) {
    mapNote.textContent = '目前無法載入地圖，仍可查看下方空位清單。';
    return [];
  }

  const resetView = mapElement.hidden || mapCity !== resolvedCity;
  mapElement.hidden = false;
  if (!map) {
    map = L.map(mapElement, {
      scrollWheelZoom: false,
      dragging: !window.matchMedia('(pointer: coarse)').matches,
    });
    map.attributionControl.setPrefix(false);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).on('tileerror', () => {
      mapNote.textContent = '部分底圖無法載入，空位清單仍可查看。';
    }).on('loading', () => {
      mapNote.textContent = '';
    }).addTo(map);
    markers = L.layerGroup().addTo(map);
  }

  markers.clearLayers();
  L.circleMarker(position, {radius: 8, color: '#fff', fillColor: '#1769d2', fillOpacity: 1})
    .bindPopup('車機位置').addTo(markers);
  const spotMarkers = spaces.map(space => {
    const label = document.createElement('span');
    label.textContent = '車格 ' + space.id + ' · ' + space.distance + ' 公尺';
    return L.circleMarker([space.latitude, space.longitude], {
      radius: 6, color: '#064329', fillColor: '#4aef91', fillOpacity: 1,
    }).bindPopup(label).addTo(markers);
  });

  if (resetView) {
    map.invalidateSize();
    map.fitBounds([position, ...spotMarkers.map(marker => marker.getLatLng())], {
      padding: [26, 26], maxZoom: 17,
    });
    mapCity = resolvedCity;
  }
  return spotMarkers;
}

function clearResults() {
  list.replaceChildren();
  markers?.clearLayers();
  mapElement.hidden = true;
  mapNote.textContent = '';
}

async function getParking(query = '') {
  const response = await fetch('/api/parking' + query, {signal: AbortSignal.timeout(20000)});
  if (!response.ok) throw new Error('Parking request failed');
  return response.json();
}

function renderSpace(space, marker) {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.disabled = !marker;
  button.addEventListener('click', () => {
    map.setView(marker.getLatLng(), 18);
    marker.openPopup();
    mapElement.scrollIntoView({block: 'nearest'});
  });
  const details = document.createElement('span');
  details.textContent = '車格 ' + space.id;
  const time = document.createElement('small');
  time.textContent = '資料更新 ' + timeFormat.format(new Date(space.updated));
  details.append(time);
  const distance = document.createElement('strong');
  distance.textContent = space.distance + ' 公尺';
  button.append(details, distance);
  item.append(button);
  return item;
}

async function refresh() {
  if (!city.value || submit.disabled) return;
  submit.disabled = true;
  city.disabled = true;
  status.textContent = '正在查詢空位…';
  if (city.value !== 'auto' && mapCity !== city.value) clearResults();
  try {
    const result = await getParking('?city=' + encodeURIComponent(city.value));
    const cityLabel = city.value === 'auto' && result.city_name ? result.city_name + ' · ' : '';
    const data = result.public_feed ? {...result, ...await window.dashyParkingPreview(result.public_feed)} : result;
    const sourceTime = Number.isFinite(Date.parse(data.updated))
      ? ' · TDX 資料時間 ' + timeFormat.format(new Date(data.updated)) : '';
    if (data.status === 'ok') {
      const summary = data.count > data.spaces.length ? '回報 ' + data.count + ' 格，顯示最近 ' + data.spaces.length + ' 格'
        : data.spaces.length ? '由近到遠排列' : '附近目前沒有回報有空位的汽車格。';
      status.textContent = cityLabel + summary + sourceTime;
      const spotMarkers = updateMap(data.position, data.spaces, data.city || city.value);
      list.replaceChildren(...data.spaces.map((space, index) => renderSpace(space, spotMarkers[index])));
    } else {
      clearResults();
      const message = data.status === 'stale'
        ? 'TDX 資料已超過 10 分鐘' + sourceTime
        : messages[data.status] || messages.unavailable;
      status.textContent = cityLabel + message;
    }
  } catch {
    clearResults();
    status.textContent = messages.unavailable;
  } finally {
    city.disabled = false;
    submit.disabled = false;
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  refresh();
});
city.addEventListener('change', () => {
  if (!automaticCity) localStorage.setItem('dashy-parking-city', city.value);
  if (city.value) {
    submit.disabled = false;
    refresh();
  } else {
    clearResults();
    status.textContent = '';
    submit.disabled = true;
  }
});
getParking().then(data => {
  automaticCity = data.auto_city === true;
  if (automaticCity) {
    city.options[0].remove();
    city.add(new Option('依車機 GPS 自動判定', 'auto'));
  }
  for (const [value, label] of Object.entries(data.cities)) {
    city.add(new Option(label, value));
  }
  if (automaticCity) {
    city.value = 'auto';
  } else {
    const saved = localStorage.getItem('dashy-parking-city');
    if (Object.hasOwn(data.cities, saved)) city.value = saved;
  }
  city.disabled = false;
  submit.disabled = !city.value;
  if (city.value) refresh();
}).catch(() => {
  status.textContent = '無法載入縣市，請重新整理頁面。';
});
