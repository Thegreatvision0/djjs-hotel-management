import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { conflict } from "../utils/http.js";

// All three collections live in MongoDB (not process memory) so they also work across
// Vercel serverless instances. TTL indexes remove expired documents automatically.

// ── Failed-login counters (brute-force protection) ───────────────────────────
const loginThrottleSchema = new mongoose.Schema({ _id: String, count: { type: Number, default: 0 }, resetAt: Date });
loginThrottleSchema.index({ resetAt: 1 }, { expireAfterSeconds: 0 });
export const LoginThrottle = mongoose.model("LoginThrottle", loginThrottleSchema);

// ── Revoked JWTs (logout) — kept until the token would have expired anyway ──
const revokedTokenSchema = new mongoose.Schema({ _id: String, expiresAt: Date });
revokedTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const RevokedToken = mongoose.model("RevokedToken", revokedTokenSchema);

// ── Short-lived locks (serialise bookings per room) ──────────────────────────
const lockSchema = new mongoose.Schema({ _id: String, owner: String, expiresAt: Date });
lockSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const Lock = mongoose.model("Lock", lockSchema);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs fn while holding an exclusive lease on `key`. Works on a standalone MongoDB (no
// transactions needed): the unique _id makes acquisition atomic, and an expired lease
// (crashed holder) is taken over.
export async function withLock(key, fn, { ttlMs = 20_000, waitMs = 10_000 } = {}) {
  const owner = randomUUID();
  const deadline = Date.now() + waitMs;
  for (;;) {
    const now = new Date();
    try {
      await Lock.findOneAndUpdate(
        { _id: key, expiresAt: { $lt: now } },
        { $set: { owner, expiresAt: new Date(now.getTime() + ttlMs) } },
        { upsert: true }
      );
      break; // acquired (inserted, or took over an expired lease)
    } catch (err) {
      if (err?.code !== 11000) throw err; // 11000 = someone else holds it
    }
    if (Date.now() > deadline) throw conflict("Another change to this room is being saved. Please try again.");
    await sleep(20 + Math.random() * 40);
  }
  try {
    return await fn();
  } finally {
    await Lock.deleteOne({ _id: key, owner }).catch(() => {});
  }
}

// Locks every given room (sorted, so two callers never deadlock); a null room needs no lock.
export async function withRoomLocks(roomIds, fn) {
  const keys = [...new Set(roomIds.filter(Boolean).map((id) => `room:${String(id)}`))].sort();
  const run = (i) => (i >= keys.length ? fn() : withLock(keys[i], () => run(i + 1)));
  return run(0);
}
