'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { Order } from '@/lib/types';
import { ordersApi } from '@/lib/api';
import { auth } from '@/lib/auth';
import { useT } from '@/lib/i18n/LocaleProvider';
import Badge from '@/components/ui/Badge';
import { Skeleton } from '@/components/ui/skeleton';
import { formatPrice } from '@/lib/utils';
import { orderLabel } from '@/lib/utils';
import TrackingCode from '@/components/storefront/TrackingCode';

const STATUS_VARIANT: Record<string, 'default' | 'success' | 'warning' | 'error' | 'info'> = {
  pending_payment: 'warning',
  paid:            'info',
  processing:      'info',
  shipped:         'info',
  delivered:       'success',
  cancelled:       'error',
};

export default function OrdersClient() {
  const { t, locale } = useT();
  const dateLocale = locale === 'vi' ? 'vi-VN' : 'en-US';
  const [orders,  setOrders]  = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = auth.getToken();
    if (!token) { setLoading(false); return; }
    ordersApi.list(token)
      .then((res) => setOrders(res.data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-20 text-center">
      <Skeleton className="mx-auto h-6 w-40 mb-4" />
      <div className="space-y-4">
        <div className="block p-5 rounded-xl border border-border bg-surface">
          <Skeleton className="h-4 w-48 mb-2" />
          <Skeleton className="h-4 w-32" />
        </div>
        <div className="block p-5 rounded-xl border border-border bg-surface">
          <Skeleton className="h-4 w-48 mb-2" />
          <Skeleton className="h-4 w-32" />
        </div>
      </div>
    </div>
  );

  if (!auth.isLoggedIn()) return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-20 text-center">
      <p className="text-text-muted mb-4">{t('orders.loginRequired')}</p>
      <Link href="/login" className="text-brand hover:underline font-medium">{t('auth.signIn')}</Link>
    </div>
  );

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
      <h1 className="font-serif text-3xl font-bold text-text mb-8">{t('orders.title')}</h1>

      {orders.length === 0 ? (
        <div className="py-16 text-center text-text-muted">
          <p>{t('account.noOrders')}</p>
          <Link href="/products" className="mt-4 inline-block text-brand hover:underline font-medium">{t('orders.startShopping')}</Link>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <Link
              key={order.id}
              href={`/orders/${order.id}`}
              className="block p-5 rounded-xl border border-border bg-surface hover:border-brand-lighter transition-colors"
            >
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <p className="font-mono font-medium text-text">{orderLabel(order)}</p>
                    {order.shipment?.trackingNumber && (
                      <TrackingCode
                        trackingNumber={order.shipment.trackingNumber}
                        carrier={order.shipment.carrier}
                        compact
                      />
                    )}
                  </div>
                  <p className="text-sm text-text-muted mt-0.5">
                    {new Date(order.createdAt).toLocaleDateString(dateLocale, { month: 'long', day: 'numeric', year: 'numeric' })}
                  </p>
                </div>
                <div className="flex items-center gap-4">
                  <Badge variant={STATUS_VARIANT[order.status] ?? 'default'}>
                    {t(`status.${order.status}`)}
                  </Badge>
                  <p className="font-semibold text-brand">{formatPrice(parseFloat(order.totalAmount))}</p>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
