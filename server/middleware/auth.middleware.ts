import type { NextFunction, Request, Response } from "express";
import { jwtVerify } from "jose";
import { AppError } from "../utils/errors";

declare global { namespace Express { interface Request { userId?: string } } }
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = req.cookies?.session;
    if (!token) throw new AppError(401, "UNAUTHORIZED", "Please sign in.");
    const secret = process.env.JWT_SECRET;
    if (!secret || secret.length < 32) throw new Error("JWT_SECRET must contain at least 32 characters");
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret));
    if (typeof payload.sub !== "string") throw new AppError(401, "UNAUTHORIZED", "Please sign in.");
    req.userId = payload.sub;
    next();
  } catch (error) { next(error instanceof AppError ? error : new AppError(401, "UNAUTHORIZED", "Please sign in.")); }
}
