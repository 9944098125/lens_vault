'use client';

import { useEffect } from 'react';
import { ErrorState } from '@/components/shared';

interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  useEffect(() => {
    console.error('Unhandled page error:', error);
  }, [error]);

  return (
    <ErrorState
      title="Unable to render this view"
      message={error.message || 'An unexpected client error occurred.'}
      onRetry={reset}
    />
  );
}
