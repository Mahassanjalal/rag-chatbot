import path from "node:path";
import { env } from "../config/env.js";
import { AppError } from "./errors.js";

/** Resolve a DB-stored media path inside UPLOAD_DIR without allowing traversal. */
export function resolveUploadPath(storedPath: string): string {
  const normalized = storedPath.split(String.fromCharCode(92)).join("/").replace(/^\/+/, "");
  if (!normalized || normalized.split("/").some(part => part === ".." || part === ".")) {
    throw new AppError("Invalid stored document path.", 400, "INVALID_DOCUMENT_PATH");
  }
  const root = path.resolve(env.UPLOAD_DIR);
  const resolved = path.resolve(root, normalized);
  if (!resolved.startsWith(root + path.sep)) {
    throw new AppError("Invalid stored document path.", 400, "INVALID_DOCUMENT_PATH");
  }
  return resolved;
}
