import { getServerLocale } from '@/lib/i18n/server';

export default async function OAuthErrorBanner() {
  const { t } = await getServerLocale();
  return (
    <div className="mb-4 px-4 py-3 rounded-lg bg-error/10 border border-error/20 text-error text-sm">
      {t('auth.googleFailedBanner')}
    </div>
  );
}
