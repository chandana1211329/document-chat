import { Router } from "express";
import bcrypt from "bcryptjs";
import { SignJWT } from "jose";
import { db } from "../db/client";
import { AppError } from "../utils/errors";
import { loginSchema, signupSchema } from "../utils/validation";
import { requireAuth } from "../middleware/auth.middleware";

export const authRouter = Router();
const isProduction = process.env.NODE_ENV === "production";
function setCookie(res: import("express").Response, token: string) {
  res.cookie("session", token, { httpOnly: true, secure: isProduction, sameSite: isProduction ? "none" : "lax", maxAge: 7 * 86400000, path: "/" });
}
async function tokenFor(id: string) {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new AppError(500, "CONFIGURATION_ERROR", "Authentication is not configured.");
  return new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(id).setIssuedAt().setExpirationTime("7d").sign(new TextEncoder().encode(secret));
}
authRouter.post("/signup", async (req, res, next) => {
  try {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, "INVALID_INPUT", "Enter a valid email and a password of at least 10 characters.");
    const { email, password } = parsed.data;
    const hash = await bcrypt.hash(password, 12);
    const result = await db.query("INSERT INTO users(email,password_hash) VALUES($1,$2) ON CONFLICT(email) DO NOTHING RETURNING id,email", [email, hash]);
    if (!result.rowCount) throw new AppError(409, "EMAIL_EXISTS", "An account with this email already exists.");
    setCookie(res, await tokenFor(result.rows[0].id));
    res.status(201).json({ user: result.rows[0] });
  } catch (e) { next(e); }
});
authRouter.post("/login", async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) throw new AppError(400, "INVALID_INPUT", "Enter a valid email and password.");
    const { email, password } = parsed.data;
    const result = await db.query("SELECT id,email,password_hash FROM users WHERE email=$1", [email]);
    if (!result.rowCount || !await bcrypt.compare(password, result.rows[0].password_hash)) throw new AppError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
    setCookie(res, await tokenFor(result.rows[0].id));
    res.json({ user: { id: result.rows[0].id, email } });
  } catch (e) { next(e); }
});
authRouter.get("/me", requireAuth, async (req, res, next) => {
  try { const result = await db.query("SELECT id,email FROM users WHERE id=$1", [req.userId]); if (!result.rowCount) throw new AppError(401, "UNAUTHORIZED", "Please sign in."); res.json({ user: result.rows[0] }); } catch (e) { next(e); }
});
authRouter.post("/logout", (_req, res) => { res.clearCookie("session", { httpOnly: true, secure: isProduction, sameSite: isProduction ? "none" : "lax", path: "/" }); res.status(204).end(); });
