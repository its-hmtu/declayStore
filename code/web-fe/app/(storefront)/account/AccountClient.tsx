'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/lib/i18n/LocaleProvider';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { User as UserIcon, MapPin, KeyRound, Plus, Pencil, Trash2, Star, Package } from 'lucide-react';
import { toast } from 'sonner';
import type { User, Address, AddressType } from '@/lib/types';
import { userApi, addressApi } from '@/lib/api';
import { auth } from '@/lib/auth';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import VietnamAddressSelect, { type VietnamAddressValue } from '@/components/storefront/VietnamAddressSelect';
import OrdersSection from '../../../components/storefront/account/OrdersSection';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';

export default function AccountClient() {
  const { t } = useT();
  const router = useRouter();
  const [user,    setUser]    = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = auth.getToken();
    if (!token) { router.push('/login?next=/account'); return; }
    userApi.getInfo(token)
      .then((res) => setUser(res.data))
      .catch(() => toast.error(t('account.loadFailed')))
      .finally(() => setLoading(false));
  }, [router]);

  if (loading) return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
      <div className="mb-8">
        <Skeleton className="h-12 w-72" />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[260px_1fr] gap-6">
        <aside className="hidden md:block">
          <div className="sticky top-6 space-y-4">
            <div className="rounded-2xl border border-border bg-surface p-6 text-center space-y-3">
              <Skeleton className="mx-auto mb-3 h-20 w-20 rounded-full" />
              <Skeleton className="h-4 w-32 mx-auto" />
              <Skeleton className="h-3 w-48 mx-auto" />
            </div>

            <nav className="rounded-2xl border border-border bg-surface p-4">
              <div className="space-y-2">
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-full" />
              </div>
            </nav>
          </div>
        </aside>

        <main className="space-y-6">
          <section className="rounded-2xl border border-border bg-surface p-6">
            <Skeleton className="h-6 w-48 mb-4" />
            <div className="grid sm:grid-cols-2 gap-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          </section>

          <section className="rounded-2xl border border-border bg-surface p-6 max-w-md">
            <Skeleton className="h-6 w-56 mb-3" />
            <Skeleton className="h-10 w-full" />
          </section>
        </main>
      </div>
    </div>
  );
  if (!user) return <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 text-text-muted">{t('account.loadFailed')}</div>;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
      <div className="mb-8">
        <h1 className="font-serif text-4xl font-bold text-text">{t('account.myProfile')}</h1>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[260px_1fr] gap-6">
        <aside className="hidden md:block">
          <div className="sticky top-6 space-y-4">
            <div className="rounded-2xl border border-border bg-surface p-6 text-center">
              <div className="mx-auto mb-3 h-20 w-20 rounded-full bg-surface-alt flex items-center justify-center text-2xl text-text-faint">
                <UserIcon size={36} />
              </div>
              <div className="font-medium text-text">{user.fullName ?? user.email}</div>
              <div className="text-sm text-text-muted">{user.email}</div>
              <div className="mt-4 flex items-center justify-center gap-2">
                <Link href="#profile" className="text-sm text-text-muted hover:text-text">{t('account.profile')}</Link>
                <span className="text-text-muted">·</span>
                <Link href="#addresses" className="text-sm text-text-muted hover:text-text">{t('account.addresses')}</Link>
              </div>
            </div>

            <nav className="rounded-2xl border border-border bg-surface p-4">
              <ul className="space-y-1">
                <li><a href="#profile" className="block px-3 py-2 rounded hover:bg-surface-alt">{t('account.detailsTitle')}</a></li>
                {user.authProvider === 'local' && <li><a href="#password" className="block px-3 py-2 rounded hover:bg-surface-alt">{t('account.updatePassword')}</a></li>}
                <li><a href="#addresses" className="block px-3 py-2 rounded hover:bg-surface-alt">{t('account.addresses')}</a></li>
                <li><a href="#orders" className="block px-3 py-2 rounded hover:bg-surface-alt">{t('account.orders')}</a></li>
              </ul>
            </nav>
          </div>
        </aside>

        <main className="space-y-6">
          <section id="profile">
            <ProfileSection user={user} onUpdated={setUser} />
          </section>

          {user.authProvider === 'local' && (
            <section id="password">
              <PasswordSection />
            </section>
          )}

          <section id="addresses">
            <AddressSection />
          </section>

          <section id="orders" className="scroll-mt-6">
            <OrdersSection />
          </section>
        </main>
      </div>
    </div>
  );
}

/* ── Profile info ──────────────────────────────────────── */
function ProfileSection({ user, onUpdated }: { user: User; onUpdated: (u: User) => void }) {
  const { t } = useT();
  const [form, setForm] = useState({
    fullName:    user.fullName ?? '',
    username:    user.username ?? '',
    phoneNumber: user.phoneNumber ?? '',
    dateOfBirth: user.dateOfBirth ? user.dateOfBirth.slice(0, 10) : '',
  });
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const token = auth.getToken();
    if (!token) return;
    setSaving(true);
    try {
      const res = await userApi.updateInfo(token, {
        fullName:    form.fullName || null,
        username:    form.username || undefined,
        phoneNumber: form.phoneNumber || null,
        dateOfBirth: form.dateOfBirth || null,
      });
      onUpdated(res.data);
      toast.success(t('account.updated'));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : t('account.updateFailed'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-2xl border border-border bg-surface p-6">
      <h2 className="font-serif text-xl font-semibold text-text flex items-center gap-2 mb-5">
        <UserIcon size={18} /> {t('account.detailsTitle')}
      </h2>
      <form onSubmit={save} className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <Label>{t('account.email')}</Label>
            <Input value={user.email} disabled className="opacity-60" />
            <p className="mt-1 text-xs text-text-faint">{user.isEmailVerified ? t('account.verified') : t('account.notVerified')}</p>
          </div>
          <div>
            <Label>{t('account.fullName')}</Label>
            <Input value={form.fullName} onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))} placeholder={t('placeholder.fullName')} />
          </div>
          <div>
            <Label>{t('account.username')}</Label>
            <Input value={form.username} onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))} placeholder={t('placeholder.username')} />
          </div>
          <div>
            <Label>{t('account.phone')}</Label>
            <Input value={form.phoneNumber} onChange={(e) => setForm((f) => ({ ...f, phoneNumber: e.target.value }))} placeholder="0901234567" />
          </div>
          <div>
            <Label>{t('account.dob')}</Label>
            <Input type="date" value={form.dateOfBirth} onChange={(e) => setForm((f) => ({ ...f, dateOfBirth: e.target.value }))} />
          </div>
        </div>
        <Button type="submit" size="sm" loading={saving}>{t('account.save')}</Button>
      </form>
    </section>
  );
}

/* ── Change password ───────────────────────────────────── */
function PasswordSection() {
  const { t } = useT();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const token = auth.getToken();
    if (!token) return;
    if (form.newPassword !== form.confirmPassword) { toast.error(t('auth.passwordsMismatch')); return; }
    setSaving(true);
    try {
      await userApi.changePassword(token, form);
      toast.success(t('account.passwordChanged'));
      setForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : t('account.passwordChangeFailed'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-2xl border border-border bg-surface p-6">
      <h2 className="font-serif text-xl font-semibold text-text flex items-center gap-2 mb-5">
        <KeyRound size={18} /> Change password
      </h2>
      <form onSubmit={save} className="space-y-4 max-w-md">
        <div>
          <Label>{t('account.currentPassword')}</Label>
          <Input type="password" required value={form.currentPassword} onChange={(e) => setForm((f) => ({ ...f, currentPassword: e.target.value }))} />
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <Label>{t('account.newPassword')}</Label>
            <Input type="password" required value={form.newPassword} onChange={(e) => setForm((f) => ({ ...f, newPassword: e.target.value }))} placeholder={t('account.passwordHint')} />
          </div>
          <div>
            <Label>{t('account.confirmPassword')}</Label>
            <Input type="password" required value={form.confirmPassword} onChange={(e) => setForm((f) => ({ ...f, confirmPassword: e.target.value }))} />
          </div>
        </div>
        <Button type="submit" size="sm" loading={saving}>{t('account.updatePassword')}</Button>
      </form>
    </section>
  );
}

/* ── Addresses ─────────────────────────────────────────── */
function AddressSection() {
  const { t } = useT();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading,   setLoading]   = useState(true);
  const [editing,   setEditing]   = useState<Address | null>(null);
  const [showForm,  setShowForm]  = useState(false);

  async function load() {
    const token = auth.getToken();
    if (!token) return;
    try {
      const res = await addressApi.list(token);
      setAddresses(res.data);
    } catch { toast.error(t('address.loadFailed')); }
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  async function remove(id: number) {
    if (!confirm(t('address.confirmDelete'))) return;
    const token = auth.getToken();
    if (!token) return;
    try {
      await addressApi.remove(token, id);
      toast.success(t('address.deleted'));
      load();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : t('address.deleteFailed'));
    }
  }

  async function setDefault(addr: Address) {
    const token = auth.getToken();
    if (!token || addr.isDefault) return;
    try {
      await addressApi.update(token, addr.id, { isDefault: true });
      toast.success(t('address.defaultUpdated'));
      load();
    } catch {
      toast.error(t('address.setDefaultFailed'));
    }
  }

  return (
    <section className="rounded-2xl border border-border bg-surface p-6">
      <div className="flex items-center justify-between mb-5">
        <h2 className="font-serif text-xl font-semibold text-text flex items-center gap-2">
          <MapPin size={18} /> Addresses
        </h2>
        {!showForm && (
          <Button size="sm" variant="secondary" onClick={() => { setEditing(null); setShowForm(true); }}>
            <Plus size={14} /> Add address
          </Button>
        )}
      </div>

      {showForm && (
        <AddressForm
          address={editing ?? undefined}
          onSaved={() => { setShowForm(false); setEditing(null); load(); }}
          onCancel={() => { setShowForm(false); setEditing(null); }}
        />
      )}

      {loading ? (
        <p className="text-sm text-text-muted">Loading…</p>
      ) : addresses.length === 0 ? (
        !showForm && <p className="text-sm text-text-muted">{t('address.none')}</p>
      ) : (
        <div className="space-y-3 mt-4">
          {addresses.map((a) => (
            <div key={a.id} className="flex items-start justify-between gap-4 p-4 rounded-xl border border-border">
              <div className="text-sm min-w-0">
                <div className="flex items-center gap-2 mb-0.5">
                  <span className="font-medium text-text">{a.receiverName}</span>
                  <Badge variant="default">{a.addressType}</Badge>
                  {a.isDefault && <Badge variant="success">{t('address.default')}</Badge>}
                </div>
                <p className="text-text-muted">{a.receiverPhone}</p>
                <p className="text-text-muted">{a.addressLine}{a.addressLine2 ? `, ${a.addressLine2}` : ''}, {a.ward}, {a.district}</p>
                <p className="text-text-muted">{a.city}, {a.country}{a.postalCode ? ` ${a.postalCode}` : ''}</p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {!a.isDefault && (
                  <button onClick={() => setDefault(a)} className="p-1.5 text-text-faint hover:text-accent transition-colors" title={t('address.setDefault')}><Star size={15} /></button>
                )}
                <button onClick={() => { setEditing(a); setShowForm(true); }} className="p-1.5 text-text-faint hover:text-brand transition-colors" title={t('common.edit')}><Pencil size={15} /></button>
                <button onClick={() => remove(a.id)} className="p-1.5 text-text-faint hover:text-error transition-colors" title={t('common.delete')}><Trash2 size={15} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function AddressForm({ address, onSaved, onCancel }: { address?: Address; onSaved: () => void; onCancel: () => void }) {
  const { t } = useT();
  const isEdit = !!address;
  const [form, setForm] = useState({
    receiverName:  address?.receiverName ?? '',
    receiverPhone: address?.receiverPhone ?? '',
    addressLine:   address?.addressLine ?? '',
    addressLine2:  address?.addressLine2 ?? '',
    ward:          address?.ward ?? '',
    district:      address?.district ?? '',
    city:          address?.city ?? '',
    // M-13: mã địa giới GHN — thứ thực sự dùng để tính phí.
    ghnProvinceId: address?.ghnProvinceId ?? null,
    ghnDistrictId: address?.ghnDistrictId ?? null,
    ghnWardCode:   address?.ghnWardCode ?? null,
    country:       address?.country ?? 'Vietnam',
    postalCode:    address?.postalCode ?? '',
    addressType:   (address?.addressType ?? 'home') as AddressType,
    isDefault:     address?.isDefault ?? false,
  });
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const token = auth.getToken();
    if (!token) return;
    setSaving(true);
    const body = {
      ...form,
      addressLine2: form.addressLine2 || null,
      postalCode:   form.postalCode || null,
    };
    try {
      if (isEdit) await addressApi.update(token, address.id, body);
      else        await addressApi.create(token, body);
      toast.success(isEdit ? t('address.updated') : t('address.added'));
      onSaved();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : t('address.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  function set<K extends keyof typeof form>(key: K, val: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: val }));
  }

  return (
    <form onSubmit={save} className="mb-4 p-5 rounded-xl border border-brand-lighter bg-brand-faint space-y-4">
      <h3 className="font-medium text-text">{isEdit ? t('address.editTitle') : t('address.newTitle')}</h3>
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <Label>{t('address.receiver')} *</Label>
          <Input required value={form.receiverName} onChange={(e) => set('receiverName', e.target.value)} placeholder={t('placeholder.fullName')} />
        </div>
        <div>
          <Label>{t('address.phone')} *</Label>
          <Input required value={form.receiverPhone} onChange={(e) => set('receiverPhone', e.target.value)} placeholder="0901234567" />
        </div>
        <div className="sm:col-span-2">
          <Label>{t('address.line')} *</Label>
          <Input required value={form.addressLine} onChange={(e) => set('addressLine', e.target.value)} placeholder={t('placeholder.addressLine')} />
        </div>
        <div className="sm:col-span-2">
          <Label>{t('address.line2')}</Label>
          <Input value={form.addressLine2} onChange={(e) => set('addressLine2', e.target.value)} placeholder={t('address.line2Hint')} />
        </div>
        <div className="sm:col-span-2">
          <Label>{t('address.province')} / {t('address.district')} / {t('address.ward')} *</Label>
          <VietnamAddressSelect
            value={{
              provinceId: form.ghnProvinceId,
              districtId: form.ghnDistrictId,
              wardCode: form.ghnWardCode,
              provinceName: form.city,
              districtName: form.district,
              wardName: form.ward,
            }}
            onChange={(next: VietnamAddressValue) => setForm((f) => ({
              ...f,
              ghnProvinceId: next.provinceId,
              ghnDistrictId: next.districtId,
              ghnWardCode: next.wardCode,
              // Lưu tên hiển thị để in vận đơn và hiện trong sổ địa chỉ.
              city: next.provinceName,
              district: next.districtName,
              ward: next.wardName,
            }))}
          />
          <div>
            <Label>{t('address.postalCode')}</Label>
            <Input value={form.postalCode} onChange={(e) => set('postalCode', e.target.value)} placeholder="700000" />
          </div>
          <div>
            <Label>{t('address.type')}</Label>
            <select value={form.addressType} onChange={(e) => set('addressType', e.target.value as any)} className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text">
              <option value="home">{t('address.home')}</option>
              <option value="work">{t('address.work')}</option>
              <option value="other">{t('address.other')}</option>
            </select>
          </div>
        </div>
      </div>
      <label className="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" checked={form.isDefault} onChange={(e) => set('isDefault', e.target.checked)} className="w-4 h-4 accent-brand" />
        <span className="text-sm text-text">{t('address.setDefault')}</span>
      </label>
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={saving}>{isEdit ? t('address.saveCta') : t('address.add')}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>{t('common.cancel')}</Button>
      </div>
    </form>
  );
}
