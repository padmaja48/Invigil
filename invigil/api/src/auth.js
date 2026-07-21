// Password hashing (scrypt) and minimal JWT (HMAC-SHA256), both via node:crypto.
// No bcrypt / jsonwebtoken dependency, so install is friction-free.
import { scryptSync, randomBytes, createHmac, timingSafeEqual } from "node:crypto";
import { db } from "./db.js";

const SECRET = process.env.INVIGIL_SECRET || "invigil-dev-secret-change-me";

export function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(":");
  const test = scryptSync(password, salt, 64).toString("hex");
  const a = Buffer.from(hash, "hex");
  const b = Buffer.from(test, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

const b64 = (obj) =>
  Buffer.from(JSON.stringify(obj)).toString("base64url");

export function signToken(payload, ttlSeconds = 60 * 60 * 8) {
  const header = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds });
  const sig = createHmac("sha256", SECRET).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${sig}`;
}

export function verifyToken(token) {
  try {
    const [header, body, sig] = token.split(".");
    const expected = createHmac("sha256", SECRET).update(`${header}.${body}`).digest("base64url");
    if (sig !== expected) return null;
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

// Express middleware
export function authenticate(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  const payload = token && verifyToken(token);
  if (!payload) return res.status(401).json({ error: "Not authenticated" });
  const user = db.find("users", (u) => u.id === payload.sub);
  if (!user) return res.status(401).json({ error: "Unknown user" });
  req.user = { id: user.id, name: user.name, email: user.email, role: user.role, orgId: user.orgId };
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role))
      return res.status(403).json({ error: "You do not have access to this action" });
    next();
  };
}
