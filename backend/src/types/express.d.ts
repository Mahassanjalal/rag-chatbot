import "express";
declare global {
  namespace Express {
    interface Request { user?: { id: bigint; username: string }; }
  }
}
export {};
