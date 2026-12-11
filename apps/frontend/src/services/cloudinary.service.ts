import { env } from '@/lib/env';

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_AVATAR_FILE_SIZE_BYTES = 5 * 1024 * 1024;

interface CloudinaryUploadResponse {
  secure_url?: string;
  error?: {
    message?: string;
  };
}

export function validateAvatarImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type)) {
    return 'Please select a JPEG, PNG, WebP, or GIF image';
  }
  if (file.size <= 0) {
    return 'Selected image file is empty';
  }
  if (file.size > MAX_AVATAR_FILE_SIZE_BYTES) {
    return 'Profile image must be 5 MB or smaller';
  }
  return null;
}

export async function uploadImageToCloudinary(file: File): Promise<string> {
  const validationError = validateAvatarImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const cloudName = env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const uploadPreset = env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;
  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`;

  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', uploadPreset);

  const response = await fetch(endpoint, {
    method: 'POST',
    body: formData,
  });

  const payload = (await response.json().catch(() => null)) as CloudinaryUploadResponse | null;

  if (!response.ok) {
    const message = payload?.error?.message ?? 'Image upload to Cloudinary failed';
    throw new Error(message);
  }

  const secureUrl = payload?.secure_url?.trim();
  if (!secureUrl || !secureUrl.startsWith('https://')) {
    throw new Error('Cloudinary did not return a valid HTTPS image URL');
  }

  return secureUrl;
}
