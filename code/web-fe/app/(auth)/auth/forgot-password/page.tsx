import type { Metadata } from 'next';
import { getServerLocale } from '@/lib/i18n/server';
import ForgotPasswordClient from './ForgotPasswordClient';

export const metadata: Metadata = { title: 'Quên mật khẩu' };

export default async function ForgotPasswordPage() {
  const { t } = await getServerLocale();
  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="font-serif text-3xl font-bold text-text">{t('auth.forgotTitle')}</h1>
          <p className="text-text-muted mt-2">{t('auth.forgotSubtitle')}</p>
        </div>
        <div className="bg-surface border border-border rounded-2xl p-8">
          <ForgotPasswordClient />
        </div>
      </div>
    </div>
  );
}
