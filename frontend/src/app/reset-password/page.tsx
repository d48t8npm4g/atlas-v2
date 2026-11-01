import { Suspense } from "react";
import ResetPasswordForm from "./ResetPasswordForm";

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#09090B] text-sm text-zinc-400">
          Loading password reset…
        </main>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
