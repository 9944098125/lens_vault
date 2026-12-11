import { APP_NAME } from '@lensvault/shared';

export function Footer() {
  return (
    <footer className="border-t py-6 text-center text-xs text-muted-foreground">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        {APP_NAME} &mdash; Your documents. Your answers. Always grounded.
      </div>
    </footer>
  );
}
