import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#09090B] px-6 py-12 text-center text-white">
      <section
        aria-labelledby="not-found-title"
        className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-900/70 p-8 shadow-2xl"
      >
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-blue-400">
          Atlas Factory OS
        </p>
        <h1 id="not-found-title" className="mt-4 text-2xl font-semibold">
          Page not found
        </h1>
        <p className="mt-3 text-sm leading-6 text-zinc-400">
          This address does not match an Atlas page. Return to the dashboard and
          choose a section from the navigation.
        </p>
        <Link
          className="mt-6 inline-flex rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
          href="/dashboard"
        >
          Go to dashboard
        </Link>
      </section>
    </main>
  );
}
