import Image from 'next/image';
import { cn } from '@/lib/utils';

interface BrandLogoProps {
  size?: number;
  className?: string;
}

export function BrandLogo({ size = 32, className }: BrandLogoProps) {
  return (
    <Image
      src="/logo.webp"
      alt="LensVault logo"
      width={size}
      height={size}
      className={cn('shrink-0 rounded-lg object-cover shadow-xs', className)}
      priority
    />
  );
}
