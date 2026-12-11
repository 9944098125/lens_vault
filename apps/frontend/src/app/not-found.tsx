import Link from 'next/link';
import { Button } from '@/components/ui/button';

export default function NotFoundPage() {
  return (
    <div className="flex flex-col items-start gap-4 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="text-sm text-muted-foreground">
        The requested route does not exist in this workspace foundation.
      </p>
      <Button asChild variant="outline" size="sm">
        <Link href="/">Return home</Link>
      </Button>
    </div>
  );
}
