import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().positive().max(65535).default(4000),
  DATABASE_URL: z.string().min(1),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  AUTH_SECRET: z.string().min(32),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .max(86_400)
    .default(900),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .max(60 * 60 * 24 * 90)
    .default(60 * 60 * 24 * 30),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().positive().max(20).default(5),
  LOGIN_WINDOW_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .max(3_600)
    .default(900),
});

export type Env = z.infer<typeof envSchema> & {
  corsOrigins: string[];
};

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const message = parsed.error.issues
      .map((issue) => {
        const path = issue.path.join(".") || "env";
        return `${path}: ${issue.code}`;
      })
      .join("; ");
    throw new Error(`Invalid environment: ${message}`);
  }
  if (!/^postgres(ql)?:\/\//.test(parsed.data.DATABASE_URL)) {
    throw new Error("Invalid environment: DATABASE_URL: invalid");
  }
  const corsOrigins = parsed.data.CORS_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
  if (corsOrigins.length === 0) {
    throw new Error("Invalid environment: CORS_ORIGINS: invalid");
  }
  return { ...parsed.data, corsOrigins };
}
