interface SearchBarProps {
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
}

export default function SearchBar({
  placeholder = "Search raw materials...",
  value,
  onChange,
}: SearchBarProps) {
  const handleClear = () => {
    onChange("");
  };

  return (
    <div className="mb-6">
      <div className="relative">
        {/* Search Icon */}
        <div className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-zinc-500">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            className="h-5 w-5"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-4-4" />
          </svg>
        </div>

        {/* Input */}
        <input
          type="search"
          value={value}
          maxLength={100}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          aria-label="Search raw materials"
          autoComplete="off"
          className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-12 py-3.5 pr-12 text-sm text-white outline-none transition placeholder:text-zinc-500 hover:border-zinc-600 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
        />

        {/* Clear Button */}
        {value.length > 0 && (
          <button
            type="button"
            onClick={handleClear}
            aria-label="Clear search"
            title="Clear search"
            className="absolute right-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="h-4 w-4"
              aria-hidden="true"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        )}
      </div>

      {/* Search context */}
      {value.trim().length > 0 && (
        <div className="mt-2 px-1 text-xs text-zinc-600">
          Searching for{" "}
          <span className="font-medium text-zinc-400">
            {`"${value.trim()}"`}
          </span>
        </div>
      )}
    </div>
  );
}
