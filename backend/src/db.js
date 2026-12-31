const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');
const { MongoClient, Binary } = require('mongodb');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');

const DATA_DIR = path.join(__dirname, '..', 'data');
const UPLOAD_ROOT = path.join(__dirname, '..', 'uploads');
const DB_PATH = process.env.IMHOTEP_DB || path.join(DATA_DIR, 'imhotep.sqlite');

let mode = 'sqlite';
let mongoClient = null;
let mdb = null;
let SQL = null;
let sqldb = null;

function currentMonthIST() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 7);
}

function todayIST() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function istDateFromMs(ms) {
  return new Date(Number(ms) + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function istMonthFromMs(ms) {
  return new Date(Number(ms) + 5.5 * 3600 * 1000).toISOString().slice(0, 7);
}

function stripId(doc) {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return rest;
}

function saveSqlDb() {
  if (!sqldb) return;
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  fs.writeFileSync(DB_PATH, Buffer.from(sqldb.export()));
}

function sqlAll(sql, params = []) {
  const stmt = sqldb.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

function sqlOne(sql, params = []) {
  const rows = sqlAll(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

function sqlRun(sql, params = [], persist = true) {
  sqldb.run(sql, params);
  if (persist) saveSqlDb();
}

async function initDb() {
  const uri = process.env.MONGODB_URI ? process.env.MONGODB_URI.trim() : '';
  if (uri) {
    if (mdb) return;
    mode = 'mongo';
    mongoClient = new MongoClient(uri);
    await mongoClient.connect();
    mdb = mongoClient.db();

    await Promise.all([
      mdb.collection('users').createIndex({ id: 1 }, { unique: true }),
      mdb.collection('users').createIndex({ phone: 1 }, { unique: true }),
      mdb.collection('route_plans').createIndex({ id: 1 }, { unique: true }),
      mdb.collection('route_plans').createIndex({ rep_id: 1, route_date: 1 }),
      mdb.collection('route_stops').createIndex({ id: 1 }, { unique: true }),
      mdb.collection('route_stops').createIndex({ route_plan_id: 1, seq: 1 }),
      mdb.collection('attendance').createIndex({ id: 1 }, { unique: true }),
      mdb.collection('attendance').createIndex({ rep_id: 1, work_date: 1 }),
      mdb.collection('gps_points').createIndex({ rep_id: 1, recorded_at: -1 }),
      mdb.collection('gps_points').createIndex({ route_plan_id: 1, recorded_at: 1 }),
      mdb.collection('visits').createIndex({ id: 1 }, { unique: true }),
      mdb.collection('orders').createIndex({ id: 1 }, { unique: true }),
      mdb.collection('payments').createIndex({ id: 1 }, { unique: true }),
      mdb.collection('deliveries').createIndex({ id: 1 }, { unique: true }),
      mdb.collection('targets').createIndex({ rep_id: 1, target_month: 1 }, { unique: true }),
      mdb.collection('devices').createIndex({ id: 1 }, { unique: true }),
      mdb.collection('support_sessions').createIndex({ id: 1 }, { unique: true }),
      mdb.collection('queries').createIndex({ id: 1 }, { unique: true }),
      mdb.collection('queries').createIndex({ user_id: 1, created_at: -1 }),
      mdb.collection('media').createIndex({ key: 1 }, { unique: true }),
    ]);

    const existingAdmin = await mdb.collection('users').findOne({ role: 'admin' });
    if (!existingAdmin) {
      const now = Date.now();
      const adminPass = process.env.IMHOTEP_ADMIN_PASSWORD || 'Admin@123456';
      await mdb.collection('users').insertOne({
        id: uuidv4(),
        name: 'Imhotep Office Admin',
        phone: '9999999999',
        email: 'admin@imhotep.in',
        password_hash: bcrypt.hashSync(adminPass, 10),
        role: 'admin',
        territory: 'HQ',
        active: 1,
        created_at: now,
      });
    }
    console.log(`Connected to MongoDB database: ${mdb.databaseName}`);
    return;
  }

  // Offline / Local SQLite fallback (for tests without MONGODB_URI)
  if (sqldb) return;
  mode = 'sqlite';
  SQL = await initSqlJs();
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  sqldb = fs.existsSync(DB_PATH) ? new SQL.Database(fs.readFileSync(DB_PATH)) : new SQL.Database();

  sqldb.run(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT UNIQUE NOT NULL, email TEXT UNIQUE, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','rep','pharmacist')), territory TEXT DEFAULT '', active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS route_plans (id TEXT PRIMARY KEY, rep_id TEXT NOT NULL, route_date TEXT NOT NULL, title TEXT NOT NULL, notes TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'assigned', started_at INTEGER, ended_at INTEGER, created_by TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS route_stops (id TEXT PRIMARY KEY, route_plan_id TEXT NOT NULL, seq INTEGER NOT NULL, outlet_name TEXT NOT NULL, outlet_type TEXT NOT NULL DEFAULT 'Pharmacy', address TEXT DEFAULT '', lat REAL, lon REAL, contact_person TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', visited_at INTEGER);
    CREATE TABLE IF NOT EXISTS attendance (id TEXT PRIMARY KEY, rep_id TEXT NOT NULL, work_date TEXT NOT NULL, check_in_at INTEGER NOT NULL, check_in_lat REAL, check_in_lon REAL, check_in_acc REAL, selfie_url TEXT DEFAULT '', check_out_at INTEGER, check_out_lat REAL, check_out_lon REAL, status TEXT NOT NULL DEFAULT 'on_duty', notes TEXT DEFAULT '');
    CREATE TABLE IF NOT EXISTS gps_points (id TEXT PRIMARY KEY, rep_id TEXT NOT NULL, attendance_id TEXT, route_plan_id TEXT, lat REAL NOT NULL, lon REAL NOT NULL, accuracy REAL DEFAULT 0, speed REAL DEFAULT 0, recorded_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS visits (id TEXT PRIMARY KEY, rep_id TEXT NOT NULL, attendance_id TEXT, route_stop_id TEXT, company_name TEXT NOT NULL, person_met TEXT NOT NULL, person_phone TEXT DEFAULT '', category TEXT NOT NULL DEFAULT 'Pharmacy', notes TEXT DEFAULT '', next_visit_date TEXT DEFAULT '', lat REAL, lon REAL, accuracy REAL, photo_url TEXT DEFAULT '', visited_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, rep_id TEXT NOT NULL, visit_id TEXT, company_name TEXT NOT NULL, sku TEXT NOT NULL, qty INTEGER NOT NULL, unit_price REAL NOT NULL, total_amount REAL NOT NULL, notes TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', invoice_ref TEXT DEFAULT '', billed_amount REAL DEFAULT 0, order_month TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS payments (id TEXT PRIMARY KEY, rep_id TEXT NOT NULL, order_id TEXT, company_name TEXT NOT NULL, amount REAL NOT NULL, mode TEXT NOT NULL DEFAULT 'upi', reference_no TEXT DEFAULT '', notes TEXT DEFAULT '', proof_url TEXT DEFAULT '', collected_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS deliveries (id TEXT PRIMARY KEY, rep_id TEXT NOT NULL, company_name TEXT NOT NULL, address TEXT DEFAULT '', receiver_name TEXT NOT NULL, receiver_phone TEXT DEFAULT '', order_ref TEXT DEFAULT '', items_summary TEXT NOT NULL, notes TEXT DEFAULT '', lat REAL, lon REAL, accuracy REAL, photo_url TEXT DEFAULT '', delivered_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS targets (id TEXT PRIMARY KEY, rep_id TEXT NOT NULL, target_month TEXT NOT NULL, target_amount REAL NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(rep_id, target_month));
    CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, rep_id TEXT NOT NULL, device_name TEXT NOT NULL, platform TEXT NOT NULL DEFAULT 'Android', os_version TEXT DEFAULT '', online INTEGER NOT NULL DEFAULT 0, last_seen_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS support_sessions (id TEXT PRIMARY KEY, device_id TEXT NOT NULL, rep_id TEXT NOT NULL, admin_id TEXT NOT NULL, media_type TEXT NOT NULL DEFAULT 'both', status TEXT NOT NULL DEFAULT 'requested', started_at INTEGER, ended_at INTEGER, end_reason TEXT DEFAULT '', created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS queries (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, store_name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'General', priority TEXT NOT NULL DEFAULT 'normal', subject TEXT NOT NULL, message TEXT NOT NULL, photo_url TEXT DEFAULT '', lat REAL, lon REAL, status TEXT NOT NULL DEFAULT 'open', admin_reply TEXT DEFAULT '', messages_json TEXT DEFAULT '[]', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  `);
  try { sqldb.run("ALTER TABLE queries ADD COLUMN messages_json TEXT DEFAULT '[]'"); } catch {}

  const existingAdmin = sqlOne("SELECT id FROM users WHERE role='admin' LIMIT 1");
  if (!existingAdmin) {
    const now = Date.now();
    const adminPass = process.env.IMHOTEP_ADMIN_PASSWORD || 'Admin@123456';
    sqldb.run(
      'INSERT INTO users (id, name, phone, email, password_hash, role, territory, active, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [uuidv4(), 'Imhotep Office Admin', '9999999999', 'admin@imhotep.in', bcrypt.hashSync(adminPass, 10), 'admin', 'HQ', 1, now]
    );
  }
  saveSqlDb();
}

function isMongo() {
  return mode === 'mongo';
}

// ---------------- USERS ----------------
async function findUserByLogin(loginId) {
  if (isMongo()) {
    const escaped = loginId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return stripId(await mdb.collection('users').findOne({
      $or: [{ phone: loginId }, { email: { $regex: `^${escaped}$`, $options: 'i' } }],
    }));
  }
  return sqlOne('SELECT * FROM users WHERE (phone = ? OR lower(email) = lower(?)) LIMIT 1', [loginId, loginId]);
}

async function findUserPublicById(id) {
  if (isMongo()) {
    return stripId(await mdb.collection('users').findOne(
      { id },
      { projection: { password_hash: 0 } }
    ));
  }
  return sqlOne('SELECT id, name, phone, email, role, territory, active FROM users WHERE id = ?', [id]);
}

async function findUserById(id) {
  if (isMongo()) return stripId(await mdb.collection('users').findOne({ id }));
  return sqlOne('SELECT * FROM users WHERE id = ?', [id]);
}

async function findExistingUser(phone, email) {
  if (isMongo()) {
    const or = [{ phone }];
    if (email) {
      const escaped = email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      or.push({ email: { $regex: `^${escaped}$`, $options: 'i' } });
    }
    return stripId(await mdb.collection('users').findOne({ $or: or }));
  }
  return sqlOne('SELECT id FROM users WHERE phone = ? OR (email IS NOT NULL AND lower(email) = lower(?))', [phone, email || '']);
}

async function listUsers() {
  if (isMongo()) {
    const docs = await mdb.collection('users')
      .find({}, { projection: { password_hash: 0 } })
      .sort({ role: 1, name: 1 })
      .toArray();
    return docs.map(stripId);
  }
  return sqlAll('SELECT id, name, phone, email, role, territory, active, created_at FROM users ORDER BY role ASC, name ASC');
}

async function listActiveReps() {
  if (isMongo()) {
    const docs = await mdb.collection('users')
      .find({ role: 'rep', active: 1 }, { projection: { id: 1, name: 1, phone: 1, territory: 1 } })
      .sort({ name: 1 })
      .toArray();
    return docs.map(stripId);
  }
  return sqlAll("SELECT id, name, phone, territory FROM users WHERE role = 'rep' AND active = 1 ORDER BY name ASC");
}

async function createUser(user) {
  if (isMongo()) {
    await mdb.collection('users').insertOne({ ...user });
    return;
  }
  sqlRun(
    'INSERT INTO users (id, name, phone, email, password_hash, role, territory, active, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    [user.id, user.name, user.phone, user.email, user.password_hash, user.role, user.territory, user.active, user.created_at]
  );
}

async function updateUser(id, patch) {
  if (isMongo()) {
    await mdb.collection('users').updateOne({ id }, { $set: patch });
    return;
  }
  sqlRun(
    'UPDATE users SET name = ?, territory = ?, active = ?, password_hash = ? WHERE id = ?',
    [patch.name, patch.territory, patch.active, patch.password_hash, id]
  );
}

async function deleteUserCascade(uid) {
  if (isMongo()) {
    const plans = await mdb.collection('route_plans').find({ rep_id: uid }, { projection: { id: 1 } }).toArray();
    const planIds = plans.map((p) => p.id);
    if (planIds.length > 0) {
      await mdb.collection('route_stops').deleteMany({ route_plan_id: { $in: planIds } });
    }
    await Promise.all([
      mdb.collection('support_sessions').deleteMany({ rep_id: uid }),
      mdb.collection('devices').deleteMany({ rep_id: uid }),
      mdb.collection('payments').deleteMany({ rep_id: uid }),
      mdb.collection('deliveries').deleteMany({ rep_id: uid }),
      mdb.collection('orders').deleteMany({ rep_id: uid }),
      mdb.collection('visits').deleteMany({ rep_id: uid }),
      mdb.collection('gps_points').deleteMany({ rep_id: uid }),
      mdb.collection('attendance').deleteMany({ rep_id: uid }),
      mdb.collection('targets').deleteMany({ rep_id: uid }),
      mdb.collection('queries').deleteMany({ user_id: uid }),
      mdb.collection('route_plans').deleteMany({ rep_id: uid }),
      mdb.collection('users').deleteOne({ id: uid }),
    ]);
    return;
  }
  sqlRun('DELETE FROM support_sessions WHERE rep_id = ?', [uid], false);
  sqlRun('DELETE FROM devices WHERE rep_id = ?', [uid], false);
  sqlRun('DELETE FROM payments WHERE rep_id = ?', [uid], false);
  sqlRun('DELETE FROM deliveries WHERE rep_id = ?', [uid], false);
  sqlRun('DELETE FROM orders WHERE rep_id = ?', [uid], false);
  sqlRun('DELETE FROM visits WHERE rep_id = ?', [uid], false);
  sqlRun('DELETE FROM gps_points WHERE rep_id = ?', [uid], false);
  sqlRun('DELETE FROM attendance WHERE rep_id = ?', [uid], false);
  sqlRun('DELETE FROM targets WHERE rep_id = ?', [uid], false);
  sqlRun('DELETE FROM queries WHERE user_id = ?', [uid], false);
  sqlRun('DELETE FROM route_stops WHERE route_plan_id IN (SELECT id FROM route_plans WHERE rep_id = ?)', [uid], false);
  sqlRun('DELETE FROM route_plans WHERE rep_id = ?', [uid], false);
  sqlRun('DELETE FROM users WHERE id = ?', [uid]);
}

// ---------------- ROUTE PLANS ----------------
async function userMapByIds(ids) {
  const uniq = [...new Set(ids.filter(Boolean))];
  if (uniq.length === 0) return {};
  const docs = await mdb.collection('users').find({ id: { $in: uniq } }, { projection: { id: 1, name: 1, phone: 1, territory: 1 } }).toArray();
  const map = {};
  docs.forEach((u) => { map[u.id] = u; });
  return map;
}

async function attachStopsMongo(plans) {
  if (plans.length === 0) return [];
  const planIds = plans.map((p) => p.id);
  const stops = await mdb.collection('route_stops').find({ route_plan_id: { $in: planIds } }).sort({ seq: 1 }).toArray();
  const byPlan = {};
  stops.forEach((s) => {
    const clean = stripId(s);
    if (!byPlan[clean.route_plan_id]) byPlan[clean.route_plan_id] = [];
    byPlan[clean.route_plan_id].push(clean);
  });
  return plans.map((p) => ({ ...stripId(p), stops: byPlan[p.id] || [] }));
}

async function listRoutes({ date, repId }) {
  if (isMongo()) {
    const q = {};
    if (date) q.route_date = date;
    if (repId) q.rep_id = repId;
    const plans = await mdb.collection('route_plans').find(q).sort({ route_date: -1, created_at: -1 }).toArray();
    const umap = await userMapByIds(plans.map((p) => p.rep_id));
    const withStops = await attachStopsMongo(plans);
    return withStops.map((p) => ({
      ...p,
      rep_name: umap[p.rep_id]?.name || 'Unknown',
      rep_territory: umap[p.rep_id]?.territory || '',
    }));
  }
  let sql = 'SELECT rp.*, u.name AS rep_name, u.territory AS rep_territory FROM route_plans rp JOIN users u ON u.id = rp.rep_id WHERE 1=1';
  const params = [];
  if (date) { sql += ' AND rp.route_date = ?'; params.push(date); }
  if (repId) { sql += ' AND rp.rep_id = ?'; params.push(repId); }
  sql += ' ORDER BY rp.route_date DESC, rp.created_at DESC';
  const plans = sqlAll(sql, params);
  return plans.map((p) => ({ ...p, stops: sqlAll('SELECT * FROM route_stops WHERE route_plan_id = ? ORDER BY seq ASC', [p.id]) }));
}

async function listMyRoutes(repId, date) {
  if (isMongo()) {
    const plans = await mdb.collection('route_plans').find({ rep_id: repId, route_date: date }).sort({ created_at: -1 }).toArray();
    return attachStopsMongo(plans);
  }
  const plans = sqlAll('SELECT * FROM route_plans WHERE rep_id = ? AND route_date = ? ORDER BY created_at DESC', [repId, date]);
  return plans.map((p) => ({ ...p, stops: sqlAll('SELECT * FROM route_stops WHERE route_plan_id = ? ORDER BY seq ASC', [p.id]) }));
}

async function createRoutePlan(plan, stops) {
  if (isMongo()) {
    await mdb.collection('route_plans').insertOne({ ...plan });
    if (stops.length > 0) await mdb.collection('route_stops').insertMany(stops.map((s) => ({ ...s })));
    return { ...plan, stops };
  }
  sqlRun(
    'INSERT INTO route_plans (id, rep_id, route_date, title, notes, status, started_at, ended_at, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [plan.id, plan.rep_id, plan.route_date, plan.title, plan.notes, plan.status, plan.started_at, plan.ended_at, plan.created_by, plan.created_at],
    false
  );
  stops.forEach((s) => {
    sqlRun(
      'INSERT INTO route_stops (id, route_plan_id, seq, outlet_name, outlet_type, address, lat, lon, contact_person, status, visited_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [s.id, s.route_plan_id, s.seq, s.outlet_name, s.outlet_type, s.address, s.lat, s.lon, s.contact_person, s.status, s.visited_at],
      false
    );
  });
  saveSqlDb();
  return { ...plan, stops };
}

async function getRoutePlanById(id) {
  if (isMongo()) return stripId(await mdb.collection('route_plans').findOne({ id }));
  return sqlOne('SELECT * FROM route_plans WHERE id = ?', [id]);
}

async function deleteRoutePlan(id) {
  if (isMongo()) {
    await mdb.collection('route_stops').deleteMany({ route_plan_id: id });
    await mdb.collection('route_plans').deleteOne({ id });
    return;
  }
  sqlRun('DELETE FROM route_stops WHERE route_plan_id = ?', [id], false);
  sqlRun('DELETE FROM route_plans WHERE id = ?', [id]);
}

async function startRoutePlan(id, repId, now) {
  if (isMongo()) {
    await mdb.collection('route_plans').updateMany(
      { rep_id: repId, id: { $ne: id }, status: 'in_progress' },
      { $set: { status: 'completed', ended_at: now } }
    );
    const cur = await mdb.collection('route_plans').findOne({ id });
    await mdb.collection('route_plans').updateOne(
      { id },
      { $set: { status: 'in_progress', started_at: cur.started_at || now } }
    );
    const updated = await mdb.collection('route_plans').findOne({ id });
    return (await attachStopsMongo([updated]))[0];
  }
  sqlRun("UPDATE route_plans SET status = 'completed', ended_at = COALESCE(ended_at, ?) WHERE rep_id = ? AND id != ? AND status = 'in_progress'", [now, repId, id], false);
  sqlRun("UPDATE route_plans SET status = 'in_progress', started_at = COALESCE(started_at, ?) WHERE id = ?", [now, id]);
  const updated = sqlOne('SELECT * FROM route_plans WHERE id = ?', [id]);
  return { ...updated, stops: sqlAll('SELECT * FROM route_stops WHERE route_plan_id = ? ORDER BY seq ASC', [id]) };
}

async function endRoutePlan(id, now) {
  if (isMongo()) {
    await mdb.collection('route_plans').updateOne({ id }, { $set: { status: 'completed', ended_at: now } });
    const updated = await mdb.collection('route_plans').findOne({ id });
    return (await attachStopsMongo([updated]))[0];
  }
  sqlRun("UPDATE route_plans SET status = 'completed', ended_at = ? WHERE id = ?", [now, id]);
  const updated = sqlOne('SELECT * FROM route_plans WHERE id = ?', [id]);
  return { ...updated, stops: sqlAll('SELECT * FROM route_stops WHERE route_plan_id = ? ORDER BY seq ASC', [id]) };
}

async function getRouteStopWithOwner(stopId) {
  if (isMongo()) {
    const stop = stripId(await mdb.collection('route_stops').findOne({ id: stopId }));
    if (!stop) return null;
    const plan = await mdb.collection('route_plans').findOne({ id: stop.route_plan_id });
    return plan ? { ...stop, rep_id: plan.rep_id } : null;
  }
  return sqlOne('SELECT rs.*, rp.rep_id FROM route_stops rs JOIN route_plans rp ON rp.id = rs.route_plan_id WHERE rs.id = ?', [stopId]);
}

async function updateRouteStopStatus(stopId, routePlanId, status, visitedAt) {
  if (isMongo()) {
    await mdb.collection('route_stops').updateOne({ id: stopId }, { $set: { status, visited_at: visitedAt } });
    const rem = await mdb.collection('route_stops').countDocuments({ route_plan_id: routePlanId, status: 'pending' });
    const planStatus = rem === 0 ? 'completed' : 'in_progress';
    await mdb.collection('route_plans').updateOne({ id: routePlanId }, { $set: { status: planStatus } });
    return planStatus;
  }
  sqlRun('UPDATE route_stops SET status = ?, visited_at = ? WHERE id = ?', [status, visitedAt, stopId], false);
  const rem = sqlOne("SELECT COUNT(*) AS cnt FROM route_stops WHERE route_plan_id = ? AND status = 'pending'", [routePlanId]);
  const planStatus = rem && rem.cnt === 0 ? 'completed' : 'in_progress';
  sqlRun('UPDATE route_plans SET status = ? WHERE id = ?', [planStatus, routePlanId]);
  return planStatus;
}

// ---------------- ATTENDANCE ----------------
async function findActiveShift(repId) {
  if (isMongo()) {
    return stripId(await mdb.collection('attendance').findOne({ rep_id: repId, status: 'on_duty' }, { sort: { check_in_at: -1 } }));
  }
  return sqlOne("SELECT * FROM attendance WHERE rep_id = ? AND status = 'on_duty' ORDER BY check_in_at DESC LIMIT 1", [repId]);
}

async function createAttendance(att) {
  if (isMongo()) {
    await mdb.collection('attendance').insertOne({ ...att });
    return att;
  }
  sqlRun(
    `INSERT INTO attendance (id, rep_id, work_date, check_in_at, check_in_lat, check_in_lon, check_in_acc, selfie_url, check_out_at, check_out_lat, check_out_lon, status, notes)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [att.id, att.rep_id, att.work_date, att.check_in_at, att.check_in_lat, att.check_in_lon, att.check_in_acc, att.selfie_url, att.check_out_at, att.check_out_lat, att.check_out_lon, att.status, att.notes]
  );
  return att;
}

async function completeAttendance(id, patch) {
  if (isMongo()) {
    await mdb.collection('attendance').updateOne({ id }, { $set: patch });
    return stripId(await mdb.collection('attendance').findOne({ id }));
  }
  sqlRun(
    "UPDATE attendance SET check_out_at = ?, check_out_lat = ?, check_out_lon = ?, status = 'completed', notes = ? WHERE id = ?",
    [patch.check_out_at, patch.check_out_lat, patch.check_out_lon, patch.notes, id]
  );
  return sqlOne('SELECT * FROM attendance WHERE id = ?', [id]);
}

async function listAttendance({ date, month, repId }) {
  if (isMongo()) {
    const q = {};
    if (date) q.work_date = date;
    else if (month) {
      const escaped = month.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      q.work_date = { $regex: `^${escaped}` };
    }
    if (repId) q.rep_id = repId;
    const rows = await mdb.collection('attendance').find(q).sort({ check_in_at: -1 }).limit(200).toArray();
    const umap = await userMapByIds(rows.map((r) => r.rep_id));
    return rows.map((r) => ({
      ...stripId(r),
      rep_name: umap[r.rep_id]?.name || 'Unknown',
      rep_phone: umap[r.rep_id]?.phone || '',
      rep_territory: umap[r.rep_id]?.territory || '',
    }));
  }
  let sql = 'SELECT a.*, u.name AS rep_name, u.phone AS rep_phone, u.territory AS rep_territory FROM attendance a JOIN users u ON u.id = a.rep_id WHERE 1=1';
  const params = [];
  if (date) { sql += ' AND a.work_date = ?'; params.push(date); }
  else if (month) { sql += ' AND a.work_date LIKE ?'; params.push(`${month}%`); }
  if (repId) { sql += ' AND a.rep_id = ?'; params.push(repId); }
  sql += ' ORDER BY a.check_in_at DESC LIMIT 200';
  return sqlAll(sql, params);
}

// ---------------- GPS ----------------
async function findActiveBeat(repId) {
  if (isMongo()) {
    return stripId(await mdb.collection('route_plans').findOne({ rep_id: repId, status: 'in_progress' }, { sort: { started_at: -1 } }));
  }
  return sqlOne("SELECT id FROM route_plans WHERE rep_id = ? AND status = 'in_progress' ORDER BY started_at DESC LIMIT 1", [repId]);
}

async function insertGpsPoints(points, cutoffMs) {
  if (isMongo()) {
    if (points.length > 0) await mdb.collection('gps_points').insertMany(points.map((p) => ({ ...p })));
    await mdb.collection('gps_points').deleteMany({ recorded_at: { $lt: cutoffMs } });
    return;
  }
  points.forEach((p) => {
    sqlRun(
      'INSERT INTO gps_points (id, rep_id, attendance_id, route_plan_id, lat, lon, accuracy, speed, recorded_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [p.id, p.rep_id, p.attendance_id, p.route_plan_id, p.lat, p.lon, p.accuracy, p.speed, p.recorded_at, p.created_at],
      false
    );
  });
  sqlRun('DELETE FROM gps_points WHERE recorded_at < ?', [cutoffMs], false);
  saveSqlDb();
}

async function getLatestGpsPoint(repId) {
  if (isMongo()) {
    return stripId(await mdb.collection('gps_points').findOne(
      { rep_id: repId },
      { sort: { recorded_at: -1, _id: -1 }, projection: { lat: 1, lon: 1, accuracy: 1, speed: 1, recorded_at: 1 } }
    ));
  }
  return sqlOne('SELECT lat, lon, accuracy, speed, recorded_at FROM gps_points WHERE rep_id = ? ORDER BY recorded_at DESC, rowid DESC LIMIT 1', [repId]);
}

async function getTodayShiftForRep(repId, date) {
  if (isMongo()) {
    return stripId(await mdb.collection('attendance').findOne(
      { rep_id: repId, work_date: date },
      { sort: { check_in_at: -1 }, projection: { id: 1, status: 1, check_in_at: 1, check_out_at: 1, selfie_url: 1 } }
    ));
  }
  return sqlOne('SELECT id, status, check_in_at, check_out_at, selfie_url FROM attendance WHERE rep_id = ? AND work_date = ? ORDER BY check_in_at DESC LIMIT 1', [repId, date]);
}

async function getRouteGpsByPlan(plan) {
  if (isMongo()) {
    const stops = (await mdb.collection('route_stops').find({ route_plan_id: plan.id }).sort({ seq: 1 }).toArray()).map(stripId);
    let points = (await mdb.collection('gps_points').find({ route_plan_id: plan.id }).sort({ recorded_at: 1 }).limit(5000).toArray()).map(stripId);
    if (points.length === 0 && plan.started_at) {
      points = (await mdb.collection('gps_points').find({
        rep_id: plan.rep_id,
        recorded_at: { $gte: plan.started_at, $lte: plan.ended_at || Date.now() },
      }).sort({ recorded_at: 1 }).limit(5000).toArray()).map(stripId);
    }
    const u = await findUserPublicById(plan.rep_id);
    return { route: { ...plan, rep_name: u?.name || 'Unknown', stops }, points };
  }
  const repRow = sqlOne('SELECT name FROM users WHERE id = ?', [plan.rep_id]);
  const stops = sqlAll('SELECT * FROM route_stops WHERE route_plan_id = ? ORDER BY seq ASC', [plan.id]);
  let points = sqlAll('SELECT lat, lon, accuracy, speed, recorded_at FROM gps_points WHERE route_plan_id = ? ORDER BY recorded_at ASC LIMIT 5000', [plan.id]);
  if (points.length === 0 && plan.started_at) {
    points = sqlAll('SELECT lat, lon, accuracy, speed, recorded_at FROM gps_points WHERE rep_id = ? AND recorded_at >= ? AND recorded_at <= ? ORDER BY recorded_at ASC LIMIT 5000', [plan.rep_id, plan.started_at, plan.ended_at || Date.now()]);
  }
  return { route: { ...plan, rep_name: repRow?.name || 'Unknown', stops }, points };
}

async function getRouteGpsByDay(repId, date) {
  if (isMongo()) {
    const startMs = new Date(`${date}T00:00:00.000+05:30`).getTime();
    const endMs = startMs + 86400000;
    const docs = await mdb.collection('gps_points')
      .find({ rep_id: repId, recorded_at: { $gte: startMs, $lt: endMs } }, { projection: { lat: 1, lon: 1, accuracy: 1, speed: 1, recorded_at: 1 } })
      .sort({ recorded_at: 1 })
      .limit(5000)
      .toArray();
    return docs.map(stripId);
  }
  return sqlAll(
    "SELECT lat, lon, accuracy, speed, recorded_at FROM gps_points WHERE rep_id = ? AND date(recorded_at/1000 + 19800, 'unixepoch') = ? ORDER BY recorded_at ASC LIMIT 5000",
    [repId, date]
  );
}

// ---------------- VISITS ----------------
async function createVisit(visit) {
  if (isMongo()) {
    await mdb.collection('visits').insertOne({ ...visit });
    if (visit.route_stop_id) {
      await mdb.collection('route_stops').updateOne({ id: visit.route_stop_id }, { $set: { status: 'visited', visited_at: visit.visited_at } });
    }
    return visit;
  }
  sqlRun(
    `INSERT INTO visits (id, rep_id, attendance_id, route_stop_id, company_name, person_met, person_phone, category, notes, next_visit_date, lat, lon, accuracy, photo_url, visited_at, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [visit.id, visit.rep_id, visit.attendance_id, visit.route_stop_id, visit.company_name, visit.person_met, visit.person_phone, visit.category, visit.notes, visit.next_visit_date, visit.lat, visit.lon, visit.accuracy, visit.photo_url, visit.visited_at, visit.created_at]
  );
  if (visit.route_stop_id) {
    sqlRun("UPDATE route_stops SET status = 'visited', visited_at = ? WHERE id = ?", [visit.visited_at, visit.route_stop_id]);
  }
  return visit;
}

async function listVisits({ repId, date }) {
  if (isMongo()) {
    const q = {};
    if (repId) q.rep_id = repId;
    if (date) {
      const startMs = new Date(`${date}T00:00:00.000+05:30`).getTime();
      q.visited_at = { $gte: startMs, $lt: startMs + 86400000 };
    }
    const rows = await mdb.collection('visits').find(q).sort({ visited_at: -1 }).limit(200).toArray();
    const umap = await userMapByIds(rows.map((r) => r.rep_id));
    return rows.map((r) => ({ ...stripId(r), rep_name: umap[r.rep_id]?.name || 'Unknown' }));
  }
  let sql = 'SELECT v.*, u.name AS rep_name FROM visits v JOIN users u ON u.id = v.rep_id WHERE 1=1';
  const params = [];
  if (repId) { sql += ' AND v.rep_id = ?'; params.push(repId); }
  if (date) { sql += " AND date(v.visited_at/1000 + 19800, 'unixepoch') = ?"; params.push(date); }
  sql += ' ORDER BY v.visited_at DESC LIMIT 200';
  return sqlAll(sql, params);
}

async function countVisitsByRepOnDate(repId, date) {
  if (isMongo()) {
    const startMs = new Date(`${date}T00:00:00.000+05:30`).getTime();
    return mdb.collection('visits').countDocuments({ rep_id: repId, visited_at: { $gte: startMs, $lt: startMs + 86400000 } });
  }
  const row = sqlOne("SELECT COUNT(*) AS cnt FROM visits WHERE rep_id = ? AND date(visited_at/1000 + 19800, 'unixepoch') = ?", [repId, date]);
  return row ? row.cnt : 0;
}

// ---------------- ORDERS ----------------
async function createOrder(order) {
  if (isMongo()) {
    await mdb.collection('orders').insertOne({ ...order });
    return order;
  }
  sqlRun(
    `INSERT INTO orders (id, rep_id, visit_id, company_name, sku, qty, unit_price, total_amount, notes, status, invoice_ref, billed_amount, order_month, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [order.id, order.rep_id, order.visit_id, order.company_name, order.sku, order.qty, order.unit_price, order.total_amount, order.notes, order.status, order.invoice_ref, order.billed_amount, order.order_month, order.created_at]
  );
  return order;
}

async function listOrders({ repId, month }) {
  if (isMongo()) {
    const q = {};
    if (repId) q.rep_id = repId;
    if (month) q.order_month = month;
    const rows = await mdb.collection('orders').find(q).sort({ created_at: -1 }).limit(250).toArray();
    const umap = await userMapByIds(rows.map((r) => r.rep_id));
    return rows.map((r) => ({ ...stripId(r), rep_name: umap[r.rep_id]?.name || 'Unknown' }));
  }
  let sql = 'SELECT o.*, u.name AS rep_name FROM orders o JOIN users u ON u.id = o.rep_id WHERE 1=1';
  const params = [];
  if (repId) { sql += ' AND o.rep_id = ?'; params.push(repId); }
  if (month) { sql += ' AND o.order_month = ?'; params.push(month); }
  sql += ' ORDER BY o.created_at DESC LIMIT 250';
  return sqlAll(sql, params);
}

async function findOrderById(id) {
  if (isMongo()) return stripId(await mdb.collection('orders').findOne({ id }));
  return sqlOne('SELECT * FROM orders WHERE id = ?', [id]);
}

async function updateOrder(id, patch) {
  if (isMongo()) {
    await mdb.collection('orders').updateOne({ id }, { $set: patch });
    return stripId(await mdb.collection('orders').findOne({ id }));
  }
  sqlRun('UPDATE orders SET status = ?, invoice_ref = ?, billed_amount = ? WHERE id = ?', [patch.status, patch.invoice_ref, patch.billed_amount, id]);
  return sqlOne('SELECT * FROM orders WHERE id = ?', [id]);
}

async function deleteOrder(id) {
  if (isMongo()) {
    await mdb.collection('orders').deleteOne({ id });
    return;
  }
  sqlRun('DELETE FROM orders WHERE id = ?', [id]);
}

async function getOrderStatsForRepMonth(repId, month) {
  if (isMongo()) {
    const rows = await mdb.collection('orders').find({ rep_id: repId, order_month: month, status: { $ne: 'cancelled' } }).toArray();
    const achieved = rows.reduce((sum, r) => sum + Number(r.total_amount || 0), 0);
    return { achieved, orders_count: rows.length };
  }
  const agg = sqlOne("SELECT COALESCE(SUM(total_amount), 0) AS achieved, COUNT(*) AS orders_count FROM orders WHERE rep_id = ? AND order_month = ? AND status != 'cancelled'", [repId, month]);
  return { achieved: agg ? Number(agg.achieved) : 0, orders_count: agg ? agg.orders_count : 0 };
}

// ---------------- PAYMENTS ----------------
async function createPayment(payment) {
  if (isMongo()) {
    await mdb.collection('payments').insertOne({ ...payment });
    return payment;
  }
  sqlRun(
    `INSERT INTO payments (id, rep_id, order_id, company_name, amount, mode, reference_no, notes, proof_url, collected_at, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [payment.id, payment.rep_id, payment.order_id, payment.company_name, payment.amount, payment.mode, payment.reference_no, payment.notes, payment.proof_url, payment.collected_at, payment.created_at]
  );
  return payment;
}

async function listPayments({ repId }) {
  if (isMongo()) {
    const q = repId ? { rep_id: repId } : {};
    const rows = await mdb.collection('payments').find(q).sort({ collected_at: -1 }).limit(250).toArray();
    const umap = await userMapByIds(rows.map((r) => r.rep_id));
    return rows.map((r) => ({ ...stripId(r), rep_name: umap[r.rep_id]?.name || 'Unknown' }));
  }
  let sql = 'SELECT p.*, u.name AS rep_name FROM payments p JOIN users u ON u.id = p.rep_id WHERE 1=1';
  const params = [];
  if (repId) { sql += ' AND p.rep_id = ?'; params.push(repId); }
  sql += ' ORDER BY p.collected_at DESC LIMIT 250';
  return sqlAll(sql, params);
}

// ---------------- DELIVERIES ----------------
async function createDelivery(delivery) {
  if (isMongo()) {
    await mdb.collection('deliveries').insertOne({ ...delivery });
    return delivery;
  }
  sqlRun(
    `INSERT INTO deliveries (id, rep_id, company_name, address, receiver_name, receiver_phone, order_ref, items_summary, notes, lat, lon, accuracy, photo_url, delivered_at, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [delivery.id, delivery.rep_id, delivery.company_name, delivery.address, delivery.receiver_name, delivery.receiver_phone, delivery.order_ref, delivery.items_summary, delivery.notes, delivery.lat, delivery.lon, delivery.accuracy, delivery.photo_url, delivery.delivered_at, delivery.created_at]
  );
  return delivery;
}

async function listDeliveries({ repId }) {
  if (isMongo()) {
    const q = repId ? { rep_id: repId } : {};
    const rows = await mdb.collection('deliveries').find(q).sort({ delivered_at: -1 }).limit(250).toArray();
    const umap = await userMapByIds(rows.map((r) => r.rep_id));
    return rows.map((r) => ({ ...stripId(r), rep_name: umap[r.rep_id]?.name || 'Unknown' }));
  }
  let sql = 'SELECT d.*, u.name AS rep_name FROM deliveries d JOIN users u ON u.id = d.rep_id WHERE 1=1';
  const params = [];
  if (repId) { sql += ' AND d.rep_id = ?'; params.push(repId); }
  sql += ' ORDER BY d.delivered_at DESC LIMIT 250';
  return sqlAll(sql, params);
}

// ---------------- TARGETS ----------------
async function getTargetForRepMonth(repId, month) {
  if (isMongo()) return stripId(await mdb.collection('targets').findOne({ rep_id: repId, target_month: month }));
  return sqlOne('SELECT * FROM targets WHERE rep_id = ? AND target_month = ?', [repId, month]);
}

async function upsertTarget(repId, month, amount, now) {
  if (isMongo()) {
    await mdb.collection('targets').updateOne(
      { rep_id: repId, target_month: month },
      {
        $set: { target_amount: amount, updated_at: now },
        $setOnInsert: { id: uuidv4(), rep_id: repId, target_month: month, created_at: now },
      },
      { upsert: true }
    );
    return;
  }
  const existing = sqlOne('SELECT id FROM targets WHERE rep_id = ? AND target_month = ?', [repId, month]);
  if (existing) sqlRun('UPDATE targets SET target_amount = ?, updated_at = ? WHERE id = ?', [amount, now, existing.id]);
  else sqlRun('INSERT INTO targets VALUES (?,?,?,?,?,?)', [uuidv4(), repId, month, amount, now, now]);
}

// ---------------- DASHBOARD KPIs ----------------
async function getRepTodaySummary(repId, date) {
  if (isMongo()) {
    const startDay = new Date(`${date}T00:00:00.000+05:30`).getTime();
    const endDay = startDay + 86400000;
    const [visitsCount, ordersRows, paymentsRows, deliveriesCount] = await Promise.all([
      mdb.collection('visits').countDocuments({ rep_id: repId, visited_at: { $gte: startDay, $lt: endDay } }),
      mdb.collection('orders').find({ rep_id: repId, created_at: { $gte: startDay, $lt: endDay }, status: { $ne: 'cancelled' } }).toArray(),
      mdb.collection('payments').find({ rep_id: repId, collected_at: { $gte: startDay, $lt: endDay } }).toArray(),
      mdb.collection('deliveries').countDocuments({ rep_id: repId, delivered_at: { $gte: startDay, $lt: endDay } }),
    ]);
    return {
      date,
      visits_count: visitsCount,
      orders_count: ordersRows.length,
      orders_amount: ordersRows.reduce((s, o) => s + Number(o.total_amount || 0), 0),
      payments_count: paymentsRows.length,
      payments_amount: paymentsRows.reduce((s, p) => s + Number(p.amount || 0), 0),
      deliveries_count: deliveriesCount,
    };
  }
  const v = sqlOne("SELECT COUNT(*) AS cnt FROM visits WHERE rep_id = ? AND strftime('%Y-%m-%d', visited_at/1000 + 19800, 'unixepoch') = ?", [repId, date]);
  const o = sqlOne("SELECT COUNT(*) AS cnt, COALESCE(SUM(total_amount),0) AS amt FROM orders WHERE rep_id = ? AND status != 'cancelled' AND strftime('%Y-%m-%d', created_at/1000 + 19800, 'unixepoch') = ?", [repId, date]);
  const p = sqlOne("SELECT COUNT(*) AS cnt, COALESCE(SUM(amount),0) AS amt FROM payments WHERE rep_id = ? AND strftime('%Y-%m-%d', collected_at/1000 + 19800, 'unixepoch') = ?", [repId, date]);
  const d = sqlOne("SELECT COUNT(*) AS cnt FROM deliveries WHERE rep_id = ? AND strftime('%Y-%m-%d', delivered_at/1000 + 19800, 'unixepoch') = ?", [repId, date]);
  return {
    date,
    visits_count: v ? v.cnt : 0,
    orders_count: o ? o.cnt : 0,
    orders_amount: o ? o.amt : 0,
    payments_count: p ? p.cnt : 0,
    payments_amount: p ? p.amt : 0,
    deliveries_count: d ? d.cnt : 0,
  };
}

async function getDashboardKpis(date, month) {
  if (isMongo()) {
    const startDay = new Date(`${date}T00:00:00.000+05:30`).getTime();
    const endDay = startDay + 86400000;
    const startMonth = new Date(`${month}-01T00:00:00.000+05:30`).getTime();
    const [yr, mo] = month.split('-').map(Number);
    const nextMonthStr = mo === 12 ? `${yr + 1}-01` : `${yr}-${String(mo + 1).padStart(2, '0')}`;
    const endMonth = new Date(`${nextMonthStr}-01T00:00:00.000+05:30`).getTime();

    const [totalReps, onDutyNow, checkedInIds, visitsToday, ordersMonthRows, paymentsMonthRows] = await Promise.all([
      mdb.collection('users').countDocuments({ role: 'rep', active: 1 }),
      mdb.collection('attendance').countDocuments({ work_date: date, status: 'on_duty' }),
      mdb.collection('attendance').distinct('rep_id', { work_date: date }),
      mdb.collection('visits').countDocuments({ visited_at: { $gte: startDay, $lt: endDay } }),
      mdb.collection('orders').find({ order_month: month, status: { $ne: 'cancelled' } }).toArray(),
      mdb.collection('payments').find({ collected_at: { $gte: startMonth, $lt: endMonth } }).toArray(),
    ]);
    return {
      total_reps: totalReps,
      on_duty_now: onDutyNow,
      checked_in_today: checkedInIds.length,
      visits_today: visitsToday,
      orders_month_count: ordersMonthRows.length,
      orders_month_amount: ordersMonthRows.reduce((s, o) => s + Number(o.total_amount || 0), 0),
      payments_month_count: paymentsMonthRows.length,
      payments_month_amount: paymentsMonthRows.reduce((s, p) => s + Number(p.amount || 0), 0),
    };
  }
  const reps = sqlAll("SELECT id FROM users WHERE role = 'rep' AND active = 1");
  const onDutyCount = sqlOne("SELECT COUNT(*) AS cnt FROM attendance WHERE work_date = ? AND status = 'on_duty'", [date]);
  const checkedInToday = sqlOne('SELECT COUNT(DISTINCT rep_id) AS cnt FROM attendance WHERE work_date = ?', [date]);
  const visitsToday = sqlOne("SELECT COUNT(*) AS cnt FROM visits WHERE date(visited_at/1000 + 19800, 'unixepoch') = ?", [date]);
  const ordersMonth = sqlOne("SELECT COUNT(*) AS cnt, COALESCE(SUM(total_amount),0) AS amt FROM orders WHERE order_month = ? AND status != 'cancelled'", [month]);
  const paymentsMonth = sqlOne("SELECT COUNT(*) AS cnt, COALESCE(SUM(amount),0) AS amt FROM payments WHERE strftime('%Y-%m', collected_at/1000 + 19800, 'unixepoch') = ?", [month]);
  return {
    total_reps: reps.length,
    on_duty_now: onDutyCount ? onDutyCount.cnt : 0,
    checked_in_today: checkedInToday ? checkedInToday.cnt : 0,
    visits_today: visitsToday ? visitsToday.cnt : 0,
    orders_month_count: ordersMonth ? ordersMonth.cnt : 0,
    orders_month_amount: ordersMonth ? ordersMonth.amt : 0,
    payments_month_count: paymentsMonth ? paymentsMonth.cnt : 0,
    payments_month_amount: paymentsMonth ? paymentsMonth.amt : 0,
  };
}

// ---------------- DEVICES & LIVE SUPPORT ----------------
async function upsertDevice(dev) {
  if (isMongo()) {
    await mdb.collection('devices').updateOne(
      { id: dev.id },
      {
        $set: { rep_id: dev.rep_id, device_name: dev.device_name, platform: dev.platform, os_version: dev.os_version, last_seen_at: dev.last_seen_at },
        $setOnInsert: { id: dev.id, online: 0, created_at: dev.created_at },
      },
      { upsert: true }
    );
    return stripId(await mdb.collection('devices').findOne({ id: dev.id }));
  }
  const existing = sqlOne('SELECT id FROM devices WHERE id = ?', [dev.id]);
  if (existing) {
    sqlRun('UPDATE devices SET rep_id = ?, device_name = ?, platform = ?, os_version = ?, last_seen_at = ? WHERE id = ?', [dev.rep_id, dev.device_name, dev.platform, dev.os_version, dev.last_seen_at, dev.id]);
  } else {
    sqlRun('INSERT INTO devices (id, rep_id, device_name, platform, os_version, online, last_seen_at, created_at) VALUES (?,?,?,?,?,?,?,?)', [dev.id, dev.rep_id, dev.device_name, dev.platform, dev.os_version, 0, dev.last_seen_at, dev.created_at]);
  }
  return sqlOne('SELECT * FROM devices WHERE id = ?', [dev.id]);
}

async function setDeviceOnline(deviceId, repId, online, now) {
  if (isMongo()) {
    const q = repId ? { id: deviceId, rep_id: repId } : { id: deviceId };
    await mdb.collection('devices').updateOne(q, { $set: { online: online ? 1 : 0, last_seen_at: now } });
    return;
  }
  if (repId) sqlRun('UPDATE devices SET online = ?, last_seen_at = ? WHERE id = ? AND rep_id = ?', [online ? 1 : 0, now, deviceId, repId]);
  else sqlRun('UPDATE devices SET online = ?, last_seen_at = ? WHERE id = ?', [online ? 1 : 0, now, deviceId]);
}

async function listDevices() {
  if (isMongo()) {
    const rows = await mdb.collection('devices').find({}).sort({ online: -1, last_seen_at: -1 }).toArray();
    const umap = await userMapByIds(rows.map((r) => r.rep_id));
    return rows.map((d) => ({
      ...stripId(d),
      rep_name: umap[d.rep_id]?.name || 'Unknown',
      rep_phone: umap[d.rep_id]?.phone || '',
      rep_territory: umap[d.rep_id]?.territory || '',
    }));
  }
  return sqlAll('SELECT d.*, u.name AS rep_name, u.phone AS rep_phone, u.territory AS rep_territory FROM devices d JOIN users u ON u.id = d.rep_id ORDER BY d.online DESC, d.last_seen_at DESC');
}

async function findDeviceById(id) {
  if (isMongo()) return stripId(await mdb.collection('devices').findOne({ id }));
  return sqlOne('SELECT * FROM devices WHERE id = ?', [id]);
}

async function createSupportSession(s) {
  if (isMongo()) {
    await mdb.collection('support_sessions').insertOne({ ...s });
    return s;
  }
  sqlRun('INSERT INTO support_sessions (id, device_id, rep_id, admin_id, media_type, status, started_at, ended_at, end_reason, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)', [s.id, s.device_id, s.rep_id, s.admin_id, s.media_type, s.status, s.started_at, s.ended_at, s.end_reason, s.created_at]);
  return s;
}

async function findSupportSessionById(id) {
  if (isMongo()) return stripId(await mdb.collection('support_sessions').findOne({ id }));
  return sqlOne('SELECT * FROM support_sessions WHERE id = ?', [id]);
}

async function updateSupportSession(id, patch) {
  if (isMongo()) {
    await mdb.collection('support_sessions').updateOne({ id }, { $set: patch });
    return stripId(await mdb.collection('support_sessions').findOne({ id }));
  }
  sqlRun('UPDATE support_sessions SET status = ?, started_at = COALESCE(?, started_at), ended_at = ?, end_reason = ? WHERE id = ?', [patch.status, patch.started_at ?? null, patch.ended_at ?? null, patch.end_reason ?? '', id]);
  return sqlOne('SELECT * FROM support_sessions WHERE id = ?', [id]);
}

async function listSupportSessions() {
  if (isMongo()) {
    const rows = await mdb.collection('support_sessions').find({}).sort({ created_at: -1 }).limit(100).toArray();
    const umap = await userMapByIds([...rows.map((r) => r.rep_id), ...rows.map((r) => r.admin_id)]);
    const devIds = [...new Set(rows.map((r) => r.device_id))];
    const devs = devIds.length ? await mdb.collection('devices').find({ id: { $in: devIds } }).toArray() : [];
    const dmap = {};
    devs.forEach((d) => { dmap[d.id] = d; });
    return rows.map((s) => ({
      ...stripId(s),
      rep_name: umap[s.rep_id]?.name || 'Unknown',
      admin_name: umap[s.admin_id]?.name || 'Admin',
      device_name: dmap[s.device_id]?.device_name || 'Android Device',
    }));
  }
  return sqlAll(`SELECT s.*, u.name AS rep_name, d.device_name, a.name AS admin_name FROM support_sessions s JOIN users u ON u.id = s.rep_id JOIN devices d ON d.id = s.device_id JOIN users a ON a.id = s.admin_id ORDER BY s.created_at DESC LIMIT 100`);
}

// ---------------- PHARMACIST QUERIES ----------------
function normalizeQuery(row) {
  if (!row) return null;
  let msgs = Array.isArray(row.messages) ? row.messages : [];
  if (!msgs.length && row.messages_json) {
    try { msgs = JSON.parse(row.messages_json); } catch { msgs = []; }
  }
  if (!msgs.length && row.message) {
    msgs = [{ id: 'init', sender_role: 'pharmacist', sender_name: row.user_name || 'Pharmacist', text: row.message, created_at: row.created_at }];
    if (row.admin_reply) {
      msgs.push({ id: 'init-reply', sender_role: 'admin', sender_name: 'Admin', text: row.admin_reply, created_at: row.updated_at || row.created_at });
    }
  }
  const { messages_json, ...rest } = row;
  return { ...rest, messages: msgs };
}

async function createQuery(q) {
  if (isMongo()) {
    await mdb.collection('queries').insertOne({ ...q });
    return q;
  }
  sqlRun(
    `INSERT INTO queries (id, user_id, store_name, category, priority, subject, message, photo_url, lat, lon, status, admin_reply, messages_json, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [q.id, q.user_id, q.store_name, q.category, q.priority, q.subject, q.message, q.photo_url, q.lat, q.lon, q.status, q.admin_reply, JSON.stringify(q.messages || []), q.created_at, q.updated_at]
  );
  return q;
}

async function listQueries({ userId, status }) {
  if (isMongo()) {
    const q = {};
    if (userId) q.user_id = userId;
    if (status) q.status = status;
    const rows = await mdb.collection('queries').find(q).sort({ updated_at: -1, created_at: -1 }).limit(250).toArray();
    const umap = await userMapByIds(rows.map((r) => r.user_id));
    return rows.map((r) => normalizeQuery({
      ...stripId(r),
      user_name: umap[r.user_id]?.name || 'Unknown',
      user_phone: umap[r.user_id]?.phone || '',
      user_role: umap[r.user_id]?.role || 'pharmacist',
      territory: umap[r.user_id]?.territory || '',
    }));
  }
  let sql = 'SELECT q.*, u.name AS user_name, u.phone AS user_phone, u.role AS user_role, u.territory FROM queries q JOIN users u ON u.id = q.user_id WHERE 1=1';
  const params = [];
  if (userId) { sql += ' AND q.user_id = ?'; params.push(userId); }
  if (status) { sql += ' AND q.status = ?'; params.push(status); }
  sql += ' ORDER BY q.updated_at DESC, q.created_at DESC LIMIT 250';
  return sqlAll(sql, params).map(normalizeQuery);
}

async function findQueryById(id) {
  if (isMongo()) {
    const doc = stripId(await mdb.collection('queries').findOne({ id }));
    if (!doc) return null;
    const u = await findUserPublicById(doc.user_id);
    return normalizeQuery({ ...doc, user_name: u?.name || 'Pharmacist', user_phone: u?.phone || '' });
  }
  const row = sqlOne('SELECT q.*, u.name AS user_name, u.phone AS user_phone FROM queries q JOIN users u ON u.id = q.user_id WHERE q.id = ?', [id]);
  return normalizeQuery(row);
}

async function updateQuery(id, patch) {
  if (isMongo()) {
    await mdb.collection('queries').updateOne({ id }, { $set: patch });
    return findQueryById(id);
  }
  sqlRun('UPDATE queries SET status = ?, admin_reply = ?, updated_at = ? WHERE id = ?', [patch.status, patch.admin_reply, patch.updated_at, id]);
  return findQueryById(id);
}

async function addQueryMessage(id, msg, patch = {}) {
  const existing = await findQueryById(id);
  if (!existing) return null;
  const nextMsgs = [...(existing.messages || []), msg];
  const nextSet = { ...patch, updated_at: msg.created_at };
  if (msg.sender_role === 'admin') nextSet.admin_reply = msg.text;

  if (isMongo()) {
    await mdb.collection('queries').updateOne({ id }, { $set: { ...nextSet, messages: nextMsgs } });
    return findQueryById(id);
  }
  sqlRun(
    'UPDATE queries SET status = ?, admin_reply = ?, messages_json = ?, updated_at = ? WHERE id = ?',
    [nextSet.status || existing.status, nextSet.admin_reply !== undefined ? nextSet.admin_reply : existing.admin_reply, JSON.stringify(nextMsgs), nextSet.updated_at, id]
  );
  return findQueryById(id);
}

async function deleteQuery(id) {
  if (isMongo()) {
    await mdb.collection('queries').deleteOne({ id });
    return;
  }
  sqlRun('DELETE FROM queries WHERE id = ?', [id]);
}

// ---------------- MEDIA (SELFIE / STORE / PAYMENT PROOF) ----------------
async function saveMedia(folder, file) {
  if (!file || !file.buffer) return '';
  const ext = path.extname(file.originalname || '.jpg').toLowerCase();
  const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
  const filename = `${Date.now()}-${uuidv4().slice(0, 8)}${safeExt}`;
  const key = `${folder}/${filename}`;

  if (isMongo()) {
    await mdb.collection('media').insertOne({
      key,
      mime: file.mimetype || 'image/jpeg',
      data: new Binary(file.buffer),
      created_at: Date.now(),
    });
  } else {
    const destDir = path.join(UPLOAD_ROOT, folder);
    fs.mkdirSync(destDir, { recursive: true });
    fs.writeFileSync(path.join(destDir, filename), file.buffer);
  }
  return `/uploads/${key}`;
}

async function getMedia(folder, filename) {
  const key = `${folder}/${filename}`;
  if (isMongo()) {
    const doc = await mdb.collection('media').findOne({ key });
    if (!doc) return null;
    const buf = doc.data && doc.data.buffer ? Buffer.from(doc.data.buffer) : Buffer.from(doc.data);
    return { mime: doc.mime || 'image/jpeg', buffer: buf };
  }
  const filePath = path.join(UPLOAD_ROOT, folder, path.basename(filename));
  if (!fs.existsSync(filePath)) return null;
  return { mime: 'image/jpeg', buffer: fs.readFileSync(filePath) };
}

module.exports = {
  initDb,
  isMongo,
  currentMonthIST,
  todayIST,
  istDateFromMs,
  istMonthFromMs,
  findUserByLogin,
  findUserPublicById,
  findUserById,
  findExistingUser,
  listUsers,
  listActiveReps,
  createUser,
  updateUser,
  deleteUserCascade,
  listRoutes,
  listMyRoutes,
  createRoutePlan,
  getRoutePlanById,
  deleteRoutePlan,
  startRoutePlan,
  endRoutePlan,
  getRouteStopWithOwner,
  updateRouteStopStatus,
  findActiveShift,
  createAttendance,
  completeAttendance,
  listAttendance,
  findActiveBeat,
  insertGpsPoints,
  getLatestGpsPoint,
  getTodayShiftForRep,
  getRouteGpsByPlan,
  getRouteGpsByDay,
  createVisit,
  listVisits,
  countVisitsByRepOnDate,
  createOrder,
  listOrders,
  findOrderById,
  updateOrder,
  deleteOrder,
  getOrderStatsForRepMonth,
  createPayment,
  listPayments,
  createDelivery,
  listDeliveries,
  getTargetForRepMonth,
  upsertTarget,
  getRepTodaySummary,
  getDashboardKpis,
  upsertDevice,
  setDeviceOnline,
  listDevices,
  findDeviceById,
  createSupportSession,
  findSupportSessionById,
  updateSupportSession,
  listSupportSessions,
  createQuery,
  listQueries,
  findQueryById,
  updateQuery,
  addQueryMessage,
  deleteQuery,
  saveMedia,
  getMedia,
};
