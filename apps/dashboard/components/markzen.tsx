'use client';

import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import {
  ArrowUpRight,
  Crosshair,
  Layers3,
  MessageSquareText,
} from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Account } from './account';
import { client } from './client';
import { Workbench } from './workbench';

function Home() {
  const params = useSearchParams();
  const me = useQuery({
    queryKey: ['profile'],
    queryFn: async () => {
      const reply = await client.GET('/api/v1/auth/me');
      if (reply.response.status === 401) return null;
      if (!reply.data) throw new Error('Markzen could not reach the API.');
      return reply.data;
    },
    retry: false,
  });
  if (me.isPending) return <main className="loading">Loading Markzen…</main>;
  if (me.isError)
    return (
      <main className="loading">
        <h1>Markzen is unavailable</h1>
        <p>{me.error.message}</p>
        <button onClick={() => void me.refetch()}>Try again</button>
      </main>
    );
  const action = params.get('action') ?? '';
  const token = params.get('token') ?? '';
  if (me.data && !['verify', 'reset', 'extension'].includes(action)) {
    return (
      <Workbench
        profile={me.data}
        invitation={action === 'invite' ? token : ''}
      />
    );
  }
  return (
    <main className="landing">
      <header className="landing-header">
        <a className="brand" href="/">
          <Crosshair aria-hidden /> Markzen
        </a>
        <a href="#account">
          Get started <ArrowUpRight size={16} aria-hidden />
        </a>
      </header>
      <div className="landing-grid">
        <section className="intro">
          <h1>
            Website feedback,
            <br />
            in the right place.
          </h1>
          <p>
            Mark the exact element, give your team the context, and track the
            task through to done.
          </p>
          <div className="feature-strip">
            <span>
              <Crosshair aria-hidden /> Visual feedback
            </span>
            <span>
              <Layers3 aria-hidden /> Project boards
            </span>
            <span>
              <MessageSquareText aria-hidden /> Client comments
            </span>
          </div>
        </section>
        <Account action={action} token={token} signedIn={Boolean(me.data)} />
      </div>
    </main>
  );
}

export function Markzen() {
  useEffect(() => {
    if (localStorage.getItem('markzen-theme') === 'light')
      document.documentElement.dataset.theme = 'light';
  }, []);
  const [query] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 4000, retry: false } },
      }),
  );
  return (
    <QueryClientProvider client={query}>
      <Home />
    </QueryClientProvider>
  );
}
