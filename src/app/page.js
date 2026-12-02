'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { homeFor } from '@/lib/format';

export default function Home() {
  const router = useRouter();
  useEffect(() => {
    api('/auth/me')
      .then((d) => router.replace(homeFor(d.user.role)))
      .catch(() => router.replace('/login'));
  }, [router]);
  return (
    <div className="center-screen" role="status">
      Loading…
    </div>
  );
}
