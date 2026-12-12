import { z } from "zod";

export const signupSchema = z.object({ email: z.string().email().max(254).transform(v => v.toLowerCase()), password: z.string().min(10).max(128) });
export const loginSchema = z.object({ email: z.string().email().max(254).transform(v => v.toLowerCase()), password: z.string().min(1).max(128) });
export const chatSchema = z.object({ documentId: z.string().uuid(), question: z.string().trim().min(1).max(2000) });
export const chatSessionSchema = z.object({ versionId: z.string().uuid().optional() });
export const chatMessageSchema = z.object({ question: z.string().trim().min(1).max(2000) });
export const uuidSchema = z.string().uuid();
