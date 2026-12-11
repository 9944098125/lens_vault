import { DEFAULT_MAX_FILE_SIZE_BYTES } from '@lensvault/shared';
import { z } from 'zod';

const publicEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: z.url().default('https://lensvault-production.up.railway.app/api/v1'),
  NEXT_PUBLIC_MAX_FILE_SIZE_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(DEFAULT_MAX_FILE_SIZE_BYTES),
});

const parsedEnv = publicEnvSchema.safeParse({
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || undefined,
  NEXT_PUBLIC_MAX_FILE_SIZE_BYTES: process.env.NEXT_PUBLIC_MAX_FILE_SIZE_BYTES || undefined,
});

if (!parsedEnv.success) {
  throw new Error(
    `Invalid public environment configuration: ${JSON.stringify(parsedEnv.error.flatten().fieldErrors)}`,
  );
}

export const env = parsedEnv.data;
