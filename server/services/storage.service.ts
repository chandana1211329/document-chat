import { mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(process.env.UPLOAD_DIR || "./uploads");
export const storage = {
  async save(key: string, data: Buffer) { const target = path.join(root, key); await mkdir(path.dirname(target), { recursive: true }); await writeFile(target, data, { flag: "wx", mode: 0o600 }); },
  async get(key: string) { return readFile(path.join(root, key)); },
  async exists(key: string) { try { await stat(path.join(root, key)); return true; } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error; } },
  async delete(key: string) { try { await unlink(path.join(root, key)); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; } }
};
