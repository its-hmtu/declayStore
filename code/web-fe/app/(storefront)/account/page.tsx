import { redirect } from 'next/navigation';

export const metadata = { title: 'Tài khoản của tôi' };

export default function AccountPage() {
  redirect('/account/profile');
}
