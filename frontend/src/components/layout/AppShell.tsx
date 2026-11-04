import Sidebar from "@/components/layout/Sidebar";
import Topbar from "@/components/layout/Topbar";

export default function AppShell({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-zinc-950 md:flex-row">
      <a
        className="sr-only z-50 rounded-lg bg-blue-600 px-4 py-3 font-medium text-white focus:fixed focus:left-4 focus:top-4 focus:not-sr-only"
        href="#main-content"
      >
        Skip to main content
      </a>
      <Sidebar />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <Topbar />

        <section
          id="main-content"
          className="min-h-0 min-w-0 flex-1 overflow-auto p-4 sm:p-8"
          tabIndex={-1}
        >
          {children}
        </section>
      </div>
    </main>
  );
}
