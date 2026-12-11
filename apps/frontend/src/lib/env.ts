import { DEFAULT_MAX_FILE_SIZE_BYTES } from '@lensvault/shared';
import { z } from 'zod';

const publicEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: z.url().default('https://lensvault-production.up.railway.app/api/v1'),
  NEXT_PUBLIC_MAX_FILE_SIZE_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(DEFAULT_MAX_FILE_SIZE_BYTES),
  NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: z.string().trim().min(1).default('dakda5ni3'),
  NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET: z.string().trim().min(1).default('todoqa'),
});

const parsedEnv = publicEnvSchema.safeParse({
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || undefined,
  NEXT_PUBLIC_MAX_FILE_SIZE_BYTES: process.env.NEXT_PUBLIC_MAX_FILE_SIZE_BYTES || undefined,
  NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || undefined,
  NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET:
    process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET || undefined,
});

if (!parsedEnv.success) {
  throw new Error(
    `Invalid public environment configuration: ${JSON.stringify(parsedEnv.error.flatten().fieldErrors)}`,
  );
}

export const env = parsedEnv.data;
