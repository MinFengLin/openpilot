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
  no_credentials: '請先在 Dashy 設定中儲存 TDX 金鑰。',
  unavailable: '目前無法取得最新車位資料，請稍後再試。',
};
const timeFormat = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false,
});
let refreshTimer;
let map;
let markers;
let mapCity;

function updateMap(position, spaces) {
  const L = window.L;
  if (!L) {
    mapNote.textContent = '目前無法載入地圖，仍可查看下方空位清單。';
    return [];
  }

  const resetView = mapElement.hidden || mapCity !== city.value;
  mapElement.hidden = false;
  if (!map) {
    map = L.map(mapElement, {scrollWheelZoom: false});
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
    mapCity = city.value;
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
  clearTimeout(refreshTimer);
  submit.disabled = true;
  city.disabled = true;
  status.textContent = '正在查詢空位…';
  if (mapCity !== city.value) clearResults();
  try {
    const data = await getParking('?city=' + encodeURIComponent(city.value));
    if (data.status === 'ok') {
      status.textContent = data.spaces.length ? '由近到遠排列' : '附近目前沒有回報有空位的汽車格。';
      const spotMarkers = updateMap(data.position, data.spaces);
      list.replaceChildren(...data.spaces.map((space, index) => renderSpace(space, spotMarkers[index])));
    } else {
      clearResults();
      status.textContent = messages[data.status] || messages.unavailable;
    }
  } catch {
    clearResults();
    status.textContent = messages.unavailable;
  } finally {
    city.disabled = false;
    submit.disabled = false;
    refreshTimer = setTimeout(refresh, 60000);
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  refresh();
});
city.addEventListener('change', () => {
  localStorage.setItem('dashy-parking-city', city.value);
  if (city.value) {
    submit.disabled = false;
    refresh();
  } else {
    clearTimeout(refreshTimer);
    clearResults();
    status.textContent = '';
    submit.disabled = true;
  }
});
getParking().then(data => {
  for (const [value, label] of Object.entries(data.cities)) {
    city.add(new Option(label, value));
  }
  const saved = localStorage.getItem('dashy-parking-city');
  if (Object.hasOwn(data.cities, saved)) city.value = saved;
  city.disabled = false;
  submit.disabled = !city.value;
  if (city.value) refresh();
}).catch(() => {
  status.textContent = '無法載入縣市，請重新整理頁面。';
});
