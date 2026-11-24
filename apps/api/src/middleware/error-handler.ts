import type { NextFunction, Request, Response } from "express";
import type { Logger } from "pino";

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
  }
}

export function errorHandler(logger: Logger) {
  return (
    error: unknown,
    req: Request,
    res: Response,
    _next: NextFunction,
  ): void => {
    const requestId = req.id;
    if (error instanceof HttpError) {
      logger.warn(
        { requestId, code: error.code, status: error.status },
        error.message,
      );
      res.status(error.status).json({
        error: { code: error.code, message: error.message, requestId },
      });
      return;
    }
    logger.error({ requestId, err: error }, "unhandled error");
    res.status(500).json({
      error: {
        code: "internal_error",
        message: "حدث خطأ داخلي",
        requestId,
      },
    });
  };
}
