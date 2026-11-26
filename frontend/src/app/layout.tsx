import type { Metadata } from "next";
import ProtectedRoutes from "@/components/auth/ProtectedRoutes";
import "./globals.css";

export const metadata: Metadata = {
  title: "Atlas Factory OS",
  description: "AI Powered Factory Operating System",
  robots: {
    index: false,
    follow: false,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <ProtectedRoutes>{children}</ProtectedRoutes>
      </body>
    </html>
  );
}
