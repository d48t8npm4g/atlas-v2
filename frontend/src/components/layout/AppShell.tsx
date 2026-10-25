import Sidebar from "@/components/layout/Sidebar";
import Topbar from "@/components/layout/Topbar";

export default function AppShell({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main className="flex h-screen overflow-hidden bg-zinc-950">
      <Sidebar />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <Topbar />

        <section className="min-h-0 min-w-0 flex-1 overflow-auto p-8">
          {children}
        </section>
      </div>
    </main>
  );
}
