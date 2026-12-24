const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = process.env.IMHOTEP_DB || path.join(DATA_DIR, 'imhotep.sqlite');

let SQL = null;
let db = null;

function saveDb() {
  if (!db) return;
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const data = db.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

function queryAll(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function queryOne(sql, params = []) {
  const rows = queryAll(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

function run(sql, params = [], persist = true) {
  db.run(sql, params);
  if (persist) saveDb();
}

function currentMonthIST() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 7);
}

function todayIST() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

async function initDb() {
  if (db) return db;
  SQL = await initSqlJs();
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin','rep')),
      territory TEXT DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS route_plans (
      id TEXT PRIMARY KEY,
      rep_id TEXT NOT NULL,
      route_date TEXT NOT NULL,
      title TEXT NOT NULL,
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'assigned' CHECK(status IN ('assigned','in_progress','completed')),
      created_by TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (rep_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS route_stops (
      id TEXT PRIMARY KEY,
      route_plan_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      outlet_name TEXT NOT NULL,
      outlet_type TEXT NOT NULL DEFAULT 'Pharmacy',
      address TEXT DEFAULT '',
      lat REAL,
      lon REAL,
      contact_person TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','visited','skipped')),
      visited_at INTEGER,
      FOREIGN KEY (route_plan_id) REFERENCES route_plans(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id TEXT PRIMARY KEY,
      rep_id TEXT NOT NULL,
      work_date TEXT NOT NULL,
      check_in_at INTEGER NOT NULL,
      check_in_lat REAL,
      check_in_lon REAL,
      check_in_acc REAL,
      selfie_url TEXT DEFAULT '',
      check_out_at INTEGER,
      check_out_lat REAL,
      check_out_lon REAL,
      status TEXT NOT NULL DEFAULT 'on_duty' CHECK(status IN ('on_duty','completed')),
      notes TEXT DEFAULT '',
      FOREIGN KEY (rep_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS gps_points (
      id TEXT PRIMARY KEY,
      rep_id TEXT NOT NULL,
      attendance_id TEXT,
      lat REAL NOT NULL,
      lon REAL NOT NULL,
      accuracy REAL DEFAULT 0,
      speed REAL DEFAULT 0,
      recorded_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (rep_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS visits (
      id TEXT PRIMARY KEY,
      rep_id TEXT NOT NULL,
      attendance_id TEXT,
      route_stop_id TEXT,
      company_name TEXT NOT NULL,
      person_met TEXT NOT NULL,
      person_phone TEXT DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Pharmacy',
      notes TEXT DEFAULT '',
      next_visit_date TEXT DEFAULT '',
      lat REAL,
      lon REAL,
      accuracy REAL,
      photo_url TEXT DEFAULT '',
      visited_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (rep_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      rep_id TEXT NOT NULL,
      visit_id TEXT,
      company_name TEXT NOT NULL,
      sku TEXT NOT NULL,
      qty INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      total_amount REAL NOT NULL,
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','invoiced','cancelled')),
      invoice_ref TEXT DEFAULT '',
      billed_amount REAL DEFAULT 0,
      order_month TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (rep_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      rep_id TEXT NOT NULL,
      order_id TEXT,
      company_name TEXT NOT NULL,
      amount REAL NOT NULL,
      mode TEXT NOT NULL DEFAULT 'upi' CHECK(mode IN ('cash','upi','bank_transfer','cheque')),
      reference_no TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      proof_url TEXT DEFAULT '',
      collected_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (rep_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS targets (
      id TEXT PRIMARY KEY,
      rep_id TEXT NOT NULL,
      target_month TEXT NOT NULL,
      target_amount REAL NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE(rep_id, target_month),
      FOREIGN KEY (rep_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      rep_id TEXT NOT NULL,
      device_name TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT 'Android',
      os_version TEXT DEFAULT '',
      online INTEGER NOT NULL DEFAULT 0,
      last_seen_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (rep_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS support_sessions (
      id TEXT PRIMARY KEY,
      device_id TEXT NOT NULL,
      rep_id TEXT NOT NULL,
      admin_id TEXT NOT NULL,
      media_type TEXT NOT NULL DEFAULT 'both' CHECK(media_type IN ('video','audio','both')),
      status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','accepted','rejected','active','ended')),
      started_at INTEGER,
      ended_at INTEGER,
      end_reason TEXT DEFAULT '',
      created_at INTEGER NOT NULL,
      FOREIGN KEY (device_id) REFERENCES devices(id),
      FOREIGN KEY (rep_id) REFERENCES users(id),
      FOREIGN KEY (admin_id) REFERENCES users(id)
    );
  `);

  const existingAdmin = queryOne("SELECT id FROM users WHERE role='admin' LIMIT 1");
  if (!existingAdmin) {
    const now = Date.now();
    const adminPass = process.env.IMHOTEP_ADMIN_PASSWORD || 'Admin@123456';
    const repPass = 'Rep@123456';

    const adminId = uuidv4();
    const aslamId = uuidv4();
    const prafulId = uuidv4();

    db.run(
      'INSERT INTO users (id, name, phone, email, password_hash, role, territory, active, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [adminId, 'Imhotep Office Admin', '9999999999', 'admin@imhotep.in', bcrypt.hashSync(adminPass, 10), 'admin', 'HQ', 1, now]
    );
    db.run(
      'INSERT INTO users (id, name, phone, email, password_hash, role, territory, active, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [aslamId, 'Aslam Khan', '9876543210', 'aslam@imhotep.in', bcrypt.hashSync(repPass, 10), 'rep', 'South Delhi & Okhla', 1, now]
    );
    db.run(
      'INSERT INTO users (id, name, phone, email, password_hash, role, territory, active, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [prafulId, 'Praful Sharma', '9876543211', 'praful@imhotep.in', bcrypt.hashSync(repPass, 10), 'rep', 'Noida & Ghaziabad', 1, now]
    );

    const month = currentMonthIST();
    const today = todayIST();

    // Seed monthly targets
    db.run('INSERT INTO targets VALUES (?,?,?,?,?,?)', [uuidv4(), aslamId, month, 150000, now, now]);
    db.run('INSERT INTO targets VALUES (?,?,?,?,?,?)', [uuidv4(), prafulId, month, 120000, now, now]);
  }

  saveDb();
  return db;
}

module.exports = {
  initDb,
  queryAll,
  queryOne,
  run,
  saveDb,
  currentMonthIST,
  todayIST,
};
