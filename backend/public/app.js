const state = {
  token: localStorage.getItem('imhotep_token') || '',
  user: null,
  tab: localStorage.getItem('imhotep_tab') || 'overview',
  reps: [],
};

const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtMoney(n) {
  return '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

function fmtTime(ms) {
  if (!ms) return '—';
  return new Date(Number(ms)).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: 'short',
  });
}

function todayIST() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function monthIST() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 7);
}

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), 3200);
}

async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  if (opts.body && !(opts.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(opts.body);
  }
  const res = await fetch(path, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && state.token) {
      logout();
    }
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function openModal(html) {
  $('modalBody').innerHTML = html;
  $('modalBackdrop').classList.remove('hidden');
}

function closeModal() {
  $('modalBackdrop').classList.add('hidden');
  $('modalBody').innerHTML = '';
}

$('modalBackdrop').addEventListener('click', (e) => {
  if (e.target === $('modalBackdrop')) closeModal();
});

window.showPhoto = (url, title) => {
  openModal(`
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
      <strong style="color:var(--ink)">${esc(title)}</strong>
      <button class="btn btn-sm" onclick="closeModal()">Close</button>
    </div>
    <img src="${esc(url)}" style="width:100%;border-radius:10px;max-height:70vh;object-fit:contain;background:#f4f8f9">
  `);
};
window.closeModal = closeModal;

function logout() {
  state.token = '';
  state.user = null;
  localStorage.removeItem('imhotep_token');
  $('appShell').classList.add('hidden');
  $('authScreen').classList.remove('hidden');
}

if ($('logoutBtn')) $('logoutBtn').addEventListener('click', logout);
if ($('topLogoutBtn')) $('topLogoutBtn').addEventListener('click', logout);

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('loginErr').textContent = '';
  try {
    const data = await api('/api/auth/login', {
      method: 'POST',
      body: { identifier: $('loginId').value.trim(), password: $('loginPass').value },
    });
    if (data.user.role !== 'admin') {
      $('loginErr').textContent = 'Only admin accounts can sign into the Office Dashboard.';
      return;
    }
    state.token = data.token;
    state.user = data.user;
    localStorage.setItem('imhotep_token', data.token);
    await enterApp();
  } catch (err) {
    $('loginErr').textContent = err.message;
  }
});

async function enterApp() {
  $('authScreen').classList.add('hidden');
  $('appShell').classList.remove('hidden');
  if ($('adminName')) $('adminName').textContent = state.user.name;

  if (!$('filterDate').value) $('filterDate').value = todayIST();
  if (!$('filterMonth').value) $('filterMonth').value = monthIST();
  if (!$('routeDate').value) $('routeDate').value = todayIST();
  if (!$('targetMonth').value) $('targetMonth').value = monthIST();

  await loadReps();
  initRouteStopBuilder();
  initSupportSocket();
  setActiveTab(state.tab);
  await refreshCurrentTab();
  if (!window._liveTimer) {
    window._liveTimer = setInterval(() => {
      if (state.token && state.tab === 'overview') loadOverview().catch(() => {});
    }, 15000);
  }
}

async function loadReps() {
  const data = await api('/api/users');
  state.users = data.users;
  state.reps = data.users.filter((u) => u.role === 'rep');

  const repOptions = state.reps
    .map((r) => `<option value="${esc(r.id)}">${esc(r.name)} (${esc(r.territory || r.phone)})</option>`)
    .join('');

  $('filterRep').innerHTML = `<option value="">All Field Reps</option>${repOptions}`;
  $('routeRepId').innerHTML = repOptions;
  $('targetRepId').innerHTML = repOptions;
  $('routeRepSelect').innerHTML = repOptions;
}

document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    setActiveTab(btn.dataset.tab);
    await refreshCurrentTab();
  });
});

function setActiveTab(tabName) {
  state.tab = tabName || 'overview';
  localStorage.setItem('imhotep_tab', state.tab);
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === state.tab);
    if (b.dataset.tab === state.tab) $('pageTitle').textContent = b.textContent.trim();
  });
  document.querySelectorAll('.tab-pane').forEach((p) => p.classList.add('hidden'));
  const pane = $(`tab-${state.tab}`);
  if (pane) pane.classList.remove('hidden');
}

$('refreshBtn').addEventListener('click', refreshCurrentTab);
$('filterDate').addEventListener('change', refreshCurrentTab);
$('filterMonth').addEventListener('change', refreshCurrentTab);
$('filterRep').addEventListener('change', refreshCurrentTab);
$('routeRepSelect').addEventListener('change', loadGpsTrail);

async function refreshCurrentTab() {
  if (!state.token) return;
  try {
    if (state.tab === 'overview') await loadOverview();
    else if (state.tab === 'routes') await loadRoutes();
    else if (state.tab === 'attendance') await loadAttendance();
    else if (state.tab === 'visits') await loadVisits();
    else if (state.tab === 'orders') await loadOrdersAndPayments();
    else if (state.tab === 'targets') await loadTargets();
    else if (state.tab === 'pharmacists') await loadPharmacistsAndQueries();
    else if (state.tab === 'support') await loadSupport();
    else if (state.tab === 'users') await loadUsers();
  } catch (err) {
    toast(err.message);
  }
}

// ---------------- OVERVIEW & LIVE GPS ----------------
async function loadOverview() {
  const date = $('filterDate').value || todayIST();
  const month = $('filterMonth').value || monthIST();
  const [summary, liveData] = await Promise.all([
    api(`/api/dashboard/summary?date=${encodeURIComponent(date)}&month=${encodeURIComponent(month)}`),
    api('/api/tracking/live'),
  ]);

  const k = summary.kpis;
  $('kpiGrid').innerHTML = `
    <div class="kpi-card">
      <div class="label">On Duty Now</div>
      <div class="val">${k.on_duty_now} / ${k.total_reps}</div>
      <div class="sub">${k.checked_in_today} checked in today</div>
    </div>
    <div class="kpi-card">
      <div class="label">Outlet Visits (${esc(date)})</div>
      <div class="val">${k.visits_today}</div>
      <div class="sub">Verified with person &amp; store</div>
    </div>
    <div class="kpi-card">
      <div class="label">Orders (${esc(month)})</div>
      <div class="val">${fmtMoney(k.orders_month_amount)}</div>
      <div class="sub">${k.orders_month_count} orders booked</div>
    </div>
    <div class="kpi-card">
      <div class="label">Payments (${esc(month)})</div>
      <div class="val">${fmtMoney(k.payments_month_amount)}</div>
      <div class="sub">${k.payments_month_count} collections logged</div>
    </div>
  `;

  $('liveRepsList').innerHTML = liveData.live.length
    ? liveData.live
        .map((r) => {
          const onDuty = r.today_shift && r.today_shift.status === 'on_duty';
          const pt = r.latest_point;
          const mapLink = pt
            ? `<a href="https://maps.google.com/?q=${pt.lat},${pt.lon}" target="_blank" style="color:var(--blue);font-size:12px">Open Map (${pt.lat.toFixed(4)}, ${pt.lon.toFixed(4)})</a>`
            : `<span class="muted">No GPS fix yet</span>`;
          return `
            <div style="padding:10px 0;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center;gap:10px">
              <div>
                <strong>${esc(r.name)}</strong> <span class="muted">· ${esc(r.territory || r.phone)}</span><br>
                ${mapLink} · <span class="muted">${r.visits_today} visits today</span>
              </div>
              <span class="badge ${onDuty ? 'badge-green' : 'badge-gray'}">${onDuty ? 'On Duty' : 'Off Duty'}</span>
            </div>
          `;
        })
        .join('')
    : '<p class="muted">No active reps found.</p>';

  await loadGpsTrail();
}

let leafletMap = null;
let leafletLayerGroup = null;

async function loadGpsTrail() {
  const repId = $('routeRepSelect').value;
  const date = $('filterDate').value || todayIST();
  const mapEl = $('liveMap');
  if (!repId) return;

  const data = await api(`/api/tracking/route?repId=${encodeURIComponent(repId)}&date=${encodeURIComponent(date)}`);
  const routePlanData = await api(`/api/routes?repId=${encodeURIComponent(repId)}&date=${encodeURIComponent(date)}`);
  const pts = data.points || [];
  const plans = routePlanData.routes || [];
  const allStops = plans.flatMap((p) => p.stops || []);

  if (plans.length > 0) {
    const visitedCnt = allStops.filter((s) => s.status === 'visited').length;
    const beatGmaps = buildBeatGoogleMapsUrl(allStops);
    $('beatCoverage').innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:6px">
        <div style="font-size:12.5px">
          <strong>Beat Plan Coverage (${esc(date)}):</strong> ${visitedCnt} / ${allStops.length} stores visited
        </div>
        ${beatGmaps ? `<a href="${esc(beatGmaps)}" target="_blank" class="btn btn-sm" style="text-decoration:none">Open Beat Route in Google Maps</a>` : ''}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px">
        ${allStops.map((s) => `<span class="badge ${s.status === 'visited' ? 'badge-green' : 'badge-amber'}">#${s.seq} ${esc(s.outlet_name)} (${esc(s.status)})</span>`).join('')}
      </div>
    `;
  } else {
    $('beatCoverage').innerHTML = `<span class="muted">No beat plan assigned for ${esc(date)}.</span>`;
  }

  if (typeof L === 'undefined') {
    mapEl.innerHTML = '<div style="padding:24px;text-align:center" class="muted">Map library offline. Check internet connection.</div>';
    return;
  }

  if (!leafletMap) {
    leafletMap = L.map('liveMap').setView([28.6139, 77.2090], 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap'
    }).addTo(leafletMap);
    leafletLayerGroup = L.layerGroup().addTo(leafletMap);
  } else {
    leafletLayerGroup.clearLayers();
    setTimeout(() => leafletMap.invalidateSize(), 50);
  }

  const boundsPts = [];

  // Plot Beat Plan stops that have coordinates
  allStops.forEach((s) => {
    if (s.lat != null && s.lon != null) {
      boundsPts.push([s.lat, s.lon]);
      const col = s.status === 'visited' ? '#00ac70' : '#b45309';
      L.circleMarker([s.lat, s.lon], {
        radius: 8,
        color: '#ffffff',
        weight: 2,
        fillColor: col,
        fillOpacity: 0.95
      })
        .bindPopup(`<strong>#${s.seq} ${esc(s.outlet_name)}</strong><br>${esc(s.outlet_type)} · ${esc(s.status)}<br>${esc(s.address || '')}`)
        .addTo(leafletLayerGroup);
    }
  });

  if (pts.length === 0) {
    if (boundsPts.length > 0) leafletMap.fitBounds(boundsPts, { padding: [30, 30] });
    $('mapLegend').textContent = `No GPS trail recorded for ${date}.`;
    return;
  }

  const latlngs = pts.map((p) => [p.lat, p.lon]);
  latlngs.forEach((ll) => boundsPts.push(ll));

  if (latlngs.length > 1) {
    L.polyline(latlngs, { color: '#023382', weight: 4, opacity: 0.85 }).addTo(leafletLayerGroup);
  }

  const first = pts[0];
  const last = pts[pts.length - 1];

  L.circleMarker([first.lat, first.lon], {
    radius: 7,
    color: '#ffffff',
    weight: 2,
    fillColor: '#00ac70',
    fillOpacity: 1
  })
    .bindPopup(`<strong>Start Point</strong><br>${fmtTime(first.recorded_at)}`)
    .addTo(leafletLayerGroup);

  L.circleMarker([last.lat, last.lon], {
    radius: 8,
    color: '#ffffff',
    weight: 2,
    fillColor: '#be123c',
    fillOpacity: 1
  })
    .bindPopup(`<strong>Latest Position</strong><br>${fmtTime(last.recorded_at)}<br><a href="https://maps.google.com/?q=${last.lat},${last.lon}" target="_blank">Open in Google Maps</a>`)
    .addTo(leafletLayerGroup);

  leafletMap.fitBounds(boundsPts, { padding: [30, 30], maxZoom: 16 });

  const gmapsUrl = buildGoogleMapsRouteUrl(pts);

  $('mapLegend').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
      <div>
        <span style="color:#00ac70;font-weight:700">● Start:</span> ${fmtTime(first.recorded_at)} &nbsp;|&nbsp;
        <span style="color:#be123c;font-weight:700">● Latest:</span> ${fmtTime(last.recorded_at)} (${last.lat.toFixed(4)}, ${last.lon.toFixed(4)}) &nbsp;|&nbsp;
        <strong>${pts.length}</strong> GPS points
      </div>
      <a href="${esc(gmapsUrl)}" target="_blank" class="btn btn-sm" style="text-decoration:none">Open Full Route in Google Maps</a>
    </div>
  `;
}

function buildGoogleMapsRouteUrl(pts) {
  if (!pts || pts.length === 0) return 'https://maps.google.com';
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (pts.length === 1) {
    return `https://www.google.com/maps/search/?api=1&query=${first.lat},${first.lon}`;
  }
  const mid = pts.slice(1, -1);
  const maxWp = 8;
  const step = mid.length > maxWp ? Math.ceil(mid.length / maxWp) : 1;
  const waypoints = [];
  for (let i = 0; i < mid.length && waypoints.length < maxWp; i += step) {
    waypoints.push(`${mid[i].lat},${mid[i].lon}`);
  }
  let url = `https://www.google.com/maps/dir/?api=1&origin=${first.lat},${first.lon}&destination=${last.lat},${last.lon}&travelmode=driving`;
  if (waypoints.length > 0) {
    url += `&waypoints=${encodeURIComponent(waypoints.join('|'))}`;
  }
  return url;
}

function buildBeatGoogleMapsUrl(stops) {
  if (!stops || stops.length === 0) return '';
  const q = (s) => (s.lat != null && s.lon != null) ? `${s.lat},${s.lon}` : `${s.outlet_name} ${s.address || ''}`.trim();
  const dest = encodeURIComponent(q(stops[stops.length - 1]));
  let url = `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`;
  if (stops.length > 1) {
    const wps = stops.slice(0, -1).slice(0, 8).map(q).join('|');
    url += `&waypoints=${encodeURIComponent(wps)}`;
  }
  return url;
}

// ---------------- ROUTE PLANS ----------------
function addStopRow(name = '', type = 'Pharmacy', addr = '', contact = '') {
  const row = document.createElement('div');
  row.className = 'stop-row';
  row.innerHTML = `
    <input type="text" class="st-name" placeholder="Outlet / Store Name" value="${esc(name)}" required>
    <select class="st-type">
      <option ${type === 'Pharmacy' ? 'selected' : ''}>Pharmacy</option>
      <option ${type === 'Hospital' ? 'selected' : ''}>Hospital</option>
      <option ${type === 'Distributor' ? 'selected' : ''}>Distributor</option>
      <option ${type === 'Clinic' ? 'selected' : ''}>Clinic</option>
      <option ${type === 'Other' ? 'selected' : ''}>Other</option>
    </select>
    <input type="text" class="st-addr" placeholder="Address / Area" value="${esc(addr)}">
    <input type="text" class="st-contact" placeholder="Contact Person" value="${esc(contact)}">
    <button type="button" class="btn btn-danger btn-sm" onclick="this.parentElement.remove()">Remove</button>
  `;
  $('stopsContainer').appendChild(row);
}

function initRouteStopBuilder() {
  if ($('stopsContainer').children.length === 0) {
    addStopRow();
  }
}

$('addStopBtn').addEventListener('click', () => addStopRow());

$('routeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const stops = Array.from($('stopsContainer').querySelectorAll('.stop-row')).map((r) => ({
    outlet_name: r.querySelector('.st-name').value.trim(),
    outlet_type: r.querySelector('.st-type').value,
    address: r.querySelector('.st-addr').value.trim(),
    contact_person: r.querySelector('.st-contact').value.trim(),
  })).filter((s) => s.outlet_name);

  if (stops.length === 0) return toast('Add at least one outlet stop.');
  try {
    await api('/api/routes', {
      method: 'POST',
      body: {
        rep_id: $('routeRepId').value,
        route_date: $('routeDate').value,
        title: $('routeTitle').value.trim(),
        notes: $('routeNotes').value.trim(),
        stops,
      },
    });
    toast('Day-wise route assigned successfully!');
    $('routeTitle').value = '';
    $('routeNotes').value = '';
    $('stopsContainer').innerHTML = '';
    addStopRow();
    await loadRoutes();
  } catch (err) {
    toast(err.message);
  }
});

window.deleteRoute = async (id, title) => {
  if (!confirm(`Delete route "${title}"?`)) return;
  try {
    await api(`/api/routes/${id}`, { method: 'DELETE' });
    toast('Route deleted!');
    await loadRoutes();
  } catch (err) {
    toast(err.message);
  }
};

window.viewBeatMap = async (routeId) => {
  try {
    const data = await api(`/api/tracking/route?routePlanId=${encodeURIComponent(routeId)}`);
    const r = data.route;
    const pts = data.points || [];
    const stops = r.stops || [];
    const visitedCnt = stops.filter((s) => s.status === 'visited').length;
    const beatUrl = buildBeatGoogleMapsUrl(stops);
    const actualUrl = pts.length > 0 ? buildGoogleMapsRouteUrl(pts) : '';

    openModal(`
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px">
        <div>
          <strong style="color:var(--ink);font-size:16px">${esc(r.title)}</strong>
          <div class="muted">${esc(r.rep_name)} · ${esc(r.route_date)} · ${visitedCnt}/${stops.length} stops visited · ${pts.length} GPS pts</div>
        </div>
        <button class="btn btn-sm" onclick="closeModal()">Close</button>
      </div>
      <div id="beatCompareMap" style="width:100%;height:320px;border-radius:10px;border:1px solid var(--line);background:#e7f1f4;margin-bottom:10px"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
        ${beatUrl ? `<a href="${esc(beatUrl)}" target="_blank" class="btn btn-sm" style="text-decoration:none">Assigned Beat in Google Maps</a>` : ''}
        ${actualUrl ? `<a href="${esc(actualUrl)}" target="_blank" class="btn btn-primary btn-sm" style="text-decoration:none">Actual GPS Trail in Google Maps</a>` : '<span class="muted">No GPS points recorded for this beat yet.</span>'}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px">
        ${stops.map((s) => `<span class="badge ${s.status === 'visited' ? 'badge-green' : 'badge-amber'}">#${s.seq} ${esc(s.outlet_name)} (${esc(s.status)})</span>`).join('')}
      </div>
    `);

    if (typeof L !== 'undefined') {
      setTimeout(() => {
        const m = L.map('beatCompareMap').setView([28.6139, 77.2090], 12);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(m);
        const bounds = [];
        stops.forEach((s) => {
          if (s.lat != null && s.lon != null) {
            bounds.push([s.lat, s.lon]);
            L.circleMarker([s.lat, s.lon], { radius: 8, color: '#fff', weight: 2, fillColor: s.status === 'visited' ? '#00ac70' : '#b45309', fillOpacity: 1 })
              .bindPopup(`<strong>#${s.seq} ${esc(s.outlet_name)}</strong><br>${esc(s.status)}`).addTo(m);
          }
        });
        if (pts.length > 0) {
          const latlngs = pts.map((p) => [p.lat, p.lon]);
          latlngs.forEach((ll) => bounds.push(ll));
          if (latlngs.length > 1) L.polyline(latlngs, { color: '#023382', weight: 4 }).addTo(m);
          L.circleMarker(latlngs[0], { radius: 7, color: '#fff', weight: 2, fillColor: '#00ac70', fillOpacity: 1 }).bindPopup('Beat Start').addTo(m);
          L.circleMarker(latlngs[latlngs.length - 1], { radius: 7, color: '#fff', weight: 2, fillColor: '#be123c', fillOpacity: 1 }).bindPopup('Beat End / Latest').addTo(m);
        }
        if (bounds.length > 0) m.fitBounds(bounds, { padding: [25, 25], maxZoom: 16 });
      }, 60);
    }
  } catch (err) {
    toast(err.message);
  }
};

async function loadRoutes() {
  const repId = $('filterRep').value;
  const qs = new URLSearchParams();
  if (repId) qs.set('repId', repId);
  const data = await api(`/api/routes?${qs.toString()}`);

  $('routesList').innerHTML = data.routes.length
    ? data.routes
        .map((r) => `
          <div style="border:1px solid var(--line);border-radius:12px;padding:14px;margin-bottom:12px">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px;flex-wrap:wrap">
              <div>
                <strong style="color:var(--ink);font-size:15px">${esc(r.title)}</strong>
                <span class="muted"> · ${esc(r.rep_name)} · ${esc(r.route_date)}</span>
                ${r.started_at ? `<div class="muted">Beat Started: ${fmtTime(r.started_at)}${r.ended_at ? ' · Ended: ' + fmtTime(r.ended_at) : ''}</div>` : ''}
              </div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <span class="badge ${r.status === 'completed' ? 'badge-green' : r.status === 'in_progress' ? 'badge-blue' : 'badge-amber'}">${esc(r.status.replace('_', ' '))}</span>
                <button class="btn btn-primary btn-sm" onclick="viewBeatMap('${esc(r.id)}')">View Beat Map &amp; Compare</button>
                <button class="btn btn-danger btn-sm" onclick="deleteRoute('${esc(r.id)}','${esc(r.title)}')">Delete</button>
              </div>
            </div>
            ${r.notes ? `<p class="muted" style="margin:0 0 8px">${esc(r.notes)}</p>` : ''}
            <div style="display:grid;gap:6px">
              ${r.stops.map((s) => `
                <div style="background:var(--wash);padding:8px 10px;border-radius:8px;display:flex;justify-content:space-between;align-items:center">
                  <div>
                    <strong>#${s.seq} ${esc(s.outlet_name)}</strong> <span class="badge badge-gray">${esc(s.outlet_type)}</span>
                    <span class="muted">${s.address ? ' · ' + esc(s.address) : ''}${s.contact_person ? ' · Contact: ' + esc(s.contact_person) : ''}</span>
                  </div>
                  <span class="badge ${s.status === 'visited' ? 'badge-green' : s.status === 'skipped' ? 'badge-red' : 'badge-amber'}">${esc(s.status)}</span>
                </div>
              `).join('')}
            </div>
          </div>
        `)
        .join('')
    : '<p class="muted">No route plans found.</p>';
}

// ---------------- ATTENDANCE ----------------
async function loadAttendance() {
  const qs = new URLSearchParams();
  if ($('filterDate').value) qs.set('date', $('filterDate').value);
  if ($('filterRep').value) qs.set('repId', $('filterRep').value);

  const data = await api(`/api/attendance?${qs.toString()}`);
  $('attendanceBody').innerHTML = data.attendance.length
    ? data.attendance
        .map((a) => {
          const loc = a.check_in_lat != null
            ? `<a href="https://maps.google.com/?q=${a.check_in_lat},${a.check_in_lon}" target="_blank" style="color:var(--blue)">${a.check_in_lat.toFixed(4)}, ${a.check_in_lon.toFixed(4)}</a>`
            : '<span class="muted">No GPS</span>';
          const selfie = a.selfie_url
            ? `<img src="${esc(a.selfie_url)}" class="thumb" onclick="showPhoto('${esc(a.selfie_url)}','${esc(a.rep_name)} Check-in Selfie')">`
            : '<span class="muted">No selfie</span>';
          return `
            <tr>
              <td><strong>${esc(a.rep_name)}</strong><br><span class="muted">${esc(a.rep_territory || '')}</span></td>
              <td>${esc(a.work_date)}</td>
              <td>${fmtTime(a.check_in_at)}</td>
              <td>${fmtTime(a.check_out_at)}</td>
              <td>${loc}</td>
              <td>${selfie}</td>
              <td><span class="badge ${a.status === 'on_duty' ? 'badge-green' : 'badge-blue'}">${esc(a.status.replace('_', ' '))}</span></td>
            </tr>
          `;
        })
        .join('')
    : '<tr><td colspan="7" class="muted">No attendance records for this filter.</td></tr>';
}

// ---------------- VISITS ----------------
async function loadVisits() {
  const qs = new URLSearchParams();
  qs.set('date', $('filterDate').value || todayIST());
  if ($('filterRep').value) qs.set('repId', $('filterRep').value);
  const data = await api(`/api/visits?${qs.toString()}`);

  $('visitsBody').innerHTML = data.visits.length
    ? data.visits
        .map((v) => {
          const gps = v.lat != null
            ? `<a href="https://maps.google.com/?q=${v.lat},${v.lon}" target="_blank" style="color:var(--blue)">Map</a>`
            : '<span class="muted">—</span>';
          const photo = v.photo_url
            ? `<img src="${esc(v.photo_url)}" class="thumb" onclick="showPhoto('${esc(v.photo_url)}','${esc(v.company_name)} Photo')">`
            : '<span class="muted">No photo</span>';
          return `
            <tr>
              <td>${fmtTime(v.visited_at)}</td>
              <td><strong>${esc(v.rep_name)}</strong></td>
              <td><strong>${esc(v.company_name)}</strong><br><span class="badge badge-gray">${esc(v.category)}</span></td>
              <td>${esc(v.person_met)}<br><span class="muted">${esc(v.person_phone || '')}</span></td>
              <td>${esc(v.notes || '—')}${v.next_visit_date ? `<br><span class="muted">Next: ${esc(v.next_visit_date)}</span>` : ''}</td>
              <td>${gps}</td>
              <td>${photo}</td>
            </tr>
          `;
        })
        .join('')
    : '<tr><td colspan="7" class="muted">No visits logged yet.</td></tr>';
}

// ---------------- ORDERS & PAYMENTS ----------------
window.openInvoiceModal = (id, status, inv, billed) => {
  openModal(`
    <h3 style="margin-top:0;color:var(--ink)">Update Order / Invoice</h3>
    <form id="invForm">
      <div class="field">
        <label>Status</label>
        <select id="mStatus">
          <option value="pending" ${status === 'pending' ? 'selected' : ''}>Pending</option>
          <option value="approved" ${status === 'approved' ? 'selected' : ''}>Approved</option>
          <option value="invoiced" ${status === 'invoiced' ? 'selected' : ''}>Invoiced</option>
          <option value="cancelled" ${status === 'cancelled' ? 'selected' : ''}>Cancelled</option>
        </select>
      </div>
      <div class="field">
        <label>Invoice Reference (e.g. Marg Invoice #)</label>
        <input id="mInv" type="text" value="${esc(inv || '')}" placeholder="MARG-2026-...">
      </div>
      <div class="field">
        <label>Billed Amount (₹)</label>
        <input id="mBilled" type="number" step="0.01" value="${esc(billed || 0)}">
      </div>
      <div style="display:flex;gap:8px;justify-content:flex-end">
        <button type="button" class="btn" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">Save</button>
      </div>
    </form>
  `);
  $('invForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/orders/${id}`, {
        method: 'PATCH',
        body: {
          status: $('mStatus').value,
          invoice_ref: $('mInv').value.trim(),
          billed_amount: Number($('mBilled').value || 0),
        },
      });
      closeModal();
      toast('Order updated!');
      await loadOrdersAndPayments();
    } catch (err) {
      toast(err.message);
    }
  });
};

async function loadOrdersAndPayments() {
  const qs = new URLSearchParams();
  if ($('filterMonth').value) qs.set('month', $('filterMonth').value);
  if ($('filterRep').value) qs.set('repId', $('filterRep').value);

  const repQs = $('filterRep').value ? '?repId=' + encodeURIComponent($('filterRep').value) : '';
  const [ordersData, paymentsData, deliveriesData] = await Promise.all([
    api(`/api/orders?${qs.toString()}`),
    api(`/api/payments${repQs}`),
    api(`/api/deliveries${repQs}`),
  ]);

  $('ordersBody').innerHTML = ordersData.orders.length
    ? ordersData.orders
        .map((o) => `
          <tr>
            <td>${fmtTime(o.created_at)}</td>
            <td><strong>${esc(o.rep_name)}</strong></td>
            <td>${esc(o.company_name)}</td>
            <td>${esc(o.sku)}<br><span class="muted">${o.qty} × ${fmtMoney(o.unit_price)}</span></td>
            <td><strong>${fmtMoney(o.total_amount)}</strong></td>
            <td>${o.invoice_ref ? `${esc(o.invoice_ref)}<br><span class="muted">${fmtMoney(o.billed_amount)}</span>` : '<span class="muted">—</span>'}</td>
            <td><span class="badge ${o.status === 'invoiced' || o.status === 'approved' ? 'badge-green' : o.status === 'cancelled' ? 'badge-red' : 'badge-amber'}">${esc(o.status)}</span></td>
            <td><button class="btn btn-sm" onclick="openInvoiceModal('${esc(o.id)}','${esc(o.status)}','${esc(o.invoice_ref)}','${esc(o.billed_amount)}')">Update</button></td>
          </tr>
        `)
        .join('')
    : '<tr><td colspan="8" class="muted">No orders found.</td></tr>';

  $('paymentsBody').innerHTML = paymentsData.payments.length
    ? paymentsData.payments
        .map((p) => `
          <tr>
            <td>${fmtTime(p.collected_at)}</td>
            <td><strong>${esc(p.rep_name)}</strong></td>
            <td>${esc(p.company_name)}</td>
            <td><strong style="color:var(--green)">${fmtMoney(p.amount)}</strong></td>
            <td><span class="badge badge-blue">${esc(p.mode.toUpperCase())}</span></td>
            <td>${esc(p.reference_no || '—')}</td>
            <td>${p.proof_url ? `<img src="${esc(p.proof_url)}" class="thumb" onclick="showPhoto('${esc(p.proof_url)}','Payment Proof')">` : '<span class="muted">—</span>'}</td>
          </tr>
        `)
        .join('')
    : '<tr><td colspan="7" class="muted">No payments logged yet.</td></tr>';

  $('deliveriesBody').innerHTML = deliveriesData.deliveries.length
    ? deliveriesData.deliveries
        .map((d) => `
          <tr>
            <td>${fmtTime(d.delivered_at)}</td>
            <td><strong>${esc(d.rep_name)}</strong></td>
            <td><strong>${esc(d.company_name)}</strong>${d.address ? `<br><span class="muted">${esc(d.address)}</span>` : ''}</td>
            <td>${esc(d.receiver_name)}${d.receiver_phone ? `<br><span class="muted">${esc(d.receiver_phone)}</span>` : ''}</td>
            <td>${d.order_ref ? `<span class="badge badge-blue">${esc(d.order_ref)}</span><br>` : ''}${esc(d.items_summary)}${d.notes ? `<br><span class="muted">${esc(d.notes)}</span>` : ''}</td>
            <td>${d.lat != null && d.lon != null ? `<a href="https://maps.google.com/?q=${d.lat},${d.lon}" target="_blank">${Number(d.lat).toFixed(4)}, ${Number(d.lon).toFixed(4)}</a>` : '<span class="muted">—</span>'}</td>
            <td>${d.photo_url ? `<img src="${esc(d.photo_url)}" class="thumb" onclick="showPhoto('${esc(d.photo_url)}','Delivery Photo')">` : '<span class="muted">—</span>'}</td>
          </tr>
        `)
        .join('')
    : '<tr><td colspan="7" class="muted">No deliveries logged yet.</td></tr>';
}

// ---------------- TARGETS ----------------
$('targetForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/targets', {
      method: 'POST',
      body: {
        rep_id: $('targetRepId').value,
        target_month: $('targetMonth').value,
        target_amount: Number($('targetAmount').value),
      },
    });
    toast('Monthly target saved!');
    await loadTargets();
  } catch (err) {
    toast(err.message);
  }
});

async function loadTargets() {
  const month = $('filterMonth').value || monthIST();
  const data = await api(`/api/targets?month=${encodeURIComponent(month)}`);

  $('targetsList').innerHTML = data.targets.length
    ? data.targets
        .map((t) => `
          <div style="border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:12px">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
              <div>
                <strong style="font-size:15px;color:var(--ink)">${esc(t.rep_name)}</strong>
                <span class="muted"> · ${esc(t.territory || t.rep_phone)} · ${esc(t.target_month)}</span>
              </div>
              <div>
                <span class="badge badge-blue">${t.completion_pct}% Achieved</span>
                <span class="badge badge-gray">${t.orders_count} Orders</span>
              </div>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${t.completion_pct}%"></div>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:13px;margin-top:6px;flex-wrap:wrap;gap:8px">
              <span>Monthly Target: <strong>${fmtMoney(t.target_amount)}</strong></span>
              <span style="color:var(--green)">Completed: <strong>${fmtMoney(t.achieved_amount)}</strong></span>
              <span style="color:var(--amber)">Remaining Target: <strong>${fmtMoney(t.remaining_amount)}</strong></span>
            </div>
          </div>
        `)
        .join('')
    : '<p class="muted">No reps available.</p>';
}

// ---------------- TEAM / USERS ----------------
$('userForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const role = $('uRole') ? $('uRole').value : 'rep';
    await api('/api/users', {
      method: 'POST',
      body: {
        name: $('uName').value.trim(),
        phone: $('uPhone').value.trim(),
        territory: $('uTerritory').value.trim(),
        password: $('uPassword').value,
        role,
      },
    });
    toast(role === 'pharmacist' ? 'Pharmacist account created!' : 'Field rep created!');
    $('userForm').reset();
    await loadReps();
    await loadUsers();
  } catch (err) {
    toast(err.message);
  }
});

window.toggleUserActive = async (id, nextActive) => {
  try {
    await api(`/api/users/${id}`, { method: 'PATCH', body: { active: nextActive } });
    toast('User status updated');
    await loadReps();
    await loadUsers();
  } catch (err) {
    toast(err.message);
  }
};

window.deleteUser = async (id, name) => {
  if (!confirm(`Delete rep "${name}" and all their test records?`)) return;
  try {
    await api(`/api/users/${id}`, { method: 'DELETE' });
    toast('Rep deleted!');
    await loadReps();
    await loadUsers();
  } catch (err) {
    toast(err.message);
  }
};

async function loadUsers() {
  const data = await api('/api/users');
  $('usersBody').innerHTML = data.users
    .map((u) => `
      <tr>
        <td><strong>${esc(u.name)}</strong></td>
        <td>${esc(u.phone)}</td>
        <td>${esc(u.email || '—')}</td>
        <td><span class="badge ${u.role === 'admin' ? 'badge-blue' : 'badge-gray'}">${esc(u.role)}</span></td>
        <td>${esc(u.territory || '—')}</td>
        <td><span class="badge ${u.active ? 'badge-green' : 'badge-red'}">${u.active ? 'Active' : 'Inactive'}</span></td>
        <td style="display:flex;gap:6px;flex-wrap:wrap">
          ${u.role !== 'admin' ? `<button class="btn btn-sm" onclick="toggleUserActive('${esc(u.id)}', ${!u.active})">${u.active ? 'Disable' : 'Enable'}</button><button class="btn btn-danger btn-sm" onclick="deleteUser('${esc(u.id)}','${esc(u.name)}')">Delete</button>` : '<span class="muted">Protected</span>'}
        </td>
      </tr>
    `)
    .join('');
}

// ---------------- PHARMACISTS & QUERIES ----------------
if ($('queryStatusFilter')) {
  $('queryStatusFilter').addEventListener('change', loadPharmacistsAndQueries);
}

window.openQueryChat = async (id) => {
  try {
    const data = await api(`/api/queries/${id}`);
    const q = data.query;
    const msgs = q.messages || [];

    const bubbles = msgs.map((m) => {
      const isAdmin = m.sender_role === 'admin';
      return `
        <div style="display:flex;flex-direction:column;align-items:${isAdmin ? 'flex-end' : 'flex-start'};margin-bottom:10px">
          <div style="font-size:11px;color:var(--muted);margin-bottom:2px">${esc(m.sender_name || (isAdmin ? 'Admin' : 'Pharmacist'))} · ${fmtTime(m.created_at)}</div>
          <div style="max-width:82%;padding:10px 13px;border-radius:12px;font-size:13px;background:${isAdmin ? 'var(--blue)' : '#eef5f7'};color:${isAdmin ? '#fff' : 'var(--text)'}">${esc(m.text)}</div>
        </div>
      `;
    }).join('') || '<p class="muted">No messages yet.</p>';

    openModal(`
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px">
        <div>
          <strong style="color:var(--ink);font-size:16px">${esc(q.subject)}</strong>
          <div class="muted">${esc(q.user_name || 'Pharmacist')} · ${esc(q.store_name)} · ${esc(q.category)}</div>
        </div>
        <button class="btn btn-sm" onclick="closeModal()">Close</button>
      </div>
      <div id="chatScrollBox" style="max-height:280px;overflow-y:auto;padding:12px;background:#fafdfd;border:1px solid var(--line);border-radius:10px;margin-bottom:12px">
        ${bubbles}
      </div>
      <form id="qChatForm">
        <div style="display:grid;grid-template-columns:150px 1fr;gap:8px;margin-bottom:8px;align-items:center">
          <select id="qChatStatus">
            <option value="open" ${q.status === 'open' ? 'selected' : ''}>Open</option>
            <option value="in_progress" ${q.status === 'in_progress' ? 'selected' : ''}>In Progress</option>
            <option value="resolved" ${q.status === 'resolved' ? 'selected' : ''}>Resolved</option>
          </select>
          <input id="qChatText" type="text" placeholder="Type reply message...">
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end">
          <button type="button" id="qSaveStatusBtn" class="btn btn-sm">Update Status Only</button>
          <button type="submit" class="btn btn-primary btn-sm">Send Message</button>
        </div>
      </form>
    `);

    const box = $('chatScrollBox');
    if (box) box.scrollTop = box.scrollHeight;

    $('qSaveStatusBtn').addEventListener('click', async () => {
      try {
        await api(`/api/queries/${id}`, {
          method: 'PATCH',
          body: { status: $('qChatStatus').value },
        });
        toast('Status updated!');
        await openQueryChat(id);
        await loadPharmacistsAndQueries();
      } catch (err) {
        toast(err.message);
      }
    });

    $('qChatForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = $('qChatText').value.trim();
      if (!text) return toast('Enter a message first.');
      try {
        await api(`/api/queries/${id}/messages`, {
          method: 'POST',
          body: { text, status: $('qChatStatus').value },
        });
        await openQueryChat(id);
        await loadPharmacistsAndQueries();
      } catch (err) {
        toast(err.message);
      }
    });
  } catch (err) {
    toast(err.message);
  }
};

window.deleteQuery = async (id) => {
  if (!confirm('Delete this query?')) return;
  try {
    await api(`/api/queries/${id}`, { method: 'DELETE' });
    toast('Query deleted!');
    await loadPharmacistsAndQueries();
  } catch (err) {
    toast(err.message);
  }
};

async function loadPharmacistsAndQueries() {
  const st = $('queryStatusFilter') ? $('queryStatusFilter').value : '';
  const [qData, uData] = await Promise.all([
    api(`/api/queries${st ? '?status=' + encodeURIComponent(st) : ''}`),
    api('/api/users'),
  ]);

  $('queriesBody').innerHTML = qData.queries.length
    ? qData.queries
        .map((q) => {
          const gps = q.lat != null ? `<a href="https://maps.google.com/?q=${q.lat},${q.lon}" target="_blank" style="color:var(--blue)">Map</a>` : '<span class="muted">—</span>';
          const photo = q.photo_url ? `<img src="${esc(q.photo_url)}" class="thumb" onclick="showPhoto('${esc(q.photo_url)}','${esc(q.store_name)} Query Photo')">` : '';
          return `
            <tr>
              <td>${fmtTime(q.created_at)}</td>
              <td><strong>${esc(q.user_name)}</strong><br><span class="muted">${esc(q.store_name)} · ${esc(q.user_phone)}</span></td>
              <td><span class="badge badge-blue">${esc(q.category)}</span><br><span class="badge ${q.priority === 'urgent' ? 'badge-red' : 'badge-gray'}" style="margin-top:4px">${esc(q.priority)}</span></td>
              <td><strong>${esc(q.subject)}</strong><br><span class="muted">${esc(q.message)}</span></td>
              <td>${photo} ${gps}</td>
              <td><span class="badge ${q.status === 'resolved' ? 'badge-green' : q.status === 'in_progress' ? 'badge-blue' : 'badge-amber'}">${esc(q.status.replace('_', ' '))}</span>${q.admin_reply ? `<br><span class="muted">${esc(q.admin_reply)}</span>` : ''}</td>
              <td style="display:flex;gap:6px;flex-wrap:wrap">
                <button class="btn btn-primary btn-sm" onclick="openQueryChat('${esc(q.id)}')">Chat (${(q.messages || []).length})</button>
                <button class="btn btn-danger btn-sm" onclick="deleteQuery('${esc(q.id)}')">Delete</button>
              </td>
            </tr>
          `;
        })
        .join('')
    : '<tr><td colspan="7" class="muted">No pharmacist queries submitted yet.</td></tr>';

  const pharmacists = uData.users.filter((u) => u.role === 'pharmacist');
  $('pharmacistsListBody').innerHTML = pharmacists.length
    ? pharmacists
        .map((p) => `
          <tr>
            <td><strong>${esc(p.name)}</strong></td>
            <td>${esc(p.phone)}</td>
            <td>${esc(p.territory || '—')}</td>
            <td><span class="badge ${p.active ? 'badge-green' : 'badge-red'}">${p.active ? 'Active' : 'Inactive'}</span></td>
          </tr>
        `)
        .join('')
    : '<tr><td colspan="4" class="muted">No pharmacist accounts created yet. Create one in Team &amp; Reps.</td></tr>';
}

// ---------------- REMOTE LIVE SUPPORT (USER-ACCEPTED WEBRTC) ----------------
let supportSocket = null;
let activeSupportSessionId = null;
let supportPc = null;

function initSupportSocket() {
  if (typeof io === 'undefined' || supportSocket || !state.token) return;
  supportSocket = io({ auth: { token: state.token } });

  supportSocket.on('device:status', () => {
    if (state.tab === 'support') loadSupport();
  });

  supportSocket.on('support:response', ({ session_id, action }) => {
    if (session_id !== activeSupportSessionId) return;
    if (action === 'reject') {
      $('supportStatus').textContent = 'Support request was rejected by the device user.';
      cleanupSupportPeer();
      if (state.tab === 'support') loadSupport();
    } else if (action === 'accept') {
      $('supportStatus').textContent = 'User accepted! Establishing encrypted WebRTC stream...';
      supportSocket.emit('support:join', { session_id });
    }
  });

  supportSocket.on('webrtc:offer', async ({ session_id, sdp }) => {
    if (session_id !== activeSupportSessionId) return;
    try {
      cleanupPeerOnly();
      supportPc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      supportPc.ontrack = (ev) => {
        const video = $('supportVideo');
        if (ev.streams && ev.streams[0]) {
          video.srcObject = ev.streams[0];
        } else {
          if (!video.srcObject) video.srcObject = new MediaStream();
          video.srcObject.addTrack(ev.track);
        }
        $('supportStatus').textContent = 'Live encrypted support stream active (No recording).';
        $('endSupportBtn').classList.remove('hidden');
      };
      supportPc.onicecandidate = (ev) => {
        if (ev.candidate && supportSocket) {
          supportSocket.emit('webrtc:ice', { session_id, candidate: ev.candidate });
        }
      };
      await supportPc.setRemoteDescription(new RTCSessionDescription(sdp));
      const answer = await supportPc.createAnswer();
      await supportPc.setLocalDescription(answer);
      supportSocket.emit('webrtc:answer', { session_id, sdp: answer });
    } catch (err) {
      $('supportStatus').textContent = 'WebRTC error: ' + err.message;
    }
  });

  supportSocket.on('webrtc:ice', async ({ session_id, candidate }) => {
    if (session_id !== activeSupportSessionId || !supportPc) return;
    try {
      await supportPc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {}
  });

  supportSocket.on('support:ended', ({ session_id, reason }) => {
    if (session_id === activeSupportSessionId) {
      $('supportStatus').textContent = `Session ended (${reason || 'closed'}).`;
      cleanupSupportPeer();
    }
    if (state.tab === 'support') loadSupport();
  });
}

function cleanupPeerOnly() {
  if (supportPc) {
    supportPc.close();
    supportPc = null;
  }
  const v = $('supportVideo');
  if (v && v.srcObject) {
    v.srcObject.getTracks().forEach((t) => t.stop());
    v.srcObject = null;
  }
}

function cleanupSupportPeer() {
  cleanupPeerOnly();
  activeSupportSessionId = null;
  $('endSupportBtn').classList.add('hidden');
}

window.requestSupport = async (deviceId, mediaType) => {
  try {
    const data = await api('/api/support/request', {
      method: 'POST',
      body: { device_id: deviceId, media_type: mediaType },
    });
    activeSupportSessionId = data.session.id;
    $('supportStatus').textContent = 'Incoming support request sent. Waiting for user to tap Accept on phone...';
    $('endSupportBtn').classList.remove('hidden');
    if (supportSocket) supportSocket.emit('support:join', { session_id: activeSupportSessionId });
    toast('Support request sent to device!');
    await loadSupport();
  } catch (err) {
    toast(err.message);
  }
};

$('endSupportBtn').addEventListener('click', async () => {
  if (!activeSupportSessionId) return;
  try {
    await api(`/api/support/${activeSupportSessionId}/end`, {
      method: 'POST',
      body: { reason: 'Ended by admin' },
    });
    cleanupSupportPeer();
    $('supportStatus').textContent = 'Support session terminated.';
    await loadSupport();
  } catch (err) {
    toast(err.message);
  }
});

async function loadSupport() {
  const [devData, sessData] = await Promise.all([
    api('/api/devices'),
    api('/api/support/sessions'),
  ]);

  $('devicesBody').innerHTML = devData.devices.length
    ? devData.devices
        .map((d) => `
          <tr>
            <td><strong>${esc(d.rep_name)}</strong><br><span class="muted">${esc(d.device_name)} · ${esc(d.platform)} ${esc(d.os_version || '')}</span></td>
            <td><span class="badge ${d.online ? 'badge-green' : 'badge-gray'}">${d.online ? 'Online' : 'Offline'}</span></td>
            <td>${fmtTime(d.last_seen_at)}</td>
            <td style="display:flex;gap:6px;flex-wrap:wrap">
              <button class="btn btn-primary btn-sm" ${d.online ? '' : 'disabled'} onclick="requestSupport('${esc(d.id)}','both')">Video + Audio</button>
              <button class="btn btn-sm" ${d.online ? '' : 'disabled'} onclick="requestSupport('${esc(d.id)}','audio')">Audio Only</button>
            </td>
          </tr>
        `)
        .join('')
    : '<tr><td colspan="4" class="muted">No Android devices registered yet. Sign into the app to register a device.</td></tr>';

  $('supportLogBody').innerHTML = sessData.sessions.length
    ? sessData.sessions
        .map((s) => `
          <tr>
            <td>${fmtTime(s.created_at)}</td>
            <td><strong>${esc(s.rep_name)}</strong><br><span class="muted">${esc(s.device_name)}</span></td>
            <td>${esc(s.admin_name)}</td>
            <td><span class="badge badge-blue">${esc(s.media_type)}</span></td>
            <td><span class="badge ${s.status === 'active' ? 'badge-green' : s.status === 'rejected' ? 'badge-red' : 'badge-gray'}">${esc(s.status)}</span></td>
            <td class="muted">${esc(s.end_reason || (s.ended_at ? 'Completed' : '—'))}</td>
          </tr>
        `)
        .join('')
    : '<tr><td colspan="6" class="muted">No support sessions recorded yet.</td></tr>';
}

// Auto-login if token exists (without flashing login screen or logging out on temporary network error)
(async function boot() {
  if (!state.token) return;
  $('authScreen').classList.add('hidden');
  $('appShell').classList.remove('hidden');
  try {
    const me = await api('/api/auth/me');
    if (me.user.role === 'admin') {
      state.user = me.user;
      await enterApp();
    } else {
      logout();
    }
  } catch (err) {
    if (state.token) {
      toast('Reconnecting to server... ' + err.message);
    }
  }
})();
