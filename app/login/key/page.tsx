import Link from "next/link";
import { LoginKey } from "@/components/login-key";

export const dynamic = "force-dynamic";

// The second step for the highest logins: the code was right, now the phone's fingerprint or Face ID. The session starts
// only after the key answers (lib/actions/login.ts loginKeyFinishAction).
export default function LoginKeyPage() {
  return (
    <main className="mx-auto grid min-h-svh w-full max-w-sm content-center gap-4 px-6 py-12">
      <h1 className="text-xl font-semibold">One more step</h1>
      <p className="text-sm text-muted-foreground">Use the fingerprint or Face ID of the phone or laptop you added to this login.</p>
      <LoginKey />
      <Link href="/login" className="text-sm underline underline-offset-4">Start again</Link>
    </main>
  );
}
