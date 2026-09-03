'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { X, Upload } from 'lucide-react';
import type { Order } from '@/lib/types';
import { ordersApi, uploadReturnPhoto } from '@/lib/api';
import { auth } from '@/lib/auth';
import { useT } from '@/lib/i18n/LocaleProvider';
import Button from '@/components/ui/Button';

interface LineState {
  selected: boolean;
  quantity: number;
  reason: string;
  photoUrls: string[];
  uploading: boolean;
}

/**
 * M-29e: form yêu cầu trả hàng lỗi/sai.
 *
 * Chỉ nhận hàng lỗi nên MỖI món trả bắt buộc có ảnh + lý do (khớp BR-R2 phía
 * server). Trả theo từng món: khách chọn món, số lượng, đính ảnh.
 *
 * `embedded` bỏ khung thẻ + tiêu đề khi form nằm trong modal — modal đã có sẵn
 * viền và tiêu đề riêng, lặp lại sẽ thành hai lớp khung lồng nhau.
 */
export default function ReturnForm({
  order,
  onDone,
  onCancel,
  embedded = false,
}: {
  order: Order;
  /** Gửi thành công. */
  onDone: () => void;
  /** Đóng form mà không gửi. Mặc định dùng chung với onDone. */
  onCancel?: () => void;
  embedded?: boolean;
}) {
  const { t } = useT();
  const [lines, setLines] = useState<Record<number, LineState>>({});
  const [submitting, setSubmitting] = useState(false);

  function line(id: number, max: number): LineState {
    return lines[id] ?? { selected: false, quantity: 1, reason: '', photoUrls: [], uploading: false };
  }
  function update(id: number, patch: Partial<LineState>) {
    setLines((prev) => ({ ...prev, [id]: { ...line(id, 1), ...patch } }));
  }

  async function onUpload(id: number, file: File | undefined) {
    const token = auth.getToken();
    if (!file || !token) return;
    update(id, { uploading: true });
    try {
      const url = await uploadReturnPhoto(file, token);
      const cur = line(id, 1);
      update(id, { photoUrls: [...cur.photoUrls, url], uploading: false });
    } catch (err: unknown) {
      update(id, { uploading: false });
      toast.error(err instanceof Error ? err.message : t('return.photoUploadFailed'));
    }
  }

  async function submit() {
    const token = auth.getToken();
    if (!token) return;
    const items = (order.items ?? [])
      .filter((it) => lines[it.id]?.selected)
      .map((it) => {
        const l = lines[it.id];
        return { orderItemId: it.id, quantity: l.quantity, reason: l.reason, photoUrls: l.photoUrls };
      });

    if (items.length === 0) return toast.error(t('return.selectAtLeastOne'));
    if (items.some((i) => i.photoUrls.length === 0)) return toast.error(t('return.photoRequired'));
    if (items.some((i) => !i.reason.trim())) return toast.error(t('return.reasonRequired'));

    setSubmitting(true);
    try {
      await ordersApi.createReturn(token, order.id, { type: 'defective', items });
      toast.success(t('return.submitted'));
      onDone();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : t('return.submitFailed'));
    } finally {
      setSubmitting(false);
    }
  }

  const dismiss = onCancel ?? onDone;

  return (
    <div className={embedded ? '' : 'mt-6 rounded-xl border border-border bg-surface p-5'}>
      {!embedded && <h2 className="font-serif text-xl font-bold text-text mb-1">{t('return.title')}</h2>}
      <p className="text-sm text-text-muted mb-4">
        {t('return.policy')}
      </p>

      <div className="divide-y divide-border">
        {(order.items ?? []).map((it) => {
          const l = line(it.id, it.quantity);
          return (
            <div key={it.id} className="py-3">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={l.selected}
                  onChange={(e) => update(it.id, { selected: e.target.checked })}
                />
                <span className="font-medium text-text">{it.productNameAtPurchase}</span>
                <span className="text-sm text-text-muted">{it.variantNameAtPurchase} · {t('return.purchasedCount', { count: it.quantity })}</span>
              </label>

              {l.selected && (
                <div className="mt-3 pl-6 space-y-2">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="text-text-muted">{t('return.quantityLabel')}</span>
                    <input
                      type="number" min={1} max={it.quantity} value={l.quantity}
                      onChange={(e) => update(it.id, { quantity: Math.max(1, Math.min(it.quantity, Number(e.target.value) || 1)) })}
                      className="w-16 px-2 py-1 border border-border rounded-md bg-surface text-text"
                    />
                  </div>
                  <input
                    type="text" placeholder={t('return.reasonPlaceholder')} value={l.reason}
                    onChange={(e) => update(it.id, { reason: e.target.value })}
                    className="w-full px-3 py-2 border border-border rounded-md bg-surface text-text text-sm"
                  />
                  <div className="flex items-center gap-2 flex-wrap">
                    {l.photoUrls.map((url) => (
                      <div key={url} className="relative">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={url} alt={t('return.evidenceAlt')} className="h-14 w-14 object-cover rounded-md border border-border" />
                        <button
                          type="button"
                          onClick={() => update(it.id, { photoUrls: l.photoUrls.filter((u) => u !== url) })}
                          className="absolute -top-1.5 -right-1.5 bg-error text-white rounded-full p-0.5"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                    <label className="h-14 w-14 flex items-center justify-center border border-dashed border-border rounded-md cursor-pointer text-text-muted hover:text-text">
                      {l.uploading ? '…' : <Upload size={16} />}
                      <input type="file" accept="image/*" className="hidden"
                        onChange={(e) => onUpload(it.id, e.target.files?.[0])} />
                    </label>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex gap-3">
        <Button size="sm" onClick={submit} disabled={submitting}>
          {submitting ? t('return.sending') : t('return.submitCta')}
        </Button>
        <Button size="sm" variant="outline" onClick={dismiss} disabled={submitting}>{t('common.cancel')}</Button>
      </div>
    </div>
  );
}
