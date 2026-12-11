import { cva, type VariantProps } from 'class-variance-authority';
import type { LucideIcon } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

const statIconVariants = cva('flex size-9 items-center justify-center rounded-lg', {
  variants: {
    tone: {
      default: 'bg-primary/10 text-primary',
      success: 'bg-success/15 text-success',
      warning: 'bg-warning/20 text-warning-foreground dark:text-warning',
      muted: 'bg-muted text-muted-foreground',
    },
  },
  defaultVariants: {
    tone: 'default',
  },
});

export interface StatCardProps extends VariantProps<typeof statIconVariants> {
  title: string;
  value: string | number | null;
  description?: string;
  icon: LucideIcon;
  isLoading?: boolean;
  className?: string;
}

export function StatCard({
  title,
  value,
  description,
  icon: Icon,
  tone,
  isLoading = false,
  className,
}: StatCardProps) {
  return (
    <Card className={cn('shadow-xs transition-colors hover:border-border/80', className)}>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        <div className={statIconVariants({ tone })}>
          <Icon className="size-4" aria-hidden="true" />
        </div>
      </CardHeader>
      <CardContent className="space-y-1">
        {isLoading ? (
          <Skeleton className="h-8 w-20" />
        ) : (
          <div className="text-2xl font-semibold tracking-tight text-foreground">
            {value === null ? '—' : value}
          </div>
        )}
        {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
      </CardContent>
    </Card>
  );
}
