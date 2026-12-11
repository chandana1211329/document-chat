import { z } from "zod";

export const signupSchema = z.object({ email: z.string().email().max(254).transform(v => v.toLowerCase()), password: z.string().min(10).max(128) });
export const loginSchema = z.object({ email: z.string().email().max(254).transform(v => v.toLowerCase()), password: z.string().min(1).max(128) });
export const chatSchema = z.object({ documentId: z.string().uuid(), question: z.string().trim().min(1).max(2000) });
