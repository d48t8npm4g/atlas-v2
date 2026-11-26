"use client";

import Link from "next/link";

export default function Error({ reset }: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="flex min-h-[65vh] items-center justify-center px-6 py-12 text-center text-white">
      <section
        aria-labelledby="page-error-title"
        className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-900/70 p-8 shadow-2xl"
      >
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-blue-400">
          Atlas Factory OS
        </p>
        <h1 id="page-error-title" className="mt-4 text-2xl font-semibold">
          This section couldn’t be loaded
        </h1>
        <p className="mt-3 text-sm leading-6 text-zinc-400" role="alert">
          Something went wrong while opening this page. Try loading it again,
          or return to the dashboard.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button
            className="rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
            onClick={reset}
            type="button"
          >
            Try again
          </button>
          <Link
            className="rounded-xl border border-zinc-700 px-5 py-3 text-sm font-semibold text-zinc-200 transition hover:border-zinc-500 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-400"
            href="/dashboard"
          >
            Go to dashboard
          </Link>
        </div>
      </section>
    </main>
  );
}
