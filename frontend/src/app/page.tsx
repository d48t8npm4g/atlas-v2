import type { Metadata } from "next";
import { redirect } from "next/navigation";
import LoginForm from "@/components/auth/LoginForm";

export const metadata: Metadata = {
  title: "Sign in | Atlas Factory OS",
  referrer: "no-referrer",
};

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const query = await searchParams;
  if (query.email !== undefined || query.password !== undefined) {
    const cleanQuery = new URLSearchParams();
    if (typeof query.returnTo === "string") {
      cleanQuery.set("returnTo", query.returnTo);
    }
    redirect(cleanQuery.size > 0 ? `/?${cleanQuery.toString()}` : "/");
  }

  return <LoginForm />;
}
