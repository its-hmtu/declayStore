'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useT } from '@/lib/i18n/LocaleProvider';
import { authApi } from '@/lib/api';

type State = 'loading' | 'success' | 'error';

export default function VerifyEmailClient({ token }: { token: string }) {
  const { t } = useT();
  const [state, setState] = useState<State>(token ? 'loading' : 'error');

  useEffect(() => {
    if (!token) return;
    let active = true;
    authApi.verifyEmail(token)
      .then(() => { if (active) setState('success'); })
      .catch(() => { if (active) setState('error'); });
    return () => { active = false; };
  }, [token]);

  if (state === 'loading') {
    return <p className="text-center text-text-muted">{t('auth.verifyingEmail')}</p>;
  }
  if (state === 'success') {
    return (
      <div className="text-center space-y-3">
        <p className="text-text font-medium">{t('auth.emailVerified')}</p>
        <Link href="/login" className="inline-block text-brand hover:underline text-sm font-medium">{t('auth.continueToLogin')}</Link>
      </div>
    );
  }
  return (
    <div className="text-center space-y-3">
      <p className="text-error font-medium">{t('auth.emailVerifyFailed')}</p>
      <p className="text-sm text-text-muted">{t('auth.linkExpired')}</p>
      <Link href="/login" className="inline-block text-brand hover:underline text-sm font-medium">{t('auth.backToLogin')}</Link>
    </div>
  );
}
