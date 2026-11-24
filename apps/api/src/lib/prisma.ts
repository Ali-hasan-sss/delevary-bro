import { createRequire } from "node:module";
import type { PrismaClient } from "../generated/prisma/index.js";

const require = createRequire(import.meta.url);
const { PrismaClient: PrismaClientCtor } =
  require("../generated/prisma/index.js") as {
    PrismaClient: new () => PrismaClient;
  };

export function createPrismaClient(): PrismaClient {
  return new PrismaClientCtor();
}
