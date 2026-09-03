'use client';

import { useEffect, useState } from 'react';
import { Star, BadgeCheck, PenLine } from 'lucide-react';
import { toast } from 'sonner';
import type { ProductReview, ReviewSummary } from '@/lib/types';
import { reviewsApi } from '@/lib/api';
import { useT } from '@/lib/i18n/LocaleProvider';
import type { TranslationKey } from '@/lib/i18n/dictionaries';
import { auth } from '@/lib/auth';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';

/* The API returns eligibility reasons in English (its unit tests pin the exact
   wording), so map them here rather than making the storefront show English. */
const REASON_KEYS: Record<string, TranslationKey> = {
  'You have already reviewed this product.': 'reviews.reasonAlreadyReviewed',
  'You can only review a product you have purchased.': 'reviews.reasonNotPurchased',
};

function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          size={size}
          className={n <= Math.round(value) ? 'fill-accent text-accent' : 'text-border-strong'}
        />
      ))}
    </span>
  );
}

export default function ProductReviews({ productId }: { productId: number }) {
  const { t, locale } = useT();
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [summary, setSummary] = useState<ReviewSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  // M-10: only verified buyers may review — ask the API and explain why if not.
  const [eligibility, setEligibility] = useState<{ canReview: boolean; reason: string | null } | null>(null);

  async function load() {
    try {
      const res = await reviewsApi.list(productId);
      setReviews(res.data);
      const meta = res.meta as unknown as { summary?: ReviewSummary } | undefined;
      setSummary(meta?.summary ?? null);
    } catch {
      // a missing product or transient error — leave the section empty
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, [productId]);

  useEffect(() => {
    reviewsApi
      .eligibility(productId, auth.getToken() ?? undefined)
      .then((res) => setEligibility(res.data))
      .catch(() => setEligibility(null));
  }, [productId]);

  const avg = summary?.average ?? 0;
  const total = summary?.total ?? reviews.length;

  return (
    <div>
      <h2 className="font-serif text-2xl font-bold text-text mb-6">{t('reviews.title')}</h2>

      <div className="grid md:grid-cols-[220px_1fr] gap-10">
        {/* Summary + form */}
        <div>
          <div className="flex items-center gap-3">
            <span className="text-4xl font-bold text-text">{avg.toFixed(1)}</span>
            <div>
              <Stars value={avg} size={16} />
              <p className="text-xs text-text-muted mt-1">{t('reviews.count', { count: total })}</p>
            </div>
          </div>

          {eligibility?.canReview ? (
            <Button size="sm" variant="secondary" className="mt-6" onClick={() => setFormOpen(true)}>
              <PenLine size={14} /> {t('reviews.write')}
            </Button>
          ) : eligibility?.reason ? (
            <p className="mt-6 text-sm text-text-muted">
              {eligibility.reason === 'Sign in to review this product.' ? (
                <><a href="/login" className="text-brand hover:underline">{t('auth.signIn')}</a> {t('reviews.toWriteReview')}</>
              ) : (
                REASON_KEYS[eligibility.reason] ? t(REASON_KEYS[eligibility.reason]) : eligibility.reason
              )}
            </p>
          ) : null}

          <Modal open={formOpen} onClose={() => setFormOpen(false)} title={t('reviews.write')} closeLabel={t('common.close')}>
            <ReviewForm productId={productId} onSubmitted={() => { setFormOpen(false); load(); }} />
          </Modal>
        </div>

        {/* List */}
        <div className="space-y-5">
          {loading ? (
            <p className="text-text-muted text-sm">{t('reviews.loading')}</p>
          ) : reviews.length === 0 ? (
            <p className="text-text-muted text-sm">{t('reviews.emptyWithCta')}</p>
          ) : (
            reviews.map((r) => (
              <div key={r.id} className="pb-5 border-b border-border last:border-0">
                <div className="flex items-center gap-2 mb-1">
                  <Stars value={r.rating} />
                  {r.isVerifiedPurchase && (
                    <span className="inline-flex items-center gap-1 text-xs text-success">
                      <BadgeCheck size={13} /> {t('reviews.verifiedShort')}
                    </span>
                  )}
                </div>
                {r.title && <p className="font-medium text-text">{r.title}</p>}
                {r.body && <p className="text-sm text-text-muted mt-0.5 leading-relaxed">{r.body}</p>}
                <p className="text-xs text-text-faint mt-1.5">
                  {r.user?.fullName || r.user?.username || t('reviews.anonymous')} ·{' '}
                  {new Date(r.createdAt).toLocaleDateString(locale === 'vi' ? 'vi-VN' : 'en-US')}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function ReviewForm({ productId, onSubmitted }: { productId: number; onSubmitted: () => void }) {
  const { t } = useT();
  const [rating, setRating] = useState(5);
  const [hover,  setHover]  = useState(0);
  const [title,  setTitle]  = useState('');
  const [body,   setBody]   = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const token = auth.getToken();
    if (!token) return;
    setLoading(true);
    try {
      await reviewsApi.create(token, productId, {
        rating,
        title: title || undefined,
        body: body || undefined,
      });
      toast.success(t('reviews.thanks'));
      setTitle(''); setBody(''); setRating(5);
      onSubmitted();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : t('reviews.submitFailed'));
    } finally {
      setLoading(false);
    }
  }

  const inputCls = 'w-full px-3 py-2 border border-border rounded-lg bg-surface focus:outline-none focus:border-brand text-text text-sm';

  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-sm font-medium text-text">{t('reviews.yourRating')}</p>
      <div className="flex gap-0.5">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onMouseEnter={() => setHover(n)}
            onMouseLeave={() => setHover(0)}
            onClick={() => setRating(n)}
            aria-label={t('reviews.starAria', { n })}
          >
            <Star size={22} className={n <= (hover || rating) ? 'fill-accent text-accent' : 'text-border-strong'} />
          </button>
        ))}
      </div>
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('reviews.titlePlaceholder')} className={inputCls} maxLength={200} />
      <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder={t('reviews.bodyPlaceholder')} rows={3} className={`${inputCls} resize-y`} maxLength={5000} />
      <Button type="submit" size="sm" loading={loading}>{t('reviews.submit')}</Button>
    </form>
  );
}
