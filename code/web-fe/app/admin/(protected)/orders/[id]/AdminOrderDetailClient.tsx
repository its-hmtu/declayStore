'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Truck } from 'lucide-react';
import { toast } from 'sonner';
import type { Order, Shipment } from '@/lib/types';
import { api, adminShipmentApi } from '@/lib/api';
import { adminAuth } from '@/lib/auth';
import Button from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/skeleton';
import Badge from '@/components/ui/Badge';
import { formatPrice } from '@/lib/utils';
import { orderLabel } from '@/lib/utils';
import { Card } from '@/components/ui/card';
import ConfirmDialog from '@/components/admin/ConfirmDialog';

const STATUS_VARIANT: Record<string, 'default' | 'success' | 'warning' | 'error' | 'info'> = {
  pending_payment: 'warning', paid: 'info', processing: 'info', shipped: 'info', delivered: 'success', returned: 'warning', cancelled: 'error',
};

  const PAYMENT_METHOD_LABEL: Record<string, string> = {
  cod: 'Cash on delivery (COD)',
  vnpay: 'VNPay',
  bank_transfer: 'Bank transfer',
  stripe: 'Credit card (Stripe)',
};

const PAYMENT_STATUS_VARIANT: Record<string, 'default' | 'success' | 'warning' | 'error' | 'info'> = {
  pending: 'warning', succeeded: 'success', failed: 'error',
};

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  if (value === null || value === undefined || value === '') return null;
  return (
    <div className="flex justify-between gap-4 py-1 text-sm">
      <span className="text-text-muted shrink-0">{label}</span>
      <span className="text-text text-right break-words">{value}</span>
    </div>
  );
}

/** Dòng thời gian: chỉ hiện mốc ĐÃ xảy ra — mốc rỗng nói dối về tiến độ đơn. */
function Timeline({ order }: { order: Order }) {
  const steps: { label: string; at: string | null | undefined }[] = [
    { label: 'Placed', at: order.createdAt },
    { label: 'Paid', at: order.paidAt },
    { label: 'Processing', at: order.processingAt },
    { label: 'Shipped', at: order.shipment?.shippedAt },
    { label: 'Delivered', at: order.deliveredAt },
    { label: 'Returned', at: order.returnedAt },
  ];
  const done = steps.filter((s) => s.at);
  return (
    <ol className="space-y-2">
      {done.map((s, i) => (
        <li key={s.label} className="flex gap-3 text-sm">
          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${i === done.length - 1 ? 'bg-brand' : 'bg-border'}`} />
          <span className="text-text-muted">
            <span className="text-text font-medium">{s.label}</span>
            {' · '}{new Date(s.at as string).toLocaleString()}
          </span>
        </li>
      ))}
    </ol>
  );
}

export default function AdminOrderDetailClient({ orderId }: { orderId: number }) {
  const [order,   setOrder]   = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = adminAuth.getToken();
    if (!token) return;
      api.get<Order>(`/admin/orders/${orderId}`, { token })
        .then((res) => setOrder(res.data))
        .catch(() => toast.error('Order not found.'))
        .finally(() => setLoading(false));
  }, [orderId]);

  // M-06: returns are accepted for 7 days after delivery (BR-06).
  async function requestReturn() {
    const reason = prompt('Reason for return?')?.trim();
    if (!reason) return;
    const token = adminAuth.getToken();
    if (!token) return;
    try {
      const res = await api.post<Order>(`/admin/orders/${orderId}/return`, { reason }, { token });
      setOrder(res.data);
      toast.success('Order marked as returned.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Return failed.');
    }
  }

  if (loading) return (
    <div>
      <Skeleton className="h-8 w-48 mb-4" />
      <Card className="p-5 py-5 mb-6 space-y-3">
        <Skeleton className="h-4 w-64 mb-2" />
        <Skeleton className="h-4 w-32" />
      </Card>
    </div>
  );
  if (!order) return <div className="text-text-muted">Order not found.</div>;

  const items    = order.items ?? [];
  const payments = order.payments ?? [];
  const refunds  = order.refunds ?? [];
  const addr     = order.shippingAddress;

  // Khách vãng lai không có bản ghi User — đọc thẳng từ đơn.
  const customerName  = order.user?.fullName ?? order.guestName ?? null;
  const customerEmail = order.user?.email ?? order.guestEmail ?? null;
  const customerPhone = order.user?.phoneNumber ?? order.guestPhone ?? null;
  const isGuest = !order.user;

  const num = (v: string | null | undefined) => (v == null ? null : parseFloat(v));
  const subtotal   = num(order.subtotal);
  const discount   = num(order.discountAmount);
  const shipping   = num(order.shippingFee);
  const quotedFee  = num(order.shippingFeeQuoted);
  const actualFee  = order.shipment?.cost != null ? Number(order.shipment.cost) : null;

  return (
    <div className="max-w-full">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-3">
          <h1 className="font-serif text-3xl font-bold text-text font-mono">{orderLabel(order)}</h1>
          <Badge variant={STATUS_VARIANT[order.status] ?? 'default'}>{order.status.replace('_', ' ')}</Badge>
          {order.partialReturned && <Badge variant="warning">partial return</Badge>}
        </div>
        <Link href="/admin/orders" className="text-sm text-brand hover:underline">&larr; Back to orders</Link>
      </div>

      <div className="grid lg:grid-cols-3 gap-6 items-start">
        {/* ── Cột trái: hàng hoá + tiền ─────────────────────── */}
        <div className="lg:col-span-2 space-y-6">
          <Card className="p-5 py-5">
            <h2 className="font-medium text-text mb-3">Products ({items.length})</h2>
            <div className="divide-y divide-border">
              {items.map((it) => (
                <div key={it.id} className="flex items-center gap-3 py-3">
                  {it.variant?.images?.[0] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={it.variant.images[0]} alt="" className="h-12 w-12 shrink-0 rounded object-cover border border-border" />
                  ) : (
                    <div className="h-12 w-12 shrink-0 rounded border border-dashed border-border" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-text truncate">{it.productNameAtPurchase}</p>
                    <p className="text-xs text-text-muted">
                      {it.variantNameAtPurchase} · {formatPrice(parseFloat(it.priceAtPurchase))} × {it.quantity}
                    </p>
                  </div>
                  <span className="text-sm text-text shrink-0">
                    {formatPrice(parseFloat(it.priceAtPurchase) * it.quantity)}
                  </span>
                </div>
              ))}
              {items.length === 0 && <p className="py-3 text-sm text-text-muted">This order has no items.</p>}
            </div>
          </Card>

          <Card className="p-5 py-5">
            <h2 className="font-medium text-text mb-3">Payment</h2>
              <div className="divide-y divide-border">
                <div className="pb-2">
                  <Row label="Subtotal" value={subtotal != null ? formatPrice(subtotal) : null} />
                  <Row
                    label={`Discount${order.discountCode ? ` (${order.discountCode.code})` : ''}`}
                    value={discount ? `− ${formatPrice(discount)}` : null}
                  />
                  <Row
                    label="Shipping fee"
                    value={shipping === 0 ? 'Free (store-paid)' : shipping != null ? formatPrice(shipping) : null}
                  />
                  <div className="flex justify-between gap-4 pt-2 font-semibold text-text">
                    <span>Total</span>
                    <span className="text-brand">{formatPrice(parseFloat(order.totalAmount))}</span>
                  </div>
                </div>

              {/* Cước GHN: báo giá lúc đặt vs thực tế lúc tạo vận đơn. Lệch nhau
                  nghĩa là tham số báo giá chưa khớp payload tạo vận đơn. */}
              {(quotedFee != null || actualFee != null) && (
                <div className="py-2">
                  <Row label="Quoted GHN fee" value={quotedFee != null ? formatPrice(quotedFee) : '—'} />
                  <Row label="Actual GHN fee" value={actualFee != null ? formatPrice(actualFee) : 'no shipment created'} />
                  {quotedFee != null && actualFee != null && Math.abs(actualFee - quotedFee) > 1 && (
                    <p className="pt-1 text-xs text-warning">
                      Difference of {formatPrice(Math.abs(actualFee - quotedFee))} compared to quoted fee.
                    </p>
                  )}
                </div>
              )}

              {payments.map((p) => (
                <div key={p.id} className="py-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm text-text">
                      {p.method ? PAYMENT_METHOD_LABEL[p.method] ?? p.method : 'Unknown payment method'}
                    </span>
                    <Badge variant={PAYMENT_STATUS_VARIANT[p.status] ?? 'default'}>{p.status}</Badge>
                  </div>
                  <Row label="Amount" value={formatPrice(parseFloat(p.amount))} />
                  <Row label="Transaction ID" value={p.providerRef} />
                  <Row
                    label="COD reconciliation"
                    value={p.reconciledAt
                      ? `${formatPrice(parseFloat(p.reconciledAmount ?? p.amount))} · ${new Date(p.reconciledAt).toLocaleDateString()}`
                      : p.method === 'cod' ? 'not reconciled' : null}
                  />
                  <Row label="Reconciliation note" value={p.reconcileNote} />
                </div>
              ))}
              {payments.length === 0 && (
                <p className="py-2 text-sm text-text-muted">No payment records.</p>
              )}

              {refunds.map((r) => (
                <div key={r.id} className="py-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm text-text">
                      Refund{r.type === 'cancel' ? ' (cancel)' : r.type === 'return' ? ' (return)' : ''}
                    </span>
                    <Badge variant={PAYMENT_STATUS_VARIANT[r.status] ?? 'default'}>{r.status}</Badge>
                  </div>
                  <Row label="Amount" value={`− ${formatPrice(parseFloat(r.amount))}`} />
                  <Row label="Reason" value={r.reason} />
                </div>
              ))}
            </div>
          </Card>
        </div>

        {/* ── Cột phải: khách, địa chỉ, tiến độ ─────────────── */}
        <div className="space-y-6">
          <Card className="p-5 py-5">
            <div className="flex items-center justify-between mb-3">
                <h2 className="font-medium text-text">Customer</h2>
                {isGuest && <Badge variant="default">guest</Badge>}
              </div>
              <Row label="Name" value={customerName ?? '—'} />
              <Row label="Email" value={customerEmail} />
              <Row label="Phone" value={customerPhone} />
            {order.user && (
              <Row
                label="Tài khoản"
                value={<Link href={`/admin/users`} className="text-brand hover:underline">#{order.user.id}</Link>}
              />
            )}
          </Card>

          <Card className="p-5 py-5">
            <h2 className="font-medium text-text mb-3">Shipping address</h2>
            {addr ? (
              <>
                <Row label="Recipient" value={addr.receiverName} />
                <Row label="Phone" value={addr.receiverPhone} />
                <Row
                  label="Address"
                  value={[addr.addressLine, addr.addressLine2, addr.ward, addr.district, addr.city, addr.country]
                    .filter(Boolean).join(', ')}
                />
                {!addr.ghnDistrictId && (
                  <p className="pt-2 text-xs text-warning">
                    Address missing GHN district ID — cannot create shipment until updated.
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-text-muted">Order has no shipping address.</p>
            )}
          </Card>

          <Card className="p-5 py-5">
            <h2 className="font-medium text-text mb-3">Progress</h2>
            <Timeline order={order} />
          </Card>

          {order.notes && (
            <Card className="p-5 py-5">
              <h2 className="font-medium text-text mb-2">Customer Note</h2>
              <p className="text-sm text-text-muted whitespace-pre-wrap">{order.notes}</p>
            </Card>
          )}
        </div>
      </div>

      {/* M-06: return window */}
      {(order.status === 'delivered' || order.status === 'returned') && (
        <Card className="p-5 py-5 mt-6">
          <h2 className="font-medium text-text mb-2">Returns</h2>
          {order.status === 'returned' ? (
            <p className="text-sm text-text-muted">
              Returned{order.returnedAt ? ` on ${new Date(order.returnedAt).toLocaleDateString()}` : ''}
              {order.returnReason ? ` — ${order.returnReason}` : ''}
            </p>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-text-muted">
                {order.deliveredAt
                  ? `Return accepted until ${new Date(new Date(order.deliveredAt).getTime() + 7 * 86400000).toLocaleDateString()} (7 days after delivery).`
                  : 'No delivery date — cannot process returns.'}
              </p>
              <Button type="button" size="sm" variant="outline" onClick={requestReturn} disabled={!order.deliveredAt}>
                Mark as returned
              </Button>
            </div>
          )}
        </Card>
      )}

      <div className="mt-6">
        <ShipmentManager orderId={orderId} />
      </div>
    </div>
  );
}

/**
 * M-49: quản lý vận đơn GHN — rút về đúng hai thao tác.
 *
 * Khối này trước đây có: tạo qua GHN, tạo qua provider khác, form nhập tay
 * carrier + tracking, sửa, xoá, "Đồng bộ từ GHN", và ba nút simulate. Phần lớn
 * là công cụ gỡ rối lọt ra màn hình vận hành; riêng simulate còn đi qua mapper
 * dò-chuỗi-con nên "delivering" bị hiểu thành "delivered" — đánh dấu đơn đã giao
 * khi hàng còn trên đường.
 *
 * Nay chỉ còn TẠO và HUỶ. Việc kéo trạng thái từ GHN do job nền lo; trạng thái
 * đơn thì admin đổi trực tiếp ở dropdown trang danh sách.
 */
function ShipmentManager({ orderId }: { orderId: number }) {
  const [shipment, setShipment] = useState<Shipment | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  async function load() {
    const token = adminAuth.getToken();
    if (!token) return;
    try {
      const res = await adminShipmentApi.get(token, orderId);
      setShipment(res.data);
    } catch {
      setShipment(null); // 404 — chưa có vận đơn
    }
    setLoading(false);
  }

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [orderId]);

  async function createGhn() {
    const token = adminAuth.getToken();
    if (!token) return;
    setBusy(true);
    try {
      const res = await adminShipmentApi.createGhn(token, orderId);
      setShipment(res.data);
      toast.success(`Created GHN shipment: ${res.data.trackingNumber ?? ''}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to create GHN shipment.');
    } finally { setBusy(false); }
  }

  async function cancelGhn() {
    const token = adminAuth.getToken();
    if (!token) return;
    try {
      const res = await adminShipmentApi.cancelGhn(token, orderId);
      setShipment(res.data);
      setConfirmCancel(false);
      toast.success('GHN shipment cancelled.');
    } catch (err: unknown) {
      // Không đóng dialog: GHN từ chối huỷ (đã lấy hàng) là tình huống admin cần đọc kỹ.
      toast.error(err instanceof Error ? err.message : 'Failed to cancel shipment.');
    }
  }

  if (loading) return <div className="text-text-muted text-sm">Loading…</div>;

  // Vận đơn đã huỷ coi như chưa có: cho tạo lại, nhưng vẫn hiện dấu vết mã cũ.
  const active = shipment !== null && shipment.status !== 'cancelled';

  return (
    <Card className="p-5 py-5">
      <div className="space-y-4">
        <h2 className="font-medium text-text flex items-center gap-2"><Truck size={17} /> Shipment</h2>

        {shipment && (
          <div className="rounded-lg border border-border bg-surface-alt p-3 text-sm space-y-1">
            <div className="flex items-center justify-between gap-3">
              <span className="text-text-muted">
                Tracking Number:{' '}
                <span className="text-text font-medium font-mono">{shipment.trackingNumber ?? '—'}</span>
              </span>
              <span className={`text-xs font-medium rounded px-2 py-0.5 ${
                shipment.status === 'cancelled' ? 'bg-error-faint text-error' : 'bg-brand-faint text-brand'
              }`}>
                {shipment.status}
              </span>
            </div>
            <p className="text-text-muted">
              Carrier: <span className="text-text">{shipment.carrier ?? shipment.provider}</span>
            </p>
            {shipment.lastEvent && (
              <p className="text-text-muted">
                Last update: <span className="text-text">{shipment.lastEvent}</span>
                {shipment.lastEventAt ? ` · ${new Date(shipment.lastEventAt).toLocaleString()}` : ''}
              </p>
            )}
            <div className="flex flex-wrap gap-3 pt-1 text-xs">
              {shipment.cost != null && (
                <span className="text-text-faint">
                  Cost: {formatPrice(Number(shipment.cost))}
                </span>
              )}
              {shipment.estimatedDeliveryAt && (
                <span className="text-text-faint">
                  Estimated delivery: {new Date(shipment.estimatedDeliveryAt).toLocaleDateString()}
                </span>
              )}
              {shipment.labelUrl && (
                <a href={shipment.labelUrl} target="_blank" rel="noreferrer" className="text-brand hover:underline">
                  Shipping label
                </a>
              )}
            </div>
          </div>
        )}

        {active ? (
          <Button type="button" size="sm" variant="outline" onClick={() => setConfirmCancel(true)}>
            Cancel GHN
          </Button>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-text-muted">
              {shipment
                ? 'Cancelled. Can create a new GHN shipment.'
                : 'No GHN shipment created.'}
            </p>
            <Button type="button" size="sm" loading={busy} onClick={createGhn}>
              Create GHN
            </Button>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmCancel}
        onCancel={() => setConfirmCancel(false)}
        onConfirm={cancelGhn}
        title="Cancel GHN shipment"
        message={<><span className="font-mono">{shipment?.trackingNumber}</span> will be cancelled with GHN.</>}
        warning="If the shipper has already picked up the package, GHN will reject the cancellation. The order status will not automatically roll back — you'll need to manually update it on the order list page if necessary."
        confirmLabel="Cancel Shipment"
        cancelLabel="Close"
      />
    </Card>
  );
}
