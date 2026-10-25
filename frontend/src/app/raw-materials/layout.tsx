import AppShell from "@/components/layout/AppShell";

export default function RawMaterialsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AppShell>{children}</AppShell>;
}
