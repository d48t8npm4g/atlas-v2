"use client";

type AppErrorProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

export default function AppError({ error, reset }: AppErrorProps) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-950 px-6 py-12 text-zinc-100">
      <section
        aria-labelledby="app-error-title"
        className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-900/70 p-8 text-center shadow-2xl"
        role="alert"
      >
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-400">
          Atlas Factory OS
        </p>
        <h1 id="app-error-title" className="mt-4 text-2xl font-semibold">
          This page ran into a problem
        </h1>
        <p className="mt-3 text-sm leading-6 text-zinc-400">
          The page could not finish loading. You can try loading it again.
        </p>
        {error.digest && (
          <p className="mt-4 text-xs text-zinc-600">
            Reference: {error.digest.slice(0, 24)}
          </p>
        )}
        <button
          className="mt-6 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
          onClick={reset}
          type="button"
        >
          Try again
        </button>
      </section>
    </main>
  );
}
