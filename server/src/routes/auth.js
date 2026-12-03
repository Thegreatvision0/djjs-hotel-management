import { Router } from "express";
import { z } from "zod";
import User from "../models/User.js";
import { AuditLog } from "../models/Operations.js";
import { LoginThrottle, RevokedToken } from "../models/Security.js";
import { requireAuth, signToken } from "../middleware/auth.js";
import { env } from "../config/env.js";
import { ah, parse, HttpError, badRequest } from "../utils/http.js";
import { passwordSchema } from "../utils/password.js";

const r = Router();

// ── Brute-force protection ───────────────────────────────────────────────────
// Failed attempts are counted per email+IP and per IP inside a rolling window, stored in
// MongoDB so the limit holds across server instances.
const windowMs = () => env.loginWindowMinutes * 60_000;

async function isThrottled(keys) {
  const docs = await LoginThrottle.find({ _id: { $in: keys.map((k) => k.id) }, resetAt: { $gt: new Date() } }).lean();
  return docs.find((d) => d.count >= keys.find((k) => k.id === d._id).max) || null;
}

async function recordFailure(keys) {
  const now = new Date();
  await Promise.all(keys.map(({ id }) =>
    LoginThrottle.findOneAndUpdate(
      { _id: id },
      [{ $set: {
        count: { $cond: [{ $gt: ["$resetAt", now] }, { $add: ["$count", 1] }, 1] },
        resetAt: { $cond: [{ $gt: ["$resetAt", now] }, "$resetAt", new Date(now.getTime() + windowMs())] },
      } }],
      { upsert: true }
    )
  ));
}

function throttled(doc) {
  const mins = Math.max(1, Math.ceil((new Date(doc.resetAt) - Date.now()) / 60_000));
  return new HttpError(429, `Too many failed sign-in attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`);
}

r.post("/login", ah(async (req, res) => {
  const { email, password } = parse(z.object({ email: z.string().email(), password: z.string().min(1).max(200) }), req.body);
  const addr = email.toLowerCase();
  const keys = [
    { id: `login:${addr}|${req.ip}`, max: env.loginMaxFailures },
    { id: `ip:${req.ip}`, max: env.loginMaxFailuresPerIp },
  ];
  const blocked = await isThrottled(keys);
  if (blocked) throw throttled(blocked);

  const user = await User.findOne({ email: addr }).select("+passwordHash");
  if (!user || !(await user.checkPassword(password))) {
    await recordFailure(keys);
    if (user) AuditLog.create({ user: user.name, role: user.role, type: "auth", action: `Failed sign-in for ${user.name} from ${req.ip}` }).catch(() => {});
    throw new HttpError(401, "Incorrect email or password");
  }
  if (!user.active) throw new HttpError(403, "This account has been deactivated");
  await LoginThrottle.deleteOne({ _id: keys[0].id });
  user.lastLoginAt = new Date();
  await user.save();
  AuditLog.create({ user: user.name, role: user.role, type: "auth", action: `${user.name} signed in` }).catch(() => {});
  res.json({ token: signToken(user), user: user.toJSON() });
}));

r.get("/me", requireAuth, (req, res) => res.json({ user: req.user }));

// Ends this session on the server: the token is rejected from now on, even if copied.
r.post("/logout", requireAuth, ah(async (req, res) => {
  if (req.token.jti) {
    await RevokedToken.updateOne({ _id: req.token.jti }, { expiresAt: new Date(req.token.exp * 1000) }, { upsert: true });
  }
  req.audit(`${req.user.name} signed out`, "auth");
  res.json({ ok: true });
}));

// Changing the password signs out every other session; this one gets a fresh token.
r.post("/change-password", requireAuth, ah(async (req, res) => {
  const { current, next } = parse(z.object({ current: z.string(), next: passwordSchema }), req.body);
  const user = await User.findById(req.user._id).select("+passwordHash");
  if (!(await user.checkPassword(current))) throw badRequest("Current password is incorrect");
  if (current === next) throw badRequest("Choose a password different from the current one");
  await user.setPassword(next);
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  req.audit("Changed own password", "auth");
  res.json({ ok: true, token: signToken(user) });
}));

export default r;
