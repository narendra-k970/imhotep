const jwt = require('jsonwebtoken');
const multer = require('multer');
const db = require('./db');

const JWT_SECRET = process.env.IMHOTEP_JWT_SECRET || 'imhotep-dev-secret-change-in-production';

function signToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role, name: user.name },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
}

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return res.status(401).json({ error: 'Authentication token required' });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = await db.findUserPublicById(payload.sub);
    if (!user || !user.active) {
      return res.status(401).json({ error: 'Account inactive or not found' });
    }
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

function createUploader() {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 8 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (!file.mimetype || !file.mimetype.startsWith('image/')) {
        return cb(new Error('Only image files are allowed'));
      }
      cb(null, true);
    }
  });
}

module.exports = {
  JWT_SECRET,
  signToken,
  requireAuth,
  requireAdmin,
  createUploader,
};
