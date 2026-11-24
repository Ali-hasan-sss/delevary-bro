import type { NextFunction, Request, Response } from "express";
import { randomUUID } from "node:crypto";

const REQUEST_ID = /^[\w.-]{1,80}$/;

export function requestId(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const incoming = req.header("x-request-id");
  req.id =
    incoming !== undefined && REQUEST_ID.test(incoming)
      ? incoming
      : randomUUID();
  res.setHeader("x-request-id", req.id);
  next();
}
