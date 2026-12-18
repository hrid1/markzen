import { Suspense } from 'react';
import { Markzen } from '../components/markzen';

export default function Home() {
  return (
    <Suspense fallback={<main className="loading">Loading Markzen…</main>}>
      <Markzen />
    </Suspense>
  );
}
