'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { signupRequestSchema } from '@lensvault/shared';
import { AlertCircle, Camera, Check, Circle, Eye, EyeOff, Loader2, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type ChangeEvent, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { UserAvatar } from '@/components/layout';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/use-auth';
import { normalizeApiError } from '@/lib/api-client';
import { uploadImageToCloudinary } from '@/services/cloudinary.service';
import { getSafeRedirectPath } from './auth-guard';

const signupFormSchema = signupRequestSchema
  .extend({
    confirmPassword: z.string().min(1, 'Please confirm your password'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

type SignupFormValues = z.infer<typeof signupFormSchema>;

const PASSWORD_RULES = [
  { label: 'At least 8 characters', test: (value: string) => value.length >= 8 },
  { label: 'One uppercase letter', test: (value: string) => /[A-Z]/.test(value) },
  { label: 'One lowercase letter', test: (value: string) => /[a-z]/.test(value) },
  { label: 'One number', test: (value: string) => /[0-9]/.test(value) },
  { label: 'One special character', test: (value: string) => /[^A-Za-z0-9]/.test(value) },
] as const;

export function SignupForm() {
  const { signup } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<SignupFormValues>({
    resolver: zodResolver(signupFormSchema),
    defaultValues: {
      name: '',
      email: '',
      avatar: null,
      password: '',
      confirmPassword: '',
    },
  });

  const nameValue = useWatch({ control, name: 'name' }) ?? '';
  const avatarValue = useWatch({ control, name: 'avatar' }) ?? null;
  const passwordValue = useWatch({ control, name: 'password' }) ?? '';

  const handleAvatarChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    setAvatarError(null);
    setIsUploadingAvatar(true);

    try {
      const uploadedUrl = await uploadImageToCloudinary(file);
      setValue('avatar', uploadedUrl, { shouldValidate: true, shouldDirty: true });
      toast.success('Profile image uploaded');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to upload profile image';
      setAvatarError(message);
    } finally {
      setIsUploadingAvatar(false);
      event.target.value = '';
    }
  };

  const handleRemoveAvatar = () => {
    setAvatarError(null);
    setValue('avatar', null, { shouldValidate: true, shouldDirty: true });
    if (avatarInputRef.current) {
      avatarInputRef.current.value = '';
    }
  };

  const onSubmit = async (values: SignupFormValues) => {
    setServerError(null);
    try {
      await signup({
        name: values.name,
        email: values.email,
        password: values.password,
        ...(values.avatar ? { avatar: values.avatar } : {}),
      });
      toast.success('Welcome to LensVault');
      const nextPath = getSafeRedirectPath(searchParams.get('next')) ?? '/dashboard';
      router.replace(nextPath);
    } catch (error) {
      const normalized = normalizeApiError(error);
      setServerError(normalized.message);
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      {serverError ? (
        <Alert variant="destructive" role="alert">
          <AlertCircle className="size-4" aria-hidden="true" />
          <AlertDescription>{serverError}</AlertDescription>
        </Alert>
      ) : null}

      <div className="space-y-2">
        <Label htmlFor="signup-avatar">Profile image (optional)</Label>
        <div className="flex items-center gap-3 rounded-lg border bg-muted/20 p-3">
          <UserAvatar name={nameValue || 'LV'} src={avatarValue} className="size-12 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <input
              ref={avatarInputRef}
              id="signup-avatar"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="sr-only"
              disabled={isSubmitting || isUploadingAvatar}
              onChange={(event) => {
                void handleAvatarChange(event);
              }}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSubmitting || isUploadingAvatar}
                onClick={() => avatarInputRef.current?.click()}
              >
                {isUploadingAvatar ? (
                  <>
                    <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                    Uploading...
                  </>
                ) : (
                  <>
                    <Camera className="mr-1.5 size-3.5" aria-hidden="true" />
                    {avatarValue ? 'Change photo' : 'Upload photo'}
                  </>
                )}
              </Button>
              {avatarValue ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isSubmitting || isUploadingAvatar}
                  onClick={handleRemoveAvatar}
                >
                  <Trash2 className="mr-1.5 size-3.5" aria-hidden="true" />
                  Remove
                </Button>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">
              JPEG, PNG, WebP, or GIF up to 5 MB. Stored via Cloudinary.
            </p>
          </div>
        </div>
        {avatarError ? (
          <p className="text-xs text-destructive" role="alert">
            {avatarError}
          </p>
        ) : null}
        {errors.avatar ? (
          <p className="text-xs text-destructive" role="alert">
            {errors.avatar.message}
          </p>
        ) : null}
      </div>

      <div className="space-y-2">
        <Label htmlFor="signup-name">Full name</Label>
        <Input
          id="signup-name"
          type="text"
          autoComplete="name"
          placeholder="John Doe"
          aria-invalid={Boolean(errors.name)}
          disabled={isSubmitting}
          {...register('name')}
        />
        {errors.name ? (
          <p className="text-xs text-destructive" role="alert">
            {errors.name.message}
          </p>
        ) : null}
      </div>

      <div className="space-y-2">
        <Label htmlFor="signup-email">Email</Label>
        <Input
          id="signup-email"
          type="email"
          autoComplete="email"
          placeholder="john@example.com"
          aria-invalid={Boolean(errors.email)}
          disabled={isSubmitting}
          {...register('email')}
        />
        {errors.email ? (
          <p className="text-xs text-destructive" role="alert">
            {errors.email.message}
          </p>
        ) : null}
      </div>

      <div className="space-y-2">
        <Label htmlFor="signup-password">Password</Label>
        <div className="relative">
          <Input
            id="signup-password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            placeholder="Create a strong password"
            className="pr-10"
            aria-invalid={Boolean(errors.password)}
            disabled={isSubmitting}
            {...register('password')}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute top-0 right-0 h-full px-3 hover:bg-transparent"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            onClick={() => setShowPassword((prev) => !prev)}
          >
            {showPassword ? (
              <EyeOff className="size-4 text-muted-foreground" aria-hidden="true" />
            ) : (
              <Eye className="size-4 text-muted-foreground" aria-hidden="true" />
            )}
          </Button>
        </div>
        {errors.password ? (
          <p className="text-xs text-destructive" role="alert">
            {errors.password.message}
          </p>
        ) : null}

        <ul
          aria-label="Password requirements"
          className="grid grid-cols-1 gap-1 pt-1 sm:grid-cols-2"
        >
          {PASSWORD_RULES.map((rule) => {
            const met = rule.test(passwordValue);
            return (
              <li
                key={rule.label}
                className={`flex items-center gap-1.5 text-xs ${
                  met ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'
                }`}
              >
                {met ? (
                  <Check className="size-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Circle className="size-3 shrink-0" aria-hidden="true" />
                )}
                <span>{rule.label}</span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="space-y-2">
        <Label htmlFor="signup-confirm-password">Confirm password</Label>
        <div className="relative">
          <Input
            id="signup-confirm-password"
            type={showConfirmPassword ? 'text' : 'password'}
            autoComplete="new-password"
            placeholder="Re-enter your password"
            className="pr-10"
            aria-invalid={Boolean(errors.confirmPassword)}
            disabled={isSubmitting}
            {...register('confirmPassword')}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute top-0 right-0 h-full px-3 hover:bg-transparent"
            aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
            onClick={() => setShowConfirmPassword((prev) => !prev)}
          >
            {showConfirmPassword ? (
              <EyeOff className="size-4 text-muted-foreground" aria-hidden="true" />
            ) : (
              <Eye className="size-4 text-muted-foreground" aria-hidden="true" />
            )}
          </Button>
        </div>
        {errors.confirmPassword ? (
          <p className="text-xs text-destructive" role="alert">
            {errors.confirmPassword.message}
          </p>
        ) : null}
      </div>

      <Button type="submit" className="w-full" disabled={isSubmitting || isUploadingAvatar}>
        {isSubmitting ? (
          <>
            <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
            Creating account...
          </>
        ) : (
          'Create account'
        )}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
