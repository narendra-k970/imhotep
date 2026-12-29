const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

const TEST_DB = path.join(__dirname, '..', 'data', 'test_imhotep.sqlite');
process.env.IMHOTEP_DB = TEST_DB;

if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);

const { initDb, currentMonthIST, todayIST } = require('../src/db');
const { createServer } = require('../src/server');

async function runTests() {
  await initDb();
  const { server } = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Health & Dashboard UI
    const health = await fetch(`${base}/api/health`).then((r) => r.json());
    assert.strictEqual(health.ok, true);

    const htmlRes = await fetch(`${base}/`);
    assert.strictEqual(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert(html.includes('Imhotep Field Operations'));

    // 2. Admin login
    const adminLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'admin@imhotep.in', password: 'Admin@123456' }),
    }).then((r) => r.json());
    assert(adminLogin.token);
    assert.strictEqual(adminLogin.user.role, 'admin');
    const adminHdr = { Authorization: `Bearer ${adminLogin.token}`, 'Content-Type': 'application/json' };

    // 3. Create new Rep
    const repRes = await fetch(`${base}/api/users`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({
        name: 'Vikram Test Rep',
        phone: '9000000001',
        territory: 'Central Zone',
        password: 'TestRep@123',
        role: 'rep',
      }),
    });
    assert.strictEqual(repRes.status, 201);
    const { user: rep } = await repRes.json();

    // 4. Rep login
    const repLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '9000000001', password: 'TestRep@123' }),
    }).then((r) => r.json());
    assert(repLogin.token);
    const repHdr = { Authorization: `Bearer ${repLogin.token}` };

    // 5. Admin assigns day-wise route plan
    const today = todayIST();
    const routeRes = await fetch(`${base}/api/routes`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({
        rep_id: rep.id,
        route_date: today,
        title: 'Central Pharma Beat',
        stops: [
          { outlet_name: 'MedPlus Central', outlet_type: 'Pharmacy', address: 'MG Road', contact_person: 'Amit' },
          { outlet_name: 'City Hospital', outlet_type: 'Hospital', address: 'Station Road', contact_person: 'Dr. Rao' },
        ],
      }),
    });
    assert.strictEqual(routeRes.status, 201);
    const { route } = await routeRes.json();
    assert.strictEqual(route.stops.length, 2);

    // Rep fetches assigned route & starts beat
    const myRoutes = await fetch(`${base}/api/routes/my?date=${today}`, { headers: repHdr }).then((r) => r.json());
    assert.strictEqual(myRoutes.routes.length, 1);
    assert.strictEqual(myRoutes.routes[0].stops[0].outlet_name, 'MedPlus Central');

    const startBeatRes = await fetch(`${base}/api/routes/${route.id}/start`, { method: 'POST', headers: repHdr }).then((r) => r.json());
    assert.strictEqual(startBeatRes.route.status, 'in_progress');
    assert(startBeatRes.route.started_at);

    // 6. Rep attendance check-in with selfie + GPS
    const pngStub = new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: 'image/png' });
    const attForm = new FormData();
    attForm.append('lat', '28.6139');
    attForm.append('lon', '77.2090');
    attForm.append('accuracy', '10');
    attForm.append('selfie', pngStub, 'selfie.png');

    const attRes = await fetch(`${base}/api/attendance/check-in`, {
      method: 'POST',
      headers: repHdr,
      body: attForm,
    });
    assert.strictEqual(attRes.status, 201);
    const { attendance } = await attRes.json();
    assert(attendance.selfie_url.startsWith('/uploads/selfies/'));

    // 7. Rep sends GPS points & Admin checks live tracking
    const gpsRes = await fetch(`${base}/api/tracking/points`, {
      method: 'POST',
      headers: { ...repHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        points: [
          { lat: 28.6150, lon: 77.2110, accuracy: 8, speed: 15 },
          { lat: 28.6180, lon: 77.2150, accuracy: 9, speed: 20 },
        ],
      }),
    });
    assert.strictEqual(gpsRes.status, 201);
    const gpsData = await gpsRes.json();
    assert.strictEqual(gpsData.accepted, 2);

    const live = await fetch(`${base}/api/tracking/live`, { headers: adminHdr }).then((r) => r.json());
    const foundRep = live.live.find((x) => x.id === rep.id);
    assert(foundRep && foundRep.latest_point.lat === 28.6180);

    // End beat & verify beat-specific GPS trail is saved
    const endBeatRes = await fetch(`${base}/api/routes/${route.id}/end`, { method: 'POST', headers: repHdr }).then((r) => r.json());
    assert.strictEqual(endBeatRes.route.status, 'completed');
    const beatTrail = await fetch(`${base}/api/tracking/route?routePlanId=${route.id}`, { headers: adminHdr }).then((r) => r.json());
    assert.strictEqual(beatTrail.points.length, 2);

    // 8. Rep logs visit with store photo & route_stop_id
    const visitForm = new FormData();
    visitForm.append('company_name', 'MedPlus Central');
    visitForm.append('person_met', 'Amit Gupta');
    visitForm.append('category', 'Pharmacy');
    visitForm.append('notes', 'Placed order for 20 units');
    visitForm.append('lat', '28.6180');
    visitForm.append('lon', '77.2150');
    visitForm.append('route_stop_id', route.stops[0].id);
    visitForm.append('photo', pngStub, 'store.png');

    const visitRes = await fetch(`${base}/api/visits`, {
      method: 'POST',
      headers: repHdr,
      body: visitForm,
    });
    assert.strictEqual(visitRes.status, 201);
    const { visit } = await visitRes.json();
    assert(visit.photo_url.startsWith('/uploads/visits/'));

    // 9. Admin sets monthly target (100000) -> Rep books order (25000) -> Remaining target auto-decrements to 75000
    const month = currentMonthIST();
    const tgtRes = await fetch(`${base}/api/targets`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({ rep_id: rep.id, target_month: month, target_amount: 100000 }),
    });
    assert.strictEqual(tgtRes.status, 200);

    const ordRes = await fetch(`${base}/api/orders`, {
      method: 'POST',
      headers: { ...repHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        company_name: 'MedPlus Central',
        sku: 'IMH-100',
        qty: 50,
        unit_price: 500,
        visit_id: visit.id,
        order_month: month,
      }),
    });
    assert.strictEqual(ordRes.status, 201);
    const ordData = await ordRes.json();
    assert.strictEqual(ordData.order.total_amount, 25000);
    assert.strictEqual(ordData.target.achieved_amount, 25000);
    assert.strictEqual(ordData.target.remaining_amount, 75000);
    assert.strictEqual(ordData.target.completion_pct, 25);

    // 10. Rep logs payment
    const payRes = await fetch(`${base}/api/payments`, {
      method: 'POST',
      headers: { ...repHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        company_name: 'MedPlus Central',
        amount: 15000,
        mode: 'upi',
        reference_no: 'UPI998877',
        order_id: ordData.order.id,
      }),
    });
    assert.strictEqual(payRes.status, 201);

    // 11. Admin dashboard summary
    const summary = await fetch(`${base}/api/dashboard/summary?date=${today}&month=${month}`, {
      headers: adminHdr,
    }).then((r) => r.json());
    assert(summary.kpis.on_duty_now >= 1);
    assert(summary.kpis.orders_month_amount >= 25000);

    // 12. Remote Live Support (User-Accepted) workflow
    const devRes = await fetch(`${base}/api/devices/register`, {
      method: 'POST',
      headers: { ...repHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({ device_id: 'and-test-123', device_name: 'Pixel Test', os_version: '14' }),
    });
    assert.strictEqual(devRes.status, 200);

    const reqSupp = await fetch(`${base}/api/support/request`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({ device_id: 'and-test-123', media_type: 'both' }),
    });
    assert.strictEqual(reqSupp.status, 201);
    const { session: sess1 } = await reqSupp.json();
    assert.strictEqual(sess1.status, 'requested');

    const rejectRes = await fetch(`${base}/api/support/${sess1.id}/respond`, {
      method: 'POST',
      headers: { ...repHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reject' }),
    }).then((r) => r.json());
    assert.strictEqual(rejectRes.session.status, 'rejected');

    const reqSupp2 = await fetch(`${base}/api/support/request`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({ device_id: 'and-test-123', media_type: 'audio' }),
    }).then((r) => r.json());

    const acceptRes = await fetch(`${base}/api/support/${reqSupp2.session.id}/respond`, {
      method: 'POST',
      headers: { ...repHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'accept' }),
    }).then((r) => r.json());
    assert.strictEqual(acceptRes.session.status, 'active');

    const endRes = await fetch(`${base}/api/support/${reqSupp2.session.id}/end`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({ reason: 'Diagnostics complete' }),
    }).then((r) => r.json());
    assert.strictEqual(endRes.session.status, 'ended');

    const sessLog = await fetch(`${base}/api/support/sessions`, { headers: adminHdr }).then((r) => r.json());
    assert(sessLog.sessions.length >= 2);

    // 13. Delete test route and test rep
    const delRoute = await fetch(`${base}/api/routes/${route.id}`, { method: 'DELETE', headers: adminHdr });
    assert.strictEqual(delRoute.status, 200);

    const delRep = await fetch(`${base}/api/users/${rep.id}`, { method: 'DELETE', headers: adminHdr });
    assert.strictEqual(delRep.status, 200);

    // 14. Pharmacist role + Query workflow
    const pharmRes = await fetch(`${base}/api/users`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({
        name: 'Anil Pharmacist',
        phone: '9000000002',
        territory: 'Apollo Sector 63',
        password: 'Pharm@123',
        role: 'pharmacist',
      }),
    });
    assert.strictEqual(pharmRes.status, 201);
    const { user: pharm } = await pharmRes.json();

    const pharmLogin = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '9000000002', password: 'Pharm@123' }),
    }).then((r) => r.json());
    const pharmHdr = { Authorization: `Bearer ${pharmLogin.token}` };

    const qForm = new FormData();
    qForm.append('store_name', 'Apollo Sector 63');
    qForm.append('category', 'Medicine Availability');
    qForm.append('priority', 'urgent');
    qForm.append('subject', 'Need Cardio-500');
    qForm.append('message', 'Out of stock, need 20 boxes today.');
    qForm.append('photo', pngStub, 'shelf.png');

    const qCreate = await fetch(`${base}/api/queries`, { method: 'POST', headers: pharmHdr, body: qForm });
    assert.strictEqual(qCreate.status, 201);
    const { query } = await qCreate.json();
    assert(query.photo_url.startsWith('/uploads/queries/'));
    assert.strictEqual(query.messages.length, 1);

    // Admin replies in chat
    const admMsg = await fetch(`${base}/api/queries/${query.id}/messages`, {
      method: 'POST',
      headers: adminHdr,
      body: JSON.stringify({ text: 'Checking stock at Noida godown.' }),
    }).then((r) => r.json());
    assert.strictEqual(admMsg.query.messages.length, 2);
    assert.strictEqual(admMsg.query.status, 'in_progress');

    // Pharmacist sends follow-up message in same chat
    const phMsg = await fetch(`${base}/api/queries/${query.id}/messages`, {
      method: 'POST',
      headers: { ...pharmHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Okay, please confirm dispatch time.' }),
    }).then((r) => r.json());
    assert.strictEqual(phMsg.query.messages.length, 3);

    const qReply = await fetch(`${base}/api/queries/${query.id}`, {
      method: 'PATCH',
      headers: adminHdr,
      body: JSON.stringify({ status: 'resolved', admin_reply: 'Dispatched from Noida godown.' }),
    }).then((r) => r.json());
    assert.strictEqual(qReply.query.status, 'resolved');

    // Pharmacist cannot send after resolved
    const closedRes = await fetch(`${base}/api/queries/${query.id}/messages`, {
      method: 'POST',
      headers: { ...pharmHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'One more thing' }),
    });
    assert.strictEqual(closedRes.status, 400);

    const delPharm = await fetch(`${base}/api/users/${pharm.id}`, { method: 'DELETE', headers: adminHdr });
    assert.strictEqual(delPharm.status, 200);

    console.log('ALL TESTS PASSED: Auth, Users, Routes, Attendance, GPS, Visits, Orders, Payments, Targets, Support, Pharmacist Queries & Delete.');
  } finally {
    server.close();
    if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
