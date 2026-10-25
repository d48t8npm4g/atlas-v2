import AppShell from "@/components/layout/AppShell";

export default function QualityLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AppShell>{children}</AppShell>;
}
