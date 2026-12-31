const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const db = require('./db');
const {
  JWT_SECRET,
  signToken,
  requireAuth,
  requireAdmin,
  createUploader,
} = require('./auth');

const upload = createUploader();

const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

function createApp(ioRef = null) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  app.get('/uploads/:folder/:filename', asyncHandler(async (req, res) => {
    const media = await db.getMedia(req.params.folder, req.params.filename);
    if (!media) return res.status(404).json({ error: 'File not found' });
    res.setHeader('Content-Type', media.mime);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(media.buffer);
  }));

  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'imhotep-field-backend',
      storage: db.isMongo() ? 'mongodb' : 'sqlite',
      time: Date.now(),
    });
  });

  // ---------------- AUTH ----------------
  app.post('/api/auth/login', asyncHandler(async (req, res) => {
    const { identifier, phone, email, password } = req.body || {};
    const loginId = String(identifier || phone || email || '').trim();
    if (!loginId || !password) {
      return res.status(400).json({ error: 'Phone/email and password are required' });
    }
    const user = await db.findUserByLogin(loginId);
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
  }));

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  // ---------------- USERS (ADMIN) ----------------
  app.get('/api/users', requireAuth, requireAdmin, asyncHandler(async (_req, res) => {
    const users = await db.listUsers();
    res.json({ users });
  }));

  app.post('/api/users', requireAuth, requireAdmin, asyncHandler(async (req, res) => {
    const { name, phone, email, password, role = 'rep', territory = '' } = req.body || {};
    if (!name || !phone || !password || String(password).length < 6) {
      return res.status(400).json({ error: 'Name, phone, and password (min 6 chars) are required' });
    }
    if (!['admin', 'rep', 'pharmacist'].includes(role)) {
      return res.status(400).json({ error: 'Role must be admin, rep, or pharmacist' });
    }
    const cleanPhone = String(phone).trim();
    const cleanEmail = email ? String(email).trim() : null;
    const exists = await db.findExistingUser(cleanPhone, cleanEmail);
    if (exists) {
      return res.status(409).json({ error: 'User with this phone or email already exists' });
    }
    const id = uuidv4();
    const now = Date.now();
    const userDoc = {
      id,
      name: String(name).trim(),
      phone: cleanPhone,
      email: cleanEmail,
      password_hash: bcrypt.hashSync(String(password), 10),
      role,
      territory: String(territory || '').trim(),
      active: 1,
      created_at: now,
    };
    await db.createUser(userDoc);
    res.status(201).json({
      user: { id, name: userDoc.name, phone: cleanPhone, email: cleanEmail, role, territory: userDoc.territory, active: 1, created_at: now },
    });
  }));

  app.patch('/api/users/:id', requireAuth, requireAdmin, asyncHandler(async (req, res) => {
    const existing = await db.findUserById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'User not found' });

    const { name, territory, active, password } = req.body || {};
    const patch = {
      name: name !== undefined ? String(name).trim() : existing.name,
      territory: territory !== undefined ? String(territory).trim() : existing.territory,
      active: active !== undefined ? (active ? 1 : 0) : existing.active,
      password_hash: password && String(password).length >= 6 ? bcrypt.hashSync(String(password), 10) : existing.password_hash,
    };
    await db.updateUser(existing.id, patch);
    res.json({ ok: true });
  }));

  app.delete('/api/users/:id', requireAuth, requireAdmin, asyncHandler(async (req, res) => {
    const existing = await db.findUserById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'User not found' });
    if (existing.role === 'admin' || existing.id === req.user.id) {
      return res.status(400).json({ error: 'Cannot delete admin account' });
    }
    await db.deleteUserCascade(existing.id);
    res.json({ ok: true });
  }));

  // ---------------- ROUTE PLANS (DAY-WISE) ----------------
  app.get('/api/routes', requireAuth, asyncHandler(async (req, res) => {
    const date = req.query.date ? String(req.query.date) : null;
    const repId = req.user.role === 'admin' ? (req.query.repId ? String(req.query.repId) : null) : req.user.id;
    const routes = await db.listRoutes({ date, repId });
    res.json({ routes });
  }));

  app.get('/api/routes/my', requireAuth, asyncHandler(async (req, res) => {
    const date = req.query.date ? String(req.query.date) : db.todayIST();
    const routes = await db.listMyRoutes(req.user.id, date);
    res.json({ date, routes });
  }));

  app.post('/api/routes', requireAuth, requireAdmin, asyncHandler(async (req, res) => {
    const { rep_id, route_date, title, notes = '', stops = [] } = req.body || {};
    if (!rep_id || !route_date || !title || !Array.isArray(stops) || stops.length === 0) {
      return res.status(400).json({ error: 'rep_id, route_date, title, and at least one stop are required' });
    }
    const rep = await db.findUserById(rep_id);
    if (!rep || rep.role !== 'rep') return res.status(404).json({ error: 'Rep user not found' });

    const planId = uuidv4();
    const now = Date.now();
    const planDoc = {
      id: planId,
      rep_id,
      route_date: String(route_date),
      title: String(title).trim(),
      notes: String(notes || '').trim(),
      status: 'assigned',
      started_at: null,
      ended_at: null,
      created_by: req.user.id,
      created_at: now,
    };

    const stopDocs = stops.map((s, idx) => ({
      id: uuidv4(),
      route_plan_id: planId,
      seq: idx + 1,
      outlet_name: String(s.outlet_name || `Stop ${idx + 1}`).trim(),
      outlet_type: String(s.outlet_type || 'Pharmacy').trim(),
      address: String(s.address || '').trim(),
      lat: s.lat !== undefined && s.lat !== '' ? Number(s.lat) : null,
      lon: s.lon !== undefined && s.lon !== '' ? Number(s.lon) : null,
      contact_person: String(s.contact_person || '').trim(),
      status: 'pending',
      visited_at: null,
    }));

    const created = await db.createRoutePlan(planDoc, stopDocs);
    res.status(201).json({ route: created });
  }));

  app.patch('/api/routes/stops/:stopId', requireAuth, asyncHandler(async (req, res) => {
    const stop = await db.getRouteStopWithOwner(req.params.stopId);
    if (!stop) return res.status(404).json({ error: 'Route stop not found' });
    if (req.user.role !== 'admin' && stop.rep_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const { status } = req.body || {};
    if (!['pending', 'visited', 'skipped'].includes(status)) {
      return res.status(400).json({ error: 'Invalid stop status' });
    }
    const visitedAt = status === 'visited' ? Date.now() : null;
    const planStatus = await db.updateRouteStopStatus(stop.id, stop.route_plan_id, status, visitedAt);
    res.json({ ok: true, plan_status: planStatus });
  }));

  app.delete('/api/routes/:id', requireAuth, requireAdmin, asyncHandler(async (req, res) => {
    const plan = await db.getRoutePlanById(req.params.id);
    if (!plan) return res.status(404).json({ error: 'Route plan not found' });
    await db.deleteRoutePlan(plan.id);
    res.json({ ok: true });
  }));

  app.post('/api/routes/:id/start', requireAuth, asyncHandler(async (req, res) => {
    const plan = await db.getRoutePlanById(req.params.id);
    if (!plan) return res.status(404).json({ error: 'Route plan not found' });
    if (req.user.role !== 'admin' && plan.rep_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const updated = await db.startRoutePlan(plan.id, plan.rep_id, Date.now());
    res.json({ route: updated });
  }));

  app.post('/api/routes/:id/end', requireAuth, asyncHandler(async (req, res) => {
    const plan = await db.getRoutePlanById(req.params.id);
    if (!plan) return res.status(404).json({ error: 'Route plan not found' });
    if (req.user.role !== 'admin' && plan.rep_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const updated = await db.endRoutePlan(plan.id, Date.now());
    res.json({ route: updated });
  }));

  // ---------------- ATTENDANCE (LOCATION + SELFIE) ----------------
  app.post('/api/attendance/check-in', requireAuth, upload.single('selfie'), asyncHandler(async (req, res) => {
    const { lat, lon, accuracy, notes = '', work_date } = req.body || {};
    const date = work_date ? String(work_date) : db.todayIST();

    const activeShift = await db.findActiveShift(req.user.id);
    if (activeShift) {
      return res.status(409).json({ error: 'Already checked in. Please check out first.', attendance_id: activeShift.id });
    }

    const id = uuidv4();
    const now = Date.now();
    const selfieUrl = req.file ? await db.saveMedia('selfies', req.file) : '';
    const numLat = lat !== undefined && lat !== '' ? Number(lat) : null;
    const numLon = lon !== undefined && lon !== '' ? Number(lon) : null;
    const numAcc = accuracy !== undefined && accuracy !== '' ? Number(accuracy) : null;

    const att = await db.createAttendance({
      id,
      rep_id: req.user.id,
      work_date: date,
      check_in_at: now,
      check_in_lat: numLat,
      check_in_lon: numLon,
      check_in_acc: numAcc,
      selfie_url: selfieUrl,
      check_out_at: null,
      check_out_lat: null,
      check_out_lon: null,
      status: 'on_duty',
      notes: String(notes || '').trim(),
    });

    if (numLat !== null && numLon !== null) {
      await db.insertGpsPoints([{
        id: uuidv4(),
        rep_id: req.user.id,
        attendance_id: id,
        route_plan_id: null,
        lat: numLat,
        lon: numLon,
        accuracy: numAcc || 0,
        speed: 0,
        recorded_at: now,
        created_at: now,
      }], now - 30 * 86400000);
    }

    res.status(201).json({ attendance: att });
  }));

  app.post('/api/attendance/check-out', requireAuth, asyncHandler(async (req, res) => {
    const { lat, lon, notes } = req.body || {};
    const activeShift = await db.findActiveShift(req.user.id);
    if (!activeShift) {
      return res.status(404).json({ error: 'No active check-in found' });
    }
    const now = Date.now();
    const numLat = lat !== undefined && lat !== '' ? Number(lat) : null;
    const numLon = lon !== undefined && lon !== '' ? Number(lon) : null;
    const nextNotes = notes ? `${activeShift.notes ? activeShift.notes + ' | ' : ''}${String(notes).trim()}` : activeShift.notes;

    const updated = await db.completeAttendance(activeShift.id, {
      check_out_at: now,
      check_out_lat: numLat,
      check_out_lon: numLon,
      status: 'completed',
      notes: nextNotes,
    });
    res.json({ attendance: updated });
  }));

  app.get('/api/attendance', requireAuth, asyncHandler(async (req, res) => {
    const date = req.query.date ? String(req.query.date) : null;
    const month = req.query.month ? String(req.query.month) : null;
    const repId = req.user.role === 'admin' ? (req.query.repId ? String(req.query.repId) : null) : req.user.id;
    const attendance = await db.listAttendance({ date, month, repId });
    res.json({ attendance });
  }));

  // ---------------- LIVE GPS TRACKING ----------------
  app.post('/api/tracking/points', requireAuth, asyncHandler(async (req, res) => {
    const body = req.body || {};
    const list = Array.isArray(body.points) ? body.points : (body.lat !== undefined ? [body] : []);
    if (list.length === 0 || list.length > 500) {
      return res.status(400).json({ error: 'Provide 1 to 500 GPS points' });
    }

    const [activeShift, activeBeat] = await Promise.all([
      db.findActiveShift(req.user.id),
      db.findActiveBeat(req.user.id),
    ]);
    const now = Date.now();
    const docs = [];

    for (const pt of list) {
      const lat = Number(pt.lat);
      const lon = Number(pt.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
        continue;
      }
      docs.push({
        id: uuidv4(),
        rep_id: req.user.id,
        attendance_id: pt.attendance_id || (activeShift ? activeShift.id : null),
        route_plan_id: pt.route_plan_id || (activeBeat ? activeBeat.id : null),
        lat,
        lon,
        accuracy: Number(pt.accuracy || 0),
        speed: Number(pt.speed || 0),
        recorded_at: Number(pt.recorded_at || now),
        created_at: now,
      });
    }

    await db.insertGpsPoints(docs, now - 30 * 86400000);
    res.status(201).json({ accepted: docs.length });
  }));

  app.get('/api/tracking/live', requireAuth, requireAdmin, asyncHandler(async (_req, res) => {
    const today = db.todayIST();
    const reps = await db.listActiveReps();
    const live = await Promise.all(reps.map(async (rep) => {
      const [latest_point, today_shift, visits_today] = await Promise.all([
        db.getLatestGpsPoint(rep.id),
        db.getTodayShiftForRep(rep.id, today),
        db.countVisitsByRepOnDate(rep.id, today),
      ]);
      return { ...rep, latest_point, today_shift, visits_today };
    }));
    res.json({ live });
  }));

  app.get('/api/tracking/route', requireAuth, asyncHandler(async (req, res) => {
    const routePlanId = req.query.routePlanId ? String(req.query.routePlanId) : '';
    if (routePlanId) {
      const plan = await db.getRoutePlanById(routePlanId);
      if (!plan) return res.status(404).json({ error: 'Route plan not found' });
      if (req.user.role !== 'admin' && plan.rep_id !== req.user.id) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      const data = await db.getRouteGpsByPlan(plan);
      return res.json(data);
    }

    const repId = req.user.role === 'admin' ? String(req.query.repId || '') : req.user.id;
    const date = req.query.date ? String(req.query.date) : db.todayIST();
    if (!repId) return res.status(400).json({ error: 'repId is required' });

    const points = await db.getRouteGpsByDay(repId, date);
    res.json({ repId, date, points });
  }));

  // ---------------- VISITS (PERSON MET, COMPANY, PHOTO) ----------------
  app.post('/api/visits', requireAuth, upload.single('photo'), asyncHandler(async (req, res) => {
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

    const activeShift = await db.findActiveShift(req.user.id);
    const id = uuidv4();
    const now = Date.now();
    const photoUrl = req.file ? await db.saveMedia('visits', req.file) : '';

    const visit = await db.createVisit({
      id,
      rep_id: req.user.id,
      attendance_id: activeShift ? activeShift.id : null,
      route_stop_id: route_stop_id || null,
      company_name: String(company_name).trim(),
      person_met: String(person_met).trim(),
      person_phone: String(person_phone || '').trim(),
      category: String(category || 'Pharmacy').trim(),
      notes: String(notes || '').trim(),
      next_visit_date: String(next_visit_date || '').trim(),
      lat: lat !== undefined && lat !== '' ? Number(lat) : null,
      lon: lon !== undefined && lon !== '' ? Number(lon) : null,
      accuracy: accuracy !== undefined && accuracy !== '' ? Number(accuracy) : null,
      photo_url: photoUrl,
      visited_at: now,
      created_at: now,
    });

    res.status(201).json({ visit });
  }));

  app.get('/api/visits', requireAuth, asyncHandler(async (req, res) => {
    const repId = req.user.role === 'admin' ? (req.query.repId ? String(req.query.repId) : null) : req.user.id;
    const date = req.query.date ? String(req.query.date) : null;
    const visits = await db.listVisits({ repId, date });
    res.json({ visits });
  }));

  // ---------------- TARGETS & ORDERS ----------------
  async function getTargetSummaryForRep(repId, month) {
    const [target, agg] = await Promise.all([
      db.getTargetForRepMonth(repId, month),
      db.getOrderStatsForRepMonth(repId, month),
    ]);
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

  app.post('/api/orders', requireAuth, asyncHandler(async (req, res) => {
    const { company_name, sku, qty, unit_price, visit_id = null, notes = '', order_month } = req.body || {};
    const q = Number(qty);
    const price = Number(unit_price);

    if (!company_name || !sku || !Number.isFinite(q) || q <= 0 || !Number.isFinite(price) || price <= 0) {
      return res.status(400).json({ error: 'Valid company_name, sku, qty (>0), and unit_price (>0) are required' });
    }

    const total = Math.round(q * price * 100) / 100;
    const month = order_month ? String(order_month) : db.currentMonthIST();
    const id = uuidv4();
    const now = Date.now();

    const order = await db.createOrder({
      id,
      rep_id: req.user.id,
      visit_id: visit_id || null,
      company_name: String(company_name).trim(),
      sku: String(sku).trim(),
      qty: Math.round(q),
      unit_price: price,
      total_amount: total,
      notes: String(notes || '').trim(),
      status: 'pending',
      invoice_ref: '',
      billed_amount: 0,
      order_month: month,
      created_at: now,
    });

    const targetSummary = await getTargetSummaryForRep(req.user.id, month);
    res.status(201).json({ order, target: targetSummary });
  }));

  app.get('/api/orders', requireAuth, asyncHandler(async (req, res) => {
    const repId = req.user.role === 'admin' ? (req.query.repId ? String(req.query.repId) : null) : req.user.id;
    const month = req.query.month ? String(req.query.month) : null;
    const orders = await db.listOrders({ repId, month });
    res.json({ orders });
  }));

  app.patch('/api/orders/:id', requireAuth, requireAdmin, asyncHandler(async (req, res) => {
    const order = await db.findOrderById(req.params.id);
    if (!order) return res.status(404).json({ error: 'Order not found' });

    const { status, invoice_ref, billed_amount } = req.body || {};
    const nextStatus = status && ['pending', 'approved', 'invoiced', 'cancelled'].includes(status) ? status : order.status;
    const nextInv = invoice_ref !== undefined ? String(invoice_ref).trim() : order.invoice_ref;
    const nextBilled = billed_amount !== undefined ? Number(billed_amount) : order.billed_amount;

    const updated = await db.updateOrder(order.id, { status: nextStatus, invoice_ref: nextInv, billed_amount: nextBilled });
    res.json({ order: updated });
  }));

  app.delete('/api/orders/:id', requireAuth, requireAdmin, asyncHandler(async (req, res) => {
    const order = await db.findOrderById(req.params.id);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    await db.deleteOrder(order.id);
    res.json({ ok: true });
  }));

  // ---------------- PAYMENTS ----------------
  app.post('/api/payments', requireAuth, upload.single('proof'), asyncHandler(async (req, res) => {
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
    const proofUrl = req.file ? await db.saveMedia('payments', req.file) : '';

    const payment = await db.createPayment({
      id,
      rep_id: req.user.id,
      order_id: order_id || null,
      company_name: String(company_name).trim(),
      amount: amt,
      mode,
      reference_no: String(reference_no || '').trim(),
      notes: String(notes || '').trim(),
      proof_url: proofUrl,
      collected_at: now,
      created_at: now,
    });

    res.status(201).json({ payment });
  }));

  app.get('/api/payments', requireAuth, asyncHandler(async (req, res) => {
    const repId = req.user.role === 'admin' ? (req.query.repId ? String(req.query.repId) : null) : req.user.id;
    const payments = await db.listPayments({ repId });
    res.json({ payments });
  }));

  // ---------------- DELIVERIES ----------------
  app.post('/api/deliveries', requireAuth, upload.single('photo'), asyncHandler(async (req, res) => {
    const {
      company_name,
      address = '',
      receiver_name,
      receiver_phone = '',
      order_ref = '',
      items_summary,
      notes = '',
      lat = null,
      lon = null,
      accuracy = null,
    } = req.body || {};

    if (!company_name || !receiver_name || !items_summary) {
      return res.status(400).json({ error: 'company_name, receiver_name, and items_summary are required' });
    }

    const id = uuidv4();
    const now = Date.now();
    const photoUrl = req.file ? await db.saveMedia('deliveries', req.file) : '';

    const delivery = await db.createDelivery({
      id,
      rep_id: req.user.id,
      company_name: String(company_name).trim(),
      address: String(address || '').trim(),
      receiver_name: String(receiver_name).trim(),
      receiver_phone: String(receiver_phone || '').trim(),
      order_ref: String(order_ref || '').trim(),
      items_summary: String(items_summary).trim(),
      notes: String(notes || '').trim(),
      lat: lat != null && lat !== '' ? Number(lat) : null,
      lon: lon != null && lon !== '' ? Number(lon) : null,
      accuracy: accuracy != null && accuracy !== '' ? Number(accuracy) : null,
      photo_url: photoUrl,
      delivered_at: now,
      created_at: now,
    });

    res.status(201).json({ delivery });
  }));

  app.get('/api/deliveries', requireAuth, asyncHandler(async (req, res) => {
    const repId = req.user.role === 'admin' ? (req.query.repId ? String(req.query.repId) : null) : req.user.id;
    const deliveries = await db.listDeliveries({ repId });
    res.json({ deliveries });
  }));

  app.get('/api/rep/today-summary', requireAuth, asyncHandler(async (req, res) => {
    const date = req.query.date ? String(req.query.date) : db.todayIST();
    const summary = await db.getRepTodaySummary(req.user.id, date);
    res.json({ summary });
  }));

  // ---------------- PHARMACIST QUERIES ----------------
  app.post('/api/queries', requireAuth, upload.single('photo'), asyncHandler(async (req, res) => {
    const {
      store_name,
      category = 'Medicine Availability',
      priority = 'normal',
      subject,
      message,
      lat,
      lon,
    } = req.body || {};

    if (!store_name || !subject || !message) {
      return res.status(400).json({ error: 'store_name, subject, and message are required' });
    }
    const cleanPriority = ['normal', 'urgent'].includes(priority) ? priority : 'normal';
    const now = Date.now();
    const photoUrl = req.file ? await db.saveMedia('queries', req.file) : '';

    const cleanMsg = String(message).trim();
    const q = await db.createQuery({
      id: uuidv4(),
      user_id: req.user.id,
      store_name: String(store_name).trim(),
      category: String(category || 'General').trim(),
      priority: cleanPriority,
      subject: String(subject).trim(),
      message: cleanMsg,
      photo_url: photoUrl,
      lat: lat !== undefined && lat !== '' ? Number(lat) : null,
      lon: lon !== undefined && lon !== '' ? Number(lon) : null,
      status: 'open',
      admin_reply: '',
      messages: [{
        id: uuidv4(),
        sender_role: req.user.role === 'admin' ? 'admin' : 'pharmacist',
        sender_name: req.user.name,
        text: cleanMsg,
        created_at: now,
      }],
      created_at: now,
      updated_at: now,
    });
    res.status(201).json({ query: q });
  }));

  app.get('/api/queries', requireAuth, asyncHandler(async (req, res) => {
    const userId = req.user.role === 'admin' ? (req.query.userId ? String(req.query.userId) : null) : req.user.id;
    const status = req.query.status ? String(req.query.status) : null;
    const queries = await db.listQueries({ userId, status });
    res.json({ queries });
  }));

  app.get('/api/queries/:id', requireAuth, asyncHandler(async (req, res) => {
    const q = await db.findQueryById(req.params.id);
    if (!q) return res.status(404).json({ error: 'Query not found' });
    if (req.user.role !== 'admin' && q.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    res.json({ query: q });
  }));

  app.post('/api/queries/:id/messages', requireAuth, asyncHandler(async (req, res) => {
    const existing = await db.findQueryById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Query not found' });
    if (req.user.role !== 'admin' && existing.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (existing.status === 'resolved' && req.user.role !== 'admin') {
      return res.status(400).json({ error: 'This query is resolved. Raise a new query if needed.' });
    }
    const text = req.body && req.body.text ? String(req.body.text).trim() : '';
    if (!text) return res.status(400).json({ error: 'Message text is required' });

    const msg = {
      id: uuidv4(),
      sender_role: req.user.role === 'admin' ? 'admin' : 'pharmacist',
      sender_name: req.user.name,
      text,
      created_at: Date.now(),
    };
    const nextStatus = (req.user.role === 'admin' && req.body.status && ['open', 'in_progress', 'resolved'].includes(req.body.status))
      ? req.body.status
      : (req.user.role === 'admin' && existing.status === 'open' ? 'in_progress' : existing.status);

    const updated = await db.addQueryMessage(existing.id, msg, { status: nextStatus });
    res.status(201).json({ query: updated });
  }));

  app.patch('/api/queries/:id', requireAuth, requireAdmin, asyncHandler(async (req, res) => {
    const existing = await db.findQueryById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Query not found' });

    const { status, admin_reply } = req.body || {};
    const nextStatus = status && ['open', 'in_progress', 'resolved'].includes(status) ? status : existing.status;
    const nextReply = admin_reply !== undefined ? String(admin_reply).trim() : existing.admin_reply;
    let updated;
    if (admin_reply !== undefined && nextReply && nextReply !== existing.admin_reply) {
      updated = await db.addQueryMessage(existing.id, {
        id: uuidv4(),
        sender_role: 'admin',
        sender_name: req.user.name,
        text: nextReply,
        created_at: Date.now(),
      }, { status: nextStatus });
    } else {
      updated = await db.updateQuery(existing.id, {
        status: nextStatus,
        admin_reply: nextReply,
        updated_at: Date.now(),
      });
    }
    res.json({ query: updated });
  }));

  app.delete('/api/queries/:id', requireAuth, requireAdmin, asyncHandler(async (req, res) => {
    const existing = await db.findQueryById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Query not found' });
    await db.deleteQuery(existing.id);
    res.json({ ok: true });
  }));

  app.post('/api/targets', requireAuth, requireAdmin, asyncHandler(async (req, res) => {
    const { rep_id, target_month, target_amount } = req.body || {};
    const month = target_month ? String(target_month) : db.currentMonthIST();
    const amt = Number(target_amount);
    if (!rep_id || !Number.isFinite(amt) || amt < 0) {
      return res.status(400).json({ error: 'Valid rep_id and target_amount (>=0) are required' });
    }
    const rep = await db.findUserById(rep_id);
    if (!rep || rep.role !== 'rep') return res.status(404).json({ error: 'Rep user not found' });

    await db.upsertTarget(rep_id, month, amt, Date.now());
    res.json({ target: await getTargetSummaryForRep(rep_id, month) });
  }));

  app.get('/api/targets', requireAuth, asyncHandler(async (req, res) => {
    const month = req.query.month ? String(req.query.month) : db.currentMonthIST();
    const repFilter = req.user.role === 'admin' ? (req.query.repId ? String(req.query.repId) : null) : req.user.id;

    let reps = [];
    if (repFilter) {
      const one = await db.findUserPublicById(repFilter);
      if (one) reps = [one];
    } else {
      reps = await db.listActiveReps();
    }

    const targets = await Promise.all(reps.map(async (r) => ({
      rep_name: r.name,
      rep_phone: r.phone,
      territory: r.territory,
      ...(await getTargetSummaryForRep(r.id, month)),
    })));
    res.json({ month, targets });
  }));

  // ---------------- ADMIN DASHBOARD SUMMARY ----------------
  app.get('/api/dashboard/summary', requireAuth, requireAdmin, asyncHandler(async (req, res) => {
    const date = req.query.date ? String(req.query.date) : db.todayIST();
    const month = req.query.month ? String(req.query.month) : db.currentMonthIST();
    const kpis = await db.getDashboardKpis(date, month);
    res.json({ date, month, kpis });
  }));

  // ---------------- REMOTE LIVE SUPPORT (USER-ACCEPTED) ----------------
  app.post('/api/devices/register', requireAuth, asyncHandler(async (req, res) => {
    const { device_id, device_name = 'Android Field Device', platform = 'Android', os_version = '' } = req.body || {};
    const id = device_id ? String(device_id).trim() : `dev-${req.user.id}`;
    const now = Date.now();
    const device = await db.upsertDevice({
      id,
      rep_id: req.user.id,
      device_name: String(device_name).trim(),
      platform: String(platform).trim(),
      os_version: String(os_version).trim(),
      last_seen_at: now,
      created_at: now,
    });
    res.json({ device });
  }));

  app.get('/api/devices', requireAuth, requireAdmin, asyncHandler(async (_req, res) => {
    const devices = await db.listDevices();
    res.json({ devices });
  }));

  app.post('/api/support/request', requireAuth, requireAdmin, asyncHandler(async (req, res) => {
    const { device_id, media_type = 'both' } = req.body || {};
    if (!device_id || !['video', 'audio', 'both'].includes(media_type)) {
      return res.status(400).json({ error: 'Valid device_id and media_type (video|audio|both) are required' });
    }
    const dev = await db.findDeviceById(device_id);
    if (!dev) return res.status(404).json({ error: 'Registered device not found' });

    const sessionId = uuidv4();
    const now = Date.now();
    const session = await db.createSupportSession({
      id: sessionId,
      device_id: dev.id,
      rep_id: dev.rep_id,
      admin_id: req.user.id,
      media_type,
      status: 'requested',
      started_at: null,
      ended_at: null,
      end_reason: '',
      created_at: now,
    });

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
  }));

  app.post('/api/support/:sessionId/respond', requireAuth, asyncHandler(async (req, res) => {
    const session = await db.findSupportSessionById(req.params.sessionId);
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
    const updated = await db.updateSupportSession(session.id, {
      status: nextStatus,
      started_at: action === 'accept' ? now : null,
      ended_at: action === 'reject' ? now : null,
      end_reason: action === 'reject' ? 'Rejected by user' : '',
    });

    if (ioRef && ioRef.current) {
      ioRef.current.to('admins').emit('support:response', {
        session_id: session.id,
        device_id: session.device_id,
        action,
        status: nextStatus,
        at: now,
      });
    }
    res.json({ session: updated });
  }));

  app.post('/api/support/:sessionId/end', requireAuth, asyncHandler(async (req, res) => {
    const session = await db.findSupportSessionById(req.params.sessionId);
    if (!session) return res.status(404).json({ error: 'Support session not found' });
    if (req.user.role !== 'admin' && session.rep_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const now = Date.now();
    const reason = (req.body && req.body.reason) ? String(req.body.reason).trim() : `Ended by ${req.user.role}`;
    const updated = await db.updateSupportSession(session.id, {
      status: 'ended',
      ended_at: now,
      end_reason: reason,
    });

    if (ioRef && ioRef.current) {
      const payload = { session_id: session.id, device_id: session.device_id, reason, ended_at: now };
      ioRef.current.to(`session:${session.id}`).emit('support:ended', payload);
      ioRef.current.to(`device:${session.device_id}`).emit('support:ended', payload);
      ioRef.current.to('admins').emit('support:ended', payload);
    }
    res.json({ session: updated });
  }));

  app.get('/api/support/sessions', requireAuth, requireAdmin, asyncHandler(async (_req, res) => {
    const sessions = await db.listSupportSessions();
    res.json({ sessions });
  }));

  app.use((err, _req, res, _next) => {
    console.error(err);
    res.status(500).json({ error: err.message || 'Internal server error' });
  });

  return app;
}

function createServer() {
  const ioRef = { current: null };
  const app = createApp(ioRef);
  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: '*' } });
  ioRef.current = io;

  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.query?.token || '';
    if (!token) return next(new Error('Authentication required'));
    try {
      const payload = jwt.verify(String(token), JWT_SECRET);
      const user = await db.findUserPublicById(payload.sub);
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

    socket.on('device:join', async ({ device_id }) => {
      if (!device_id) return;
      socket.deviceId = String(device_id);
      socket.join(`device:${socket.deviceId}`);
      await db.setDeviceOnline(socket.deviceId, socket.user.id, true, Date.now());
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

    socket.on('disconnect', async () => {
      if (socket.deviceId) {
        await db.setDeviceOnline(socket.deviceId, null, false, Date.now());
        io.to('admins').emit('device:status', { device_id: socket.deviceId, online: false });
      }
    });
  });

  return { app, server, io };
}

if (require.main === module) {
  const PORT = Number(process.env.PORT || 4000);
  db.initDb()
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
