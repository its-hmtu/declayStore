import type { Metadata } from 'next';
import { getServerLocale } from '@/lib/i18n/server';
import RegisterClient from './RegisterClient';

export const metadata: Metadata = { title: 'Tạo tài khoản' };

export default async function RegisterPage() {
  const { t } = await getServerLocale();
  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="font-serif text-3xl font-bold text-text">{t('auth.createAccountTitle')}</h1>
          <p className="text-text-muted mt-2">{t('auth.createAccountSubtitle')}</p>
        </div>
        <div className="bg-surface border border-border rounded-2xl p-8">
          <RegisterClient />
        </div>
      </div>
    </div>
  );
}
