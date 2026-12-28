const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const {
  initDb,
  queryAll,
  queryOne,
  run,
  saveDb,
  currentMonthIST,
  todayIST,
} = require('./db');
const {
  JWT_SECRET,
  signToken,
  requireAuth,
  requireAdmin,
  createUploader,
} = require('./auth');

const uploadSelfie = createUploader('selfies');
const uploadVisit = createUploader('visits');
const uploadPayment = createUploader('payments');

function createApp(ioRef = null) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'imhotep-field-backend', time: Date.now() });
  });

  // ---------------- AUTH ----------------
  app.post('/api/auth/login', (req, res) => {
    const { identifier, phone, email, password } = req.body || {};
    const loginId = String(identifier || phone || email || '').trim();
    if (!loginId || !password) {
      return res.status(400).json({ error: 'Phone/email and password are required' });
    }
    const user = queryOne(
      'SELECT * FROM users WHERE (phone = ? OR lower(email) = lower(?)) LIMIT 1',
      [loginId, loginId]
    );
    if (!user || !user.active || !bcrypt.compareSync(String(password), user.password_hash)) {
      return res.status(401).json({ error: 'Invalid credentials or inactive account' });
    }
    const token = signToken(user);
    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        email: user.email,
        role: user.role,
        territory: user.territory,
      },
    });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  // ---------------- USERS (ADMIN) ----------------
  app.get('/api/users', requireAuth, requireAdmin, (_req, res) => {
    const users = queryAll(
      'SELECT id, name, phone, email, role, territory, active, created_at FROM users ORDER BY role ASC, name ASC'
    );
    res.json({ users });
  });

  app.post('/api/users', requireAuth, requireAdmin, (req, res) => {
    const { name, phone, email, password, role = 'rep', territory = '' } = req.body || {};
    if (!name || !phone || !password || String(password).length < 6) {
      return res.status(400).json({ error: 'Name, phone, and password (min 6 chars) are required' });
    }
    if (!['admin', 'rep'].includes(role)) {
      return res.status(400).json({ error: 'Role must be admin or rep' });
    }
    const exists = queryOne(
      'SELECT id FROM users WHERE phone = ? OR (email IS NOT NULL AND lower(email) = lower(?))',
      [String(phone).trim(), String(email || '').trim()]
    );
    if (exists) {
      return res.status(409).json({ error: 'User with this phone or email already exists' });
    }
    const id = uuidv4();
    const now = Date.now();
    run(
      'INSERT INTO users (id, name, phone, email, password_hash, role, territory, active, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [
        id,
        String(name).trim(),
        String(phone).trim(),
        email ? String(email).trim() : null,
        bcrypt.hashSync(String(password), 10),
        role,
        String(territory || '').trim(),
        1,
        now,
      ]
    );
    res.status(201).json({
      user: { id, name: String(name).trim(), phone: String(phone).trim(), email: email || null, role, territory, active: 1, created_at: now },
    });
  });

  app.patch('/api/users/:id', requireAuth, requireAdmin, (req, res) => {
    const existing = queryOne('SELECT * FROM users WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'User not found' });

    const { name, territory, active, password } = req.body || {};
    const nextName = name !== undefined ? String(name).trim() : existing.name;
    const nextTerritory = territory !== undefined ? String(territory).trim() : existing.territory;
    const nextActive = active !== undefined ? (active ? 1 : 0) : existing.active;
    const nextHash = password && String(password).length >= 6 ? bcrypt.hashSync(String(password), 10) : existing.password_hash;

    run(
      'UPDATE users SET name = ?, territory = ?, active = ?, password_hash = ? WHERE id = ?',
      [nextName, nextTerritory, nextActive, nextHash, existing.id]
    );
    res.json({ ok: true });
  });

  app.delete('/api/users/:id', requireAuth, requireAdmin, (req, res) => {
    const existing = queryOne('SELECT * FROM users WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'User not found' });
    if (existing.role === 'admin' || existing.id === req.user.id) {
      return res.status(400).json({ error: 'Cannot delete admin account' });
    }
    const uid = existing.id;
    run('DELETE FROM support_sessions WHERE rep_id = ?', [uid], false);
    run('DELETE FROM devices WHERE rep_id = ?', [uid], false);
    run('DELETE FROM payments WHERE rep_id = ?', [uid], false);
    run('DELETE FROM orders WHERE rep_id = ?', [uid], false);
    run('DELETE FROM visits WHERE rep_id = ?', [uid], false);
    run('DELETE FROM gps_points WHERE rep_id = ?', [uid], false);
    run('DELETE FROM attendance WHERE rep_id = ?', [uid], false);
    run('DELETE FROM targets WHERE rep_id = ?', [uid], false);
    run('DELETE FROM route_stops WHERE route_plan_id IN (SELECT id FROM route_plans WHERE rep_id = ?)', [uid], false);
    run('DELETE FROM route_plans WHERE rep_id = ?', [uid], false);
    run('DELETE FROM users WHERE id = ?', [uid]);
    res.json({ ok: true });
  });

  // ---------------- ROUTE PLANS (DAY-WISE) ----------------
  function attachStops(plans) {
    return plans.map((p) => {
      const stops = queryAll('SELECT * FROM route_stops WHERE route_plan_id = ? ORDER BY seq ASC', [p.id]);
      return { ...p, stops };
    });
  }

  app.get('/api/routes', requireAuth, (req, res) => {
    const date = req.query.date ? String(req.query.date) : null;
    const repId = req.user.role === 'admin' ? (req.query.repId ? String(req.query.repId) : null) : req.user.id;

    let sql = `
      SELECT rp.*, u.name AS rep_name, u.territory AS rep_territory
      FROM route_plans rp
      JOIN users u ON u.id = rp.rep_id
      WHERE 1=1
    `;
    const params = [];
    if (date) { sql += ' AND rp.route_date = ?'; params.push(date); }
    if (repId) { sql += ' AND rp.rep_id = ?'; params.push(repId); }
    sql += ' ORDER BY rp.route_date DESC, rp.created_at DESC';

    const plans = queryAll(sql, params);
    res.json({ routes: attachStops(plans) });
  });

  app.get('/api/routes/my', requireAuth, (req, res) => {
    const date = req.query.date ? String(req.query.date) : todayIST();
    const plans = queryAll(
      'SELECT * FROM route_plans WHERE rep_id = ? AND route_date = ? ORDER BY created_at DESC',
      [req.user.id, date]
    );
    res.json({ date, routes: attachStops(plans) });
  });

  app.post('/api/routes', requireAuth, requireAdmin, (req, res) => {
    const { rep_id, route_date, title, notes = '', stops = [] } = req.body || {};
    if (!rep_id || !route_date || !title || !Array.isArray(stops) || stops.length === 0) {
      return res.status(400).json({ error: 'rep_id, route_date, title, and at least one stop are required' });
    }
    const rep = queryOne("SELECT id FROM users WHERE id = ? AND role = 'rep'", [rep_id]);
    if (!rep) return res.status(404).json({ error: 'Rep user not found' });

    const planId = uuidv4();
    const now = Date.now();
    run(
      'INSERT INTO route_plans (id, rep_id, route_date, title, notes, status, started_at, ended_at, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [planId, rep_id, String(route_date), String(title).trim(), String(notes || '').trim(), 'assigned', null, null, req.user.id, now],
      false
    );

    stops.forEach((s, idx) => {
      run(
        'INSERT INTO route_stops (id, route_plan_id, seq, outlet_name, outlet_type, address, lat, lon, contact_person, status, visited_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        [
          uuidv4(),
          planId,
          idx + 1,
          String(s.outlet_name || `Stop ${idx + 1}`).trim(),
          String(s.outlet_type || 'Pharmacy').trim(),
          String(s.address || '').trim(),
          s.lat !== undefined && s.lat !== '' ? Number(s.lat) : null,
          s.lon !== undefined && s.lon !== '' ? Number(s.lon) : null,
          String(s.contact_person || '').trim(),
          'pending',
          null,
        ],
        false
      );
    });
    saveDb();

    const created = attachStops(queryAll('SELECT * FROM route_plans WHERE id = ?', [planId]))[0];
    res.status(201).json({ route: created });
  });

  app.patch('/api/routes/stops/:stopId', requireAuth, (req, res) => {
    const stop = queryOne(
      `SELECT rs.*, rp.rep_id FROM route_stops rs JOIN route_plans rp ON rp.id = rs.route_plan_id WHERE rs.id = ?`,
      [req.params.stopId]
    );
    if (!stop) return res.status(404).json({ error: 'Route stop not found' });
    if (req.user.role !== 'admin' && stop.rep_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const { status } = req.body || {};
    if (!['pending', 'visited', 'skipped'].includes(status)) {
      return res.status(400).json({ error: 'Invalid stop status' });
    }
    const visitedAt = status === 'visited' ? Date.now() : null;
    run('UPDATE route_stops SET status = ?, visited_at = ? WHERE id = ?', [status, visitedAt, stop.id], false);

    const remaining = queryOne(
      "SELECT COUNT(*) AS cnt FROM route_stops WHERE route_plan_id = ? AND status = 'pending'",
      [stop.route_plan_id]
    );
    const planStatus = remaining && remaining.cnt === 0 ? 'completed' : 'in_progress';
    run('UPDATE route_plans SET status = ? WHERE id = ?', [planStatus, stop.route_plan_id]);

    res.json({ ok: true, plan_status: planStatus });
  });

  app.delete('/api/routes/:id', requireAuth, requireAdmin, (req, res) => {
    const plan = queryOne('SELECT id FROM route_plans WHERE id = ?', [req.params.id]);
    if (!plan) return res.status(404).json({ error: 'Route plan not found' });
    run('DELETE FROM route_stops WHERE route_plan_id = ?', [plan.id], false);
    run('DELETE FROM route_plans WHERE id = ?', [plan.id]);
    res.json({ ok: true });
  });

  app.post('/api/routes/:id/start', requireAuth, (req, res) => {
    const plan = queryOne('SELECT * FROM route_plans WHERE id = ?', [req.params.id]);
    if (!plan) return res.status(404).json({ error: 'Route plan not found' });
    if (req.user.role !== 'admin' && plan.rep_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const now = Date.now();
    // End any other in_progress route for this rep so the previous route remains cleanly saved
    run(
      "UPDATE route_plans SET status = 'completed', ended_at = COALESCE(ended_at, ?) WHERE rep_id = ? AND id != ? AND status = 'in_progress'",
      [now, plan.rep_id, plan.id],
      false
    );
    run(
      "UPDATE route_plans SET status = 'in_progress', started_at = COALESCE(started_at, ?) WHERE id = ?",
      [now, plan.id]
    );
    const updated = attachStops(queryAll('SELECT * FROM route_plans WHERE id = ?', [plan.id]))[0];
    res.json({ route: updated });
  });

  app.post('/api/routes/:id/end', requireAuth, (req, res) => {
    const plan = queryOne('SELECT * FROM route_plans WHERE id = ?', [req.params.id]);
    if (!plan) return res.status(404).json({ error: 'Route plan not found' });
    if (req.user.role !== 'admin' && plan.rep_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const now = Date.now();
    run(
      "UPDATE route_plans SET status = 'completed', ended_at = ? WHERE id = ?",
      [now, plan.id]
    );
    const updated = attachStops(queryAll('SELECT * FROM route_plans WHERE id = ?', [plan.id]))[0];
    res.json({ route: updated });
  });

  // ---------------- ATTENDANCE (LOCATION + SELFIE) ----------------
  app.post('/api/attendance/check-in', requireAuth, uploadSelfie.single('selfie'), (req, res) => {
    const { lat, lon, accuracy, notes = '', work_date } = req.body || {};
    const date = work_date ? String(work_date) : todayIST();

    const activeShift = queryOne(
      "SELECT id FROM attendance WHERE rep_id = ? AND status = 'on_duty' LIMIT 1",
      [req.user.id]
    );
    if (activeShift) {
      return res.status(409).json({ error: 'Already checked in. Please check out first.', attendance_id: activeShift.id });
    }

    const id = uuidv4();
    const now = Date.now();
    const selfieUrl = req.file ? `/uploads/selfies/${req.file.filename}` : '';
    const numLat = lat !== undefined && lat !== '' ? Number(lat) : null;
    const numLon = lon !== undefined && lon !== '' ? Number(lon) : null;
    const numAcc = accuracy !== undefined && accuracy !== '' ? Number(accuracy) : null;

    run(
      `INSERT INTO attendance (id, rep_id, work_date, check_in_at, check_in_lat, check_in_lon, check_in_acc, selfie_url, check_out_at, check_out_lat, check_out_lon, status, notes)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, req.user.id, date, now, numLat, numLon, numAcc, selfieUrl, null, null, null, 'on_duty', String(notes || '').trim()]
    );

    if (numLat !== null && numLon !== null) {
      run(
        'INSERT INTO gps_points (id, rep_id, attendance_id, route_plan_id, lat, lon, accuracy, speed, recorded_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [uuidv4(), req.user.id, id, null, numLat, numLon, numAcc || 0, 0, now, now]
      );
    }

    res.status(201).json({
      attendance: queryOne('SELECT * FROM attendance WHERE id = ?', [id]),
    });
  });

  app.post('/api/attendance/check-out', requireAuth, (req, res) => {
    const { lat, lon, notes } = req.body || {};
    const activeShift = queryOne(
      "SELECT * FROM attendance WHERE rep_id = ? AND status = 'on_duty' ORDER BY check_in_at DESC LIMIT 1",
      [req.user.id]
    );
    if (!activeShift) {
      return res.status(404).json({ error: 'No active check-in found' });
    }
    const now = Date.now();
    const numLat = lat !== undefined && lat !== '' ? Number(lat) : null;
    const numLon = lon !== undefined && lon !== '' ? Number(lon) : null;
    const nextNotes = notes ? `${activeShift.notes ? activeShift.notes + ' | ' : ''}${String(notes).trim()}` : activeShift.notes;

    run(
      "UPDATE attendance SET check_out_at = ?, check_out_lat = ?, check_out_lon = ?, status = 'completed', notes = ? WHERE id = ?",
      [now, numLat, numLon, nextNotes, activeShift.id]
    );
    res.json({ attendance: queryOne('SELECT * FROM attendance WHERE id = ?', [activeShift.id]) });
  });

  app.get('/api/attendance', requireAuth, (req, res) => {
    const date = req.query.date ? String(req.query.date) : null;
    const repId = req.user.role === 'admin' ? (req.query.repId ? String(req.query.repId) : null) : req.user.id;

    let sql = `
      SELECT a.*, u.name AS rep_name, u.phone AS rep_phone, u.territory AS rep_territory
      FROM attendance a
      JOIN users u ON u.id = a.rep_id
      WHERE 1=1
    `;
    const params = [];
    if (date) { sql += ' AND a.work_date = ?'; params.push(date); }
    if (repId) { sql += ' AND a.rep_id = ?'; params.push(repId); }
    sql += ' ORDER BY a.check_in_at DESC LIMIT 200';

    res.json({ attendance: queryAll(sql, params) });
  });

  // ---------------- LIVE GPS TRACKING ----------------
  app.post('/api/tracking/points', requireAuth, (req, res) => {
    const body = req.body || {};
    const list = Array.isArray(body.points) ? body.points : (body.lat !== undefined ? [body] : []);
    if (list.length === 0 || list.length > 500) {
      return res.status(400).json({ error: 'Provide 1 to 500 GPS points' });
    }

    const activeShift = queryOne(
      "SELECT id FROM attendance WHERE rep_id = ? AND status = 'on_duty' ORDER BY check_in_at DESC LIMIT 1",
      [req.user.id]
    );
    const activeBeat = queryOne(
      "SELECT id FROM route_plans WHERE rep_id = ? AND status = 'in_progress' ORDER BY started_at DESC LIMIT 1",
      [req.user.id]
    );
    const now = Date.now();
    let accepted = 0;

    for (const pt of list) {
      const lat = Number(pt.lat);
      const lon = Number(pt.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
        continue;
      }
      run(
        'INSERT INTO gps_points (id, rep_id, attendance_id, route_plan_id, lat, lon, accuracy, speed, recorded_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [
          uuidv4(),
          req.user.id,
          pt.attendance_id || (activeShift ? activeShift.id : null),
          pt.route_plan_id || (activeBeat ? activeBeat.id : null),
          lat,
          lon,
          Number(pt.accuracy || 0),
          Number(pt.speed || 0),
          Number(pt.recorded_at || now),
          now,
        ],
        false
      );
      accepted++;
    }
    // Retain 30 days (1 month) of GPS history
    run('DELETE FROM gps_points WHERE recorded_at < ?', [now - 30 * 86400000], false);
    saveDb();
    res.status(201).json({ accepted });
  });

  app.get('/api/tracking/live', requireAuth, requireAdmin, (_req, res) => {
    const today = todayIST();
    const reps = queryAll("SELECT id, name, phone, territory FROM users WHERE role = 'rep' AND active = 1 ORDER BY name ASC");
    const live = reps.map((rep) => {
      const latestPoint = queryOne(
        'SELECT lat, lon, accuracy, speed, recorded_at FROM gps_points WHERE rep_id = ? ORDER BY recorded_at DESC, rowid DESC LIMIT 1',
        [rep.id]
      );
      const todayShift = queryOne(
        'SELECT id, status, check_in_at, check_out_at, selfie_url FROM attendance WHERE rep_id = ? AND work_date = ? ORDER BY check_in_at DESC LIMIT 1',
        [rep.id, today]
      );
      const visitsToday = queryOne(
        "SELECT COUNT(*) AS cnt FROM visits WHERE rep_id = ? AND date(visited_at/1000 + 19800, 'unixepoch') = ?",
        [rep.id, today]
      );
      return {
        ...rep,
        latest_point: latestPoint,
        today_shift: todayShift,
        visits_today: visitsToday ? visitsToday.cnt : 0,
      };
    });
    res.json({ live });
  });

  app.get('/api/tracking/route', requireAuth, (req, res) => {
    const routePlanId = req.query.routePlanId ? String(req.query.routePlanId) : '';
    if (routePlanId) {
      const plan = queryOne('SELECT rp.*, u.name AS rep_name FROM route_plans rp JOIN users u ON u.id = rp.rep_id WHERE rp.id = ?', [routePlanId]);
      if (!plan) return res.status(404).json({ error: 'Route plan not found' });
      if (req.user.role !== 'admin' && plan.rep_id !== req.user.id) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      const stops = queryAll('SELECT * FROM route_stops WHERE route_plan_id = ? ORDER BY seq ASC', [plan.id]);
      let points = queryAll(
        'SELECT lat, lon, accuracy, speed, recorded_at FROM gps_points WHERE route_plan_id = ? ORDER BY recorded_at ASC LIMIT 5000',
        [plan.id]
      );
      if (points.length === 0 && plan.started_at) {
        points = queryAll(
          'SELECT lat, lon, accuracy, speed, recorded_at FROM gps_points WHERE rep_id = ? AND recorded_at >= ? AND recorded_at <= ? ORDER BY recorded_at ASC LIMIT 5000',
          [plan.rep_id, plan.started_at, plan.ended_at || Date.now()]
        );
      }
      return res.json({ route: { ...plan, stops }, points });
    }

    const repId = req.user.role === 'admin' ? String(req.query.repId || '') : req.user.id;
    const date = req.query.date ? String(req.query.date) : todayIST();
    if (!repId) return res.status(400).json({ error: 'repId is required' });

    const points = queryAll(
      `SELECT lat, lon, accuracy, speed, recorded_at
       FROM gps_points
       WHERE rep_id = ? AND date(recorded_at/1000 + 19800, 'unixepoch') = ?
       ORDER BY recorded_at ASC LIMIT 5000`,
      [repId, date]
    );
    res.json({ repId, date, points });
  });

  // ---------------- VISITS (PERSON MET, COMPANY, PHOTO) ----------------
  app.post('/api/visits', requireAuth, uploadVisit.single('photo'), (req, res) => {
    const {
      company_name,
      person_met,
      person_phone = '',
      category = 'Pharmacy',
      notes = '',
      next_visit_date = '',
      lat,
      lon,
      accuracy,
      route_stop_id = null,
    } = req.body || {};

    if (!company_name || !person_met) {
      return res.status(400).json({ error: 'company_name and person_met are required' });
    }

    const activeShift = queryOne(
      "SELECT id FROM attendance WHERE rep_id = ? AND status = 'on_duty' ORDER BY check_in_at DESC LIMIT 1",
      [req.user.id]
    );
    const id = uuidv4();
    const now = Date.now();
    const photoUrl = req.file ? `/uploads/visits/${req.file.filename}` : '';

    run(
      `INSERT INTO visits (id, rep_id, attendance_id, route_stop_id, company_name, person_met, person_phone, category, notes, next_visit_date, lat, lon, accuracy, photo_url, visited_at, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        id,
        req.user.id,
        activeShift ? activeShift.id : null,
        route_stop_id || null,
        String(company_name).trim(),
        String(person_met).trim(),
        String(person_phone || '').trim(),
        String(category || 'Pharmacy').trim(),
        String(notes || '').trim(),
        String(next_visit_date || '').trim(),
        lat !== undefined && lat !== '' ? Number(lat) : null,
        lon !== undefined && lon !== '' ? Number(lon) : null,
        accuracy !== undefined && accuracy !== '' ? Number(accuracy) : null,
        photoUrl,
        now,
        now,
      ]
    );

    if (route_stop_id) {
      run("UPDATE route_stops SET status = 'visited', visited_at = ? WHERE id = ?", [now, route_stop_id]);
    }

    res.status(201).json({ visit: queryOne('SELECT * FROM visits WHERE id = ?', [id]) });
  });

  app.get('/api/visits', requireAuth, (req, res) => {
    const repId = req.user.role === 'admin' ? (req.query.repId ? String(req.query.repId) : null) : req.user.id;
    const date = req.query.date ? String(req.query.date) : null;

    let sql = `
      SELECT v.*, u.name AS rep_name
      FROM visits v
      JOIN users u ON u.id = v.rep_id
      WHERE 1=1
    `;
    const params = [];
    if (repId) { sql += ' AND v.rep_id = ?'; params.push(repId); }
    if (date) { sql += " AND date(v.visited_at/1000 + 19800, 'unixepoch') = ?"; params.push(date); }
    sql += ' ORDER BY v.visited_at DESC LIMIT 200';

    res.json({ visits: queryAll(sql, params) });
  });

  // ---------------- ORDERS & AUTO-DECREMENTING TARGETS ----------------
  app.post('/api/orders', requireAuth, (req, res) => {
    const { company_name, sku, qty, unit_price, visit_id = null, notes = '', order_month } = req.body || {};
    const q = Number(qty);
    const price = Number(unit_price);

    if (!company_name || !sku || !Number.isFinite(q) || q <= 0 || !Number.isFinite(price) || price <= 0) {
      return res.status(400).json({ error: 'Valid company_name, sku, qty (>0), and unit_price (>0) are required' });
    }

    const total = Math.round(q * price * 100) / 100;
    const month = order_month ? String(order_month) : currentMonthIST();
    const id = uuidv4();
    const now = Date.now();

    run(
      `INSERT INTO orders (id, rep_id, visit_id, company_name, sku, qty, unit_price, total_amount, notes, status, invoice_ref, billed_amount, order_month, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, req.user.id, visit_id || null, String(company_name).trim(), String(sku).trim(), Math.round(q), price, total, String(notes || '').trim(), 'pending', '', 0, month, now]
    );

    const targetSummary = getTargetSummaryForRep(req.user.id, month);
    res.status(201).json({
      order: queryOne('SELECT * FROM orders WHERE id = ?', [id]),
      target: targetSummary,
    });
  });

  app.get('/api/orders', requireAuth, (req, res) => {
    const repId = req.user.role === 'admin' ? (req.query.repId ? String(req.query.repId) : null) : req.user.id;
    const month = req.query.month ? String(req.query.month) : null;

    let sql = `
      SELECT o.*, u.name AS rep_name
      FROM orders o
      JOIN users u ON u.id = o.rep_id
      WHERE 1=1
    `;
    const params = [];
    if (repId) { sql += ' AND o.rep_id = ?'; params.push(repId); }
    if (month) { sql += ' AND o.order_month = ?'; params.push(month); }
    sql += ' ORDER BY o.created_at DESC LIMIT 250';

    res.json({ orders: queryAll(sql, params) });
  });

  app.patch('/api/orders/:id', requireAuth, requireAdmin, (req, res) => {
    const order = queryOne('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    if (!order) return res.status(404).json({ error: 'Order not found' });

    const { status, invoice_ref, billed_amount } = req.body || {};
    const nextStatus = status && ['pending', 'approved', 'invoiced', 'cancelled'].includes(status) ? status : order.status;
    const nextInv = invoice_ref !== undefined ? String(invoice_ref).trim() : order.invoice_ref;
    const nextBilled = billed_amount !== undefined ? Number(billed_amount) : order.billed_amount;

    run(
      'UPDATE orders SET status = ?, invoice_ref = ?, billed_amount = ? WHERE id = ?',
      [nextStatus, nextInv, nextBilled, order.id]
    );
    res.json({ order: queryOne('SELECT * FROM orders WHERE id = ?', [order.id]) });
  });

  app.delete('/api/orders/:id', requireAuth, requireAdmin, (req, res) => {
    const order = queryOne('SELECT id FROM orders WHERE id = ?', [req.params.id]);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    run('DELETE FROM orders WHERE id = ?', [order.id]);
    res.json({ ok: true });
  });

  // ---------------- PAYMENTS ----------------
  app.post('/api/payments', requireAuth, uploadPayment.single('proof'), (req, res) => {
    const { company_name, amount, mode = 'upi', reference_no = '', order_id = null, notes = '' } = req.body || {};
    const amt = Number(amount);
    if (!company_name || !Number.isFinite(amt) || amt <= 0) {
      return res.status(400).json({ error: 'Valid company_name and amount (>0) are required' });
    }
    if (!['cash', 'upi', 'bank_transfer', 'cheque'].includes(mode)) {
      return res.status(400).json({ error: 'Invalid payment mode' });
    }

    const id = uuidv4();
    const now = Date.now();
    const proofUrl = req.file ? `/uploads/payments/${req.file.filename}` : '';

    run(
      `INSERT INTO payments (id, rep_id, order_id, company_name, amount, mode, reference_no, notes, proof_url, collected_at, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [id, req.user.id, order_id || null, String(company_name).trim(), amt, mode, String(reference_no || '').trim(), String(notes || '').trim(), proofUrl, now, now]
    );

    res.status(201).json({ payment: queryOne('SELECT * FROM payments WHERE id = ?', [id]) });
  });

  app.get('/api/payments', requireAuth, (req, res) => {
    const repId = req.user.role === 'admin' ? (req.query.repId ? String(req.query.repId) : null) : req.user.id;
    let sql = `
      SELECT p.*, u.name AS rep_name
      FROM payments p
      JOIN users u ON u.id = p.rep_id
      WHERE 1=1
    `;
    const params = [];
    if (repId) { sql += ' AND p.rep_id = ?'; params.push(repId); }
    sql += ' ORDER BY p.collected_at DESC LIMIT 250';

    res.json({ payments: queryAll(sql, params) });
  });

  // ---------------- TARGETS (MONTHLY AUTO-DECREMENT) ----------------
  function getTargetSummaryForRep(repId, month) {
    const target = queryOne(
      'SELECT * FROM targets WHERE rep_id = ? AND target_month = ?',
      [repId, month]
    );
    const agg = queryOne(
      "SELECT COALESCE(SUM(total_amount), 0) AS achieved, COUNT(*) AS orders_count FROM orders WHERE rep_id = ? AND order_month = ? AND status != 'cancelled'",
      [repId, month]
    );
    const targetAmount = target ? Number(target.target_amount) : 0;
    const achievedAmount = agg ? Number(agg.achieved) : 0;
    const remainingAmount = Math.max(0, Math.round((targetAmount - achievedAmount) * 100) / 100);
    const completionPct = targetAmount > 0 ? Math.min(100, Math.round((achievedAmount / targetAmount) * 1000) / 10) : 0;

    return {
      rep_id: repId,
      target_month: month,
      target_amount: targetAmount,
      achieved_amount: achievedAmount,
      remaining_amount: remainingAmount,
      completion_pct: completionPct,
      orders_count: agg ? agg.orders_count : 0,
    };
  }

  app.post('/api/targets', requireAuth, requireAdmin, (req, res) => {
    const { rep_id, target_month, target_amount } = req.body || {};
    const month = target_month ? String(target_month) : currentMonthIST();
    const amt = Number(target_amount);
    if (!rep_id || !Number.isFinite(amt) || amt < 0) {
      return res.status(400).json({ error: 'Valid rep_id and target_amount (>=0) are required' });
    }
    const rep = queryOne("SELECT id FROM users WHERE id = ? AND role = 'rep'", [rep_id]);
    if (!rep) return res.status(404).json({ error: 'Rep user not found' });

    const now = Date.now();
    const existing = queryOne('SELECT id FROM targets WHERE rep_id = ? AND target_month = ?', [rep_id, month]);
    if (existing) {
      run('UPDATE targets SET target_amount = ?, updated_at = ? WHERE id = ?', [amt, now, existing.id]);
    } else {
      run('INSERT INTO targets VALUES (?,?,?,?,?,?)', [uuidv4(), rep_id, month, amt, now, now]);
    }

    res.json({ target: getTargetSummaryForRep(rep_id, month) });
  });

  app.get('/api/targets', requireAuth, (req, res) => {
    const month = req.query.month ? String(req.query.month) : currentMonthIST();
    const repFilter = req.user.role === 'admin' ? (req.query.repId ? String(req.query.repId) : null) : req.user.id;

    const reps = repFilter
      ? queryAll('SELECT id, name, phone, territory FROM users WHERE id = ?', [repFilter])
      : queryAll("SELECT id, name, phone, territory FROM users WHERE role = 'rep' AND active = 1 ORDER BY name ASC");

    const targets = reps.map((r) => ({
      rep_name: r.name,
      rep_phone: r.phone,
      territory: r.territory,
      ...getTargetSummaryForRep(r.id, month),
    }));
    res.json({ month, targets });
  });

  // ---------------- ADMIN DASHBOARD SUMMARY ----------------
  app.get('/api/dashboard/summary', requireAuth, requireAdmin, (req, res) => {
    const date = req.query.date ? String(req.query.date) : todayIST();
    const month = req.query.month ? String(req.query.month) : currentMonthIST();

    const reps = queryAll("SELECT id, name, phone, territory FROM users WHERE role = 'rep' AND active = 1");
    const onDutyCount = queryOne("SELECT COUNT(*) AS cnt FROM attendance WHERE work_date = ? AND status = 'on_duty'", [date]);
    const checkedInToday = queryOne('SELECT COUNT(DISTINCT rep_id) AS cnt FROM attendance WHERE work_date = ?', [date]);
    const visitsToday = queryOne("SELECT COUNT(*) AS cnt FROM visits WHERE date(visited_at/1000 + 19800, 'unixepoch') = ?", [date]);
    const ordersMonth = queryOne("SELECT COUNT(*) AS cnt, COALESCE(SUM(total_amount),0) AS amt FROM orders WHERE order_month = ? AND status != 'cancelled'", [month]);
    const paymentsMonth = queryOne("SELECT COUNT(*) AS cnt, COALESCE(SUM(amount),0) AS amt FROM payments WHERE strftime('%Y-%m', collected_at/1000 + 19800, 'unixepoch') = ?", [month]);

    res.json({
      date,
      month,
      kpis: {
        total_reps: reps.length,
        on_duty_now: onDutyCount ? onDutyCount.cnt : 0,
        checked_in_today: checkedInToday ? checkedInToday.cnt : 0,
        visits_today: visitsToday ? visitsToday.cnt : 0,
        orders_month_count: ordersMonth ? ordersMonth.cnt : 0,
        orders_month_amount: ordersMonth ? ordersMonth.amt : 0,
        payments_month_count: paymentsMonth ? paymentsMonth.cnt : 0,
        payments_month_amount: paymentsMonth ? paymentsMonth.amt : 0,
      },
    });
  });

  // ---------------- REMOTE LIVE SUPPORT (USER-ACCEPTED) ----------------
  app.post('/api/devices/register', requireAuth, (req, res) => {
    const { device_id, device_name = 'Android Field Device', platform = 'Android', os_version = '' } = req.body || {};
    const id = device_id ? String(device_id).trim() : `dev-${req.user.id}`;
    const now = Date.now();
    const existing = queryOne('SELECT id FROM devices WHERE id = ?', [id]);
    if (existing) {
      run(
        'UPDATE devices SET rep_id = ?, device_name = ?, platform = ?, os_version = ?, last_seen_at = ? WHERE id = ?',
        [req.user.id, String(device_name).trim(), String(platform).trim(), String(os_version).trim(), now, id]
      );
    } else {
      run(
        'INSERT INTO devices (id, rep_id, device_name, platform, os_version, online, last_seen_at, created_at) VALUES (?,?,?,?,?,?,?,?)',
        [id, req.user.id, String(device_name).trim(), String(platform).trim(), String(os_version).trim(), 0, now, now]
      );
    }
    res.json({ device: queryOne('SELECT * FROM devices WHERE id = ?', [id]) });
  });

  app.get('/api/devices', requireAuth, requireAdmin, (_req, res) => {
    const devices = queryAll(`
      SELECT d.*, u.name AS rep_name, u.phone AS rep_phone, u.territory AS rep_territory
      FROM devices d
      JOIN users u ON u.id = d.rep_id
      ORDER BY d.online DESC, d.last_seen_at DESC
    `);
    res.json({ devices });
  });

  app.post('/api/support/request', requireAuth, requireAdmin, (req, res) => {
    const { device_id, media_type = 'both' } = req.body || {};
    if (!device_id || !['video', 'audio', 'both'].includes(media_type)) {
      return res.status(400).json({ error: 'Valid device_id and media_type (video|audio|both) are required' });
    }
    const dev = queryOne('SELECT * FROM devices WHERE id = ?', [device_id]);
    if (!dev) return res.status(404).json({ error: 'Registered device not found' });

    const sessionId = uuidv4();
    const now = Date.now();
    run(
      'INSERT INTO support_sessions (id, device_id, rep_id, admin_id, media_type, status, started_at, ended_at, end_reason, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [sessionId, dev.id, dev.rep_id, req.user.id, media_type, 'requested', null, null, '', now]
    );

    const session = queryOne('SELECT * FROM support_sessions WHERE id = ?', [sessionId]);
    if (ioRef && ioRef.current) {
      ioRef.current.to(`device:${dev.id}`).emit('support:incoming', {
        session_id: sessionId,
        device_id: dev.id,
        admin_name: req.user.name,
        media_type,
        created_at: now,
      });
    }
    res.status(201).json({ session });
  });

  app.post('/api/support/:sessionId/respond', requireAuth, (req, res) => {
    const session = queryOne('SELECT * FROM support_sessions WHERE id = ?', [req.params.sessionId]);
    if (!session) return res.status(404).json({ error: 'Support session not found' });
    if (req.user.role !== 'admin' && session.rep_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const { action } = req.body || {};
    if (!['accept', 'reject'].includes(action)) {
      return res.status(400).json({ error: 'action must be accept or reject' });
    }

    const now = Date.now();
    const nextStatus = action === 'accept' ? 'active' : 'rejected';
    run(
      'UPDATE support_sessions SET status = ?, started_at = ?, ended_at = ?, end_reason = ? WHERE id = ?',
      [
        nextStatus,
        action === 'accept' ? now : null,
        action === 'reject' ? now : null,
        action === 'reject' ? 'Rejected by user' : '',
        session.id,
      ]
    );

    if (ioRef && ioRef.current) {
      ioRef.current.to('admins').emit('support:response', {
        session_id: session.id,
        device_id: session.device_id,
        action,
        status: nextStatus,
        at: now,
      });
    }
    res.json({ session: queryOne('SELECT * FROM support_sessions WHERE id = ?', [session.id]) });
  });

  app.post('/api/support/:sessionId/end', requireAuth, (req, res) => {
    const session = queryOne('SELECT * FROM support_sessions WHERE id = ?', [req.params.sessionId]);
    if (!session) return res.status(404).json({ error: 'Support session not found' });
    if (req.user.role !== 'admin' && session.rep_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const now = Date.now();
    const reason = (req.body && req.body.reason) ? String(req.body.reason).trim() : `Ended by ${req.user.role}`;
    run(
      "UPDATE support_sessions SET status = 'ended', ended_at = ?, end_reason = ? WHERE id = ?",
      [now, reason, session.id]
    );

    if (ioRef && ioRef.current) {
      const payload = { session_id: session.id, device_id: session.device_id, reason, ended_at: now };
      ioRef.current.to(`session:${session.id}`).emit('support:ended', payload);
      ioRef.current.to(`device:${session.device_id}`).emit('support:ended', payload);
      ioRef.current.to('admins').emit('support:ended', payload);
    }
    res.json({ session: queryOne('SELECT * FROM support_sessions WHERE id = ?', [session.id]) });
  });

  app.get('/api/support/sessions', requireAuth, requireAdmin, (_req, res) => {
    const sessions = queryAll(`
      SELECT s.*, u.name AS rep_name, d.device_name, a.name AS admin_name
      FROM support_sessions s
      JOIN users u ON u.id = s.rep_id
      JOIN devices d ON d.id = s.device_id
      JOIN users a ON a.id = s.admin_id
      ORDER BY s.created_at DESC LIMIT 100
    `);
    res.json({ sessions });
  });

  return app;
}

function createServer() {
  const ioRef = { current: null };
  const app = createApp(ioRef);
  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: '*' } });
  ioRef.current = io;

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.query?.token || '';
    if (!token) return next(new Error('Authentication required'));
    try {
      const payload = jwt.verify(String(token), JWT_SECRET);
      const user = queryOne('SELECT id, name, role, active FROM users WHERE id = ?', [payload.sub]);
      if (!user || !user.active) return next(new Error('Account inactive'));
      socket.user = user;
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    if (socket.user.role === 'admin') {
      socket.join('admins');
    }

    socket.on('device:join', ({ device_id }) => {
      if (!device_id) return;
      socket.deviceId = String(device_id);
      socket.join(`device:${socket.deviceId}`);
      run('UPDATE devices SET online = 1, last_seen_at = ? WHERE id = ? AND rep_id = ?', [Date.now(), socket.deviceId, socket.user.id]);
      io.to('admins').emit('device:status', { device_id: socket.deviceId, online: true });
    });

    socket.on('support:join', ({ session_id }) => {
      if (!session_id) return;
      socket.join(`session:${session_id}`);
    });

    socket.on('webrtc:offer', ({ session_id, sdp }) => {
      if (session_id && sdp) socket.to(`session:${session_id}`).emit('webrtc:offer', { session_id, sdp });
    });

    socket.on('webrtc:answer', ({ session_id, sdp }) => {
      if (session_id && sdp) socket.to(`session:${session_id}`).emit('webrtc:answer', { session_id, sdp });
    });

    socket.on('webrtc:ice', ({ session_id, candidate }) => {
      if (session_id && candidate) socket.to(`session:${session_id}`).emit('webrtc:ice', { session_id, candidate });
    });

    socket.on('disconnect', () => {
      if (socket.deviceId) {
        run('UPDATE devices SET online = 0, last_seen_at = ? WHERE id = ?', [Date.now(), socket.deviceId]);
        io.to('admins').emit('device:status', { device_id: socket.deviceId, online: false });
      }
    });
  });

  return { app, server, io };
}

if (require.main === module) {
  const PORT = Number(process.env.PORT || 4000);
  initDb()
    .then(() => {
      const { server } = createServer();
      server.listen(PORT, '0.0.0.0', () => {
        console.log(`Imhotep Field Backend & Admin Dashboard running on http://127.0.0.1:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}

module.exports = { createApp, createServer };
