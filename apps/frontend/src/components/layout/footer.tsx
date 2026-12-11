import { APP_NAME } from '@lensvault/shared';

export function Footer() {
  return (
    <footer className="border-t py-6 text-center text-xs text-muted-foreground">
      <div className="w-full px-4 sm:px-6 lg:px-8">
        {APP_NAME} &mdash; Your documents. Your answers. Always grounded.
      </div>
    </footer>
  );
}
