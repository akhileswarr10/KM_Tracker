import { ChangePasswordForm } from "./change-password-form";

export default function ChangePasswordPage() {
  return (
    <main className="min-h-screen bg-chalk px-4 py-8 sm:px-6 sm:py-12">
      <div className="w-full max-w-[420px] rounded-panel border border-rule bg-sheet p-5 sm:p-6">
        <ChangePasswordForm />
      </div>
    </main>
  );
}
