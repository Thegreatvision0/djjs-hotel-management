import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Always read server/.env, whatever folder the server is started from (start-lan.cmd runs from
// the repo root, npm scripts from server/). Variables already set in the environment win.
dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.env") });

// Tolerate common copy-paste mistakes in MONGO_URI (e.g. in the Vercel dashboard):
// surrounding whitespace/quotes, a pasted "MONGODB_URI=" prefix, and special
// characters like "@" in the password that must be percent-encoded.
function normalizeMongoUri(raw) {
  let uri = (raw || "").trim();
  uri = uri.replace(/^(MONGO(DB)?_URI\s*=\s*)+/i, "").trim();
  uri = uri.replace(/^["']+|["']+$/g, "").trim();
  if (!uri) return "";

  const m = uri.match(/^(mongodb(?:\+srv)?:\/\/)([^/?#]*)@([^@/?#]+)(.*)$/);
  if (!m) return uri; // no credentials, or unrecognised: let the driver report it
  const [, scheme, userinfo, host, rest] = m;
  const sep = userinfo.indexOf(":");
  const encode = (s) => encodeURIComponent(safeDecode(s));
  const creds = sep === -1
    ? encode(userinfo)
    : `${encode(userinfo.slice(0, sep))}:${encode(userinfo.slice(sep + 1))}`;
  return `${scheme}${creds}@${host}${rest}`;
}

function safeDecode(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}

const isProd = process.env.NODE_ENV === "production";
export const DEV_JWT_SECRET = "dev-only-secret-change-me";

export const env = {
  mongoUri: normalizeMongoUri(process.env.MONGO_URI),
  port: Number(process.env.PORT) || 5050,
  jwtSecret: process.env.JWT_SECRET || DEV_JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "12h",
  clientOrigin: process.env.CLIENT_ORIGIN || "http://localhost:5173",
  // Seed an empty database. In production this creates only properties, rooms and menu —
  // never demo logins, guests or bookings (see seed.js).
  seedOnEmpty: (process.env.SEED_ON_EMPTY ?? "true") === "true",
  // Largest discount / free nights / charge void (INR) a non-Admin may post on one booking action.
  approvalLimit: Number(process.env.FRONT_DESK_APPROVAL_LIMIT ?? 2000),
  // Login throttling: failed attempts allowed per email+IP, and per IP, within the window.
  loginMaxFailures: Number(process.env.LOGIN_MAX_FAILURES) || 8,
  loginMaxFailuresPerIp: Number(process.env.LOGIN_MAX_FAILURES_PER_IP) || 40,
  loginWindowMinutes: Number(process.env.LOGIN_WINDOW_MINUTES) || 15,
  // Admin login, kept out of the code. Applied on every start (created or password updated).
  adminName: process.env.ADMIN_NAME || "Admin User",
  adminEmail: (process.env.ADMIN_EMAIL || "").trim().toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || "",
  isProd,
  onVercel: !!process.env.VERCEL,
};

// Refuses to run in production with settings that would make the app insecure.
export function assertProductionConfig() {
  if (!env.isProd) return;
  const problems = [];
  const s = process.env.JWT_SECRET || "";
  if (!s || s === DEV_JWT_SECRET || s.length < 32 || /change-me/i.test(s)) problems.push("JWT_SECRET must be a random value of at least 32 characters");
  if (!env.mongoUri) problems.push("MONGO_URI is required");
  if (problems.length) throw new Error(`Unsafe production configuration: ${problems.join("; ")}`);
}
