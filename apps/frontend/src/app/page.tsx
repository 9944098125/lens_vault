import { APP_NAME } from '@lensvault/shared';
import { FileText, LockKeyhole, MessageSquareQuote, ShieldCheck } from 'lucide-react';
import { PublicShell } from '@/components/layout';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { HomeAuthActions } from '@/features/auth/components/home-auth-actions';

const FOUNDATION_PILLARS = [
  {
    icon: LockKeyhole,
    title: 'Strict User Isolation',
    description:
      'Every document, extracted chunk, embedding, and conversation is scoped to the authenticated owner.',
  },
  {
    icon: FileText,
    title: 'Reliable Ingestion & Versioning',
    description:
      'Architecture prepared for PDF, DOCX, and text extraction, version tracking, and complete deletion.',
  },
  {
    icon: MessageSquareQuote,
    title: 'Grounded Citations',
    description:
      'Responses are designed to cite original document sources and page numbers without fabricated claims.',
  },
  {
    icon: ShieldCheck,
    title: 'Prompt Injection Defense',
    description:
      'Uploaded document content is treated strictly as untrusted data rather than executable instructions.',
  },
] as const;

export default function HomePage() {
  return (
    <PublicShell>
      <div className="space-y-10">
        <section className="space-y-4">
          <Badge variant="outline">Your documents. Your answers. Always grounded.</Badge>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{APP_NAME}</h1>
          <p className="max-w-2xl text-base text-muted-foreground">
            Privacy-first document intelligence workspace with HTTP-only session authentication,
            strict owner isolation, and upcoming grounded AI search with verifiable citations.
          </p>
          <HomeAuthActions />
        </section>

        <section aria-labelledby="pillars-heading" className="space-y-4">
          <h2 id="pillars-heading" className="text-lg font-semibold tracking-tight">
            Architectural Priorities
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {FOUNDATION_PILLARS.map((pillar) => {
              const Icon = pillar.icon;
              return (
                <Card key={pillar.title} className="shadow-xs">
                  <CardHeader className="flex flex-row items-center gap-3 space-y-0 pb-2">
                    <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Icon className="size-4" aria-hidden="true" />
                    </div>
                    <CardTitle className="text-base">{pillar.title}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <CardDescription className="text-sm">{pillar.description}</CardDescription>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>
      </div>
    </PublicShell>
  );
}
