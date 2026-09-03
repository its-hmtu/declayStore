import type { Metadata } from 'next';
import { pagesApi } from '@/lib/api';
import type { Page } from '@/lib/types';
import { getServerLocale } from '@/lib/i18n/server';

export const metadata: Metadata = { title: 'Chính sách cửa hàng' };

export default async function PoliciesPage() {
  const { t } = await getServerLocale();
  let page: Page | null = null;
  try {
    page = (await pagesApi.getBySlug('policies')).data;
  } catch {
    page = null;
  }

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12">
      <h1 className="font-serif text-4xl font-bold text-text mb-2">{page?.title ?? t('common.storePolicies')}</h1>
      {page?.effectiveDate && (
        <p className="text-text-faint text-sm mb-8">{t('common.effectiveDate')} {page.effectiveDate}</p>
      )}
      {page ? (
        <div
          className="mt-6 prose prose-stone max-w-none
            prose-headings:font-serif prose-headings:text-text
            prose-p:text-text-muted prose-p:leading-relaxed
            prose-a:text-brand prose-a:no-underline hover:prose-a:underline"
          dangerouslySetInnerHTML={{ __html: page.body }}
        />
      ) : (
        <p className="text-text-muted">{t('common.pageUpdating')}</p>
      )}
    </div>
  );
}
