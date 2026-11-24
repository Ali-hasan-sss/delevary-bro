import type { AuthPrincipal } from "../auth/service.js";

declare global {
  namespace Express {
    interface Request {
      id: string;
      principal?: AuthPrincipal;
    }
  }
}

export {};
