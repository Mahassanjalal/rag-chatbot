import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "../shared/errors.js";

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ZodError) {
    res.status(400).json({ error: "Validation failed", details: error.issues });
    return;
  }
  if (error instanceof AppError) {
    res.status(error.statusCode).json({ error: error.message, code: error.code });
    return;
  }
  const code = typeof error === "object" && error !== null && "code" in error
    ? String((error as { code: unknown }).code)
    : "";
  if (code === "LIMIT_FILE_SIZE") {
    res.status(413).json({ error: "Uploaded PDF exceeds the configured file-size limit." });
    return;
  }
  if (code.startsWith("LIMIT_")) {
    res.status(400).json({ error: "Invalid multipart upload.", code });
    return;
  }
  // Express body-parser reports malformed JSON as a SyntaxError with status 400.
  if (error instanceof SyntaxError && typeof error === "object" && error !== null && "status" in error && error.status === 400) {
    res.status(400).json({ error: "Malformed JSON request body." });
    return;
  }
  console.error(error);
  res.status(500).json({ error: "Internal server error." });
};
