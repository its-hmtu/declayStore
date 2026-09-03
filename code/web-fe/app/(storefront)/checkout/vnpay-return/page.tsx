import { Suspense } from 'react';
import VnpayReturnClient from './VnpayReturnClient';

export const metadata = { title: 'Kết quả thanh toán', robots: { index: false, follow: false } };

export default function VnpayReturnPage() {
  return (
    <Suspense fallback={null}>
      <VnpayReturnClient />
    </Suspense>
  );
}
