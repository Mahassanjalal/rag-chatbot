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
  if (error instanceof Error && error.message.includes("File too large")) {
    res.status(413).json({ error: "PDF file exceeds the 10 MB limit." });
    return;
  }
  console.error(error);
  res.status(500).json({ error: "Internal server error." });
};
