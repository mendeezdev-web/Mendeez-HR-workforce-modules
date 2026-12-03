import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LoginButton } from "@/components/login-button";
import { canSignIn, homeFor } from "@/lib/access";
import { readSession, SESSION_COOKIE } from "@/lib/auth";
import { requestCode, verifyCode } from "@/lib/actions/login";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const MESSAGES: Record<string, string> = {
  email: "Enter a valid email address.",
  access: "This email does not have access. Ask the owner to add it on Access.",
  code: "That code is wrong, expired, or from an older email. Use the code in the newest email, or send a new one.",
  rate: "Too many codes were requested. Wait a few minutes, then try again.",
  config: "Email sign-in is not set up yet. The owner needs to add the Supabase keys.",
  send: "The code could not be sent. Try again in a minute.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ e?: string; step?: string; email?: string }>;
}) {
  const q = await searchParams;

  // Already signed in and still allowed: go to the landing page instead of showing the form again.
  const jar = await cookies();
  const session = readSession(jar.get(SESSION_COOKIE)?.value);
  if (session && (await canSignIn(session))) redirect(homeFor(session));

  const error = q.e ? MESSAGES[q.e] || MESSAGES.send : "";
  const email = (q.email || "").slice(0, 254);
  const askCode = q.step === "code" && email.length > 0;

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/40 p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <img src="/brand/logo.png" alt="Mendeez" className="h-5 w-auto" />
          <CardTitle className="font-heading text-2xl tracking-tight">Sign in</CardTitle>
          <CardDescription>
            {askCode ? `Enter the 6-digit code we sent to ${email}.` : "We email you a 6-digit code. No password."}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          {askCode ? (
            <>
              <form action={verifyCode} className="grid gap-4">
                <input type="hidden" name="email" value={email} />
                <div className="grid gap-2">
                  <Label htmlFor="code">Code</Label>
                  <Input
                    id="code"
                    name="code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    required
                    placeholder="123456"
                    className="text-center text-lg tracking-[0.4em]"
                  />
                </div>
                <LoginButton label="Sign in" />
              </form>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                <form action={requestCode}>
                  <input type="hidden" name="email" value={email} />
                  <button type="submit" className="underline">
                    Send a new code
                  </button>
                </form>
                <Link href="/login" className="underline">
                  Use a different email
                </Link>
              </div>
              <p className="text-xs text-muted-foreground">Did not get it? Check spam. The code expires shortly.</p>
            </>
          ) : (
            <form action={requestCode} className="grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="email">Email</Label>
                <Input id="email" name="email" type="email" required autoComplete="username" />
              </div>
              <LoginButton label="Send sign-in code" />
            </form>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
