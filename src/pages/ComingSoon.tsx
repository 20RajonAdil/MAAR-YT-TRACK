import type { LucideIcon } from 'lucide-react';
import { AppLayout } from '@/components/layout/AppLayout';
import { PageHeader } from '@/components/shared/PageHeader';
import { EmptyState } from '@/components/shared/EmptyState';

interface Props { title: string; description: string; icon: LucideIcon; stage: string }

/** Honest placeholder for modules that are not built yet. Shows no fake data. */
export default function ComingSoon({ title, description, icon, stage }: Props) {
  return (
    <AppLayout>
      <div className="space-y-6 max-w-6xl">
        <PageHeader title={title} description={description} />
        <EmptyState icon={icon} title={`Planned for ${stage}`} description="This module is not built yet. No sample data is shown." />
      </div>
    </AppLayout>
  );
}
