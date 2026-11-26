type LoadingStateProps = {
  label: string;
};

export default function LoadingState({ label }: LoadingStateProps) {
  return (
    <main
      aria-busy="true"
      aria-live="polite"
      className="flex min-h-screen items-center justify-center bg-[#09090B] px-6 text-white"
      role="status"
    >
      <div className="flex items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 px-5 py-4 shadow-xl">
        <svg
          aria-hidden="true"
          className="h-5 w-5 animate-spin text-blue-400"
          fill="none"
          viewBox="0 0 24 24"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="9"
            stroke="currentColor"
            strokeWidth="3"
          />
          <path
            className="opacity-90"
            d="M21 12a9 9 0 0 0-9-9"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="3"
          />
        </svg>
        <span className="text-sm text-zinc-300">{label}</span>
      </div>
    </main>
  );
}
