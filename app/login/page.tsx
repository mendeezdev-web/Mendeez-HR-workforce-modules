import { CODE_STEP_COOKIE, LOGIN_MESSAGES, SESSION_COOKIE } from "@/lib/constants";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { ArrowLeft, CircleExclamationPoint } from "lucide-react";
import { cn } from "cn";
import { LoginButton, ResendButton } from "@/components/login-button";
import { LoginNotices } from "@/components/login-notices";
import { canSignIn, homeFor } from "@/lib/access";
import { getConfig } from "@/lib/config";
import { openShortOwner, readSession } from "@/lib/services/auth";
import { frontDoorOpen } from "@/lib/services/cf-access";
import { loginNotices } from "@/lib/services/notices";
import { requestCode, signInWithMobile, signInWithPassword, verifyCode } from "@/lib/actions/login";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/password-input";
import { Label } from "@/components/ui/label";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ e?: string; step?: string; mode?: string }>;
}) {
  const q = await searchParams;

  // Already signed in and still allowed: go to the landing page instead of showing the form again.
  const jar = await cookies();
  const session = readSession(jar.get(SESSION_COOKIE)?.value);
  // Not when the front door is closed to this request: the landing page would send it straight back here.
  if (session && (await frontDoorOpen(headers)) && (await canSignIn(session))) redirect(homeFor(session));

  const error = q.e ? LOGIN_MESSAGES[q.e] || LOGIN_MESSAGES.send : "";
  // Who the code was sent to, from the cookie "Send code" set. The email is never in the address.
  const step = q.step === "code" ? openShortOwner(jar.get(CODE_STEP_COOKIE)?.value, "code-step") : null;
  const askCode = step !== null;
  const email = step?.email ?? "";
  // Changes with every code that is sent, and stays the same after a wrong code. It tells "Resend code" when to
  // start its wait again.
  const sent = step?.value ?? "";
  // Only while BLOCK_ADMIN_PASSWORD=false: the way in for a day the emailed codes do not arrive.
  const passwordForm = !getConfig().blockHeadOfficePassword;
  // Staff sign in with their mobile number and password (Users > Staff logins); everyone else by email.
  // The mobile form is switched off for now (the server still takes it for staff logins). To bring it back:
  // const mobile = q.mode === "mobile" && !askCode;
  const mobile: boolean = false;
  const notices = await loginNotices();

  return (
    <main className="grid min-h-svh bg-background lg:grid-cols-2">
      {/* Brand panel: desktop only. The logo and mark are inverted to white on black. */}
      <aside className="relative hidden overflow-hidden bg-black text-white lg:flex lg:flex-col lg:justify-between lg:gap-10 lg:p-12">
        <img src="/brand/logo.png" alt="Mendeez" className="w-56 max-w-none invert" />

        <div className="max-w-md">
          <img src="/brand/mark.png" alt="" aria-hidden className="mb-10 h-14 w-auto invert" />
          <h2 className="font-heading text-3xl leading-tight font-semibold tracking-tight">
            Live retail, in one place.
          </h2>
          <p className="mt-4 text-base leading-relaxed text-white/60">
            Outlets, e-commerce, finance, production and planning, all working from the same live numbers.
          </p>
          <LoginNotices notices={notices} dark className="mt-10" />
        </div>

        <p className="text-xs text-white/40">Access is by invitation only.</p>
      </aside>

      {/* Form panel */}
      <section className="flex min-h-svh flex-col justify-center px-6 py-12 sm:px-10">
        <div className="mx-auto w-full max-w-sm">
          <img src="/brand/logo.png" alt="Mendeez" className="mb-10 w-44 max-w-none lg:hidden dark:invert" />

          {/* Email / Mobile number tabs: off for now.
          {!askCode ? (
            <div className="mb-8 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm" role="tablist" aria-label="Sign in with">
              <Link
                href="/login"
                role="tab"
                aria-selected={!mobile}
                className={cn("rounded-md px-3 py-1.5 text-center font-medium", !mobile ? "bg-background shadow-sm" : "text-muted-foreground")}
              >
                Email
              </Link>
              <Link
                href="/login?mode=mobile"
                role="tab"
                aria-selected={mobile}
                className={cn("rounded-md px-3 py-1.5 text-center font-medium", mobile ? "bg-background shadow-sm" : "text-muted-foreground")}
              >
                Mobile number
              </Link>
            </div>
          ) : null}
          */}

          {mobile ? null : (
          <>
          {/* Step indicator: two segments, filled up to the current step. */}
          <div className="mb-8 flex gap-1.5" aria-hidden>
            <span className="h-1 flex-1 rounded-full bg-foreground" />
            <span className={cn("h-1 flex-1 rounded-full", askCode ? "bg-foreground" : "bg-border")} />
          </div>

          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {askCode ? "Step 2 of 2" : "Step 1 of 2"}
          </p>
          </>
          )}
          <h1 className="font-heading mt-2 text-2xl font-semibold tracking-tight text-foreground">
            {askCode ? "Check your email" : mobile ? "Staff sign-in" : "Sign in to Mendeez"}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {mobile ? (
              "Use the mobile number HR has on record and the password you were given."
            ) : askCode ? (
              <>
                We sent a 6-digit code to <span className="font-medium break-all text-foreground">{email}</span>.
              </>
            ) : (
              "Enter your email and we will send you a one-time code. There is no password to remember."
            )}
          </p>

          {error ? (
            <div
              role="alert"
              className="mt-6 flex items-start gap-2.5 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-sm text-destructive"
            >
              <CircleExclamationPoint className="mt-0.5 size-4 shrink-0" aria-hidden />
              <p>{error}</p>
            </div>
          ) : null}

          <div className="mt-8">
            {mobile ? (
              <form action={signInWithMobile} className="grid gap-5">
                <div className="grid gap-2">
                  <Label htmlFor="mobile">Mobile number</Label>
                  <Input
                    id="mobile"
                    name="mobile"
                    type="tel"
                    inputMode="tel"
                    required
                    autoFocus
                    autoComplete="username"
                    placeholder="03XX XXXXXXX"
                    className="h-11 text-base md:text-sm"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="mobile-password">Password</Label>
                  <PasswordInput id="mobile-password" name="password" required autoComplete="current-password" className="h-11 text-base md:text-sm" />
                </div>
                <LoginButton label="Sign in" className="h-11" />
                <p className="rounded-lg bg-muted/60 p-3 text-xs leading-relaxed text-muted-foreground">
                  Forgot your password? Ask HR or the person who added you to set a new one.
                </p>
              </form>
            ) : askCode ? (
              <div className="grid gap-6">
                <form action={verifyCode} className="grid gap-5">
                  <input type="hidden" name="email" value={email} />
                  <input type="hidden" name="sent" value={sent} />
                  <div className="grid gap-2">
                    <Label htmlFor="code">6-digit code</Label>
                    <Input
                      id="code"
                      name="code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      autoFocus
                      required
                      placeholder="000000"
                      spellCheck={false}
                      className="h-12 text-center text-xl font-medium tracking-[0.5em] tabular-nums"
                    />
                  </div>
                  <LoginButton label="Sign in" className="h-11" />
                </form>

                <div className="flex items-center justify-between gap-3 text-sm">
                  <form action={requestCode}>
                    <input type="hidden" name="email" value={email} />
                    <input type="hidden" name="resend" value="1" />
                    <ResendButton sent={sent} />
                  </form>
                  <Link
                    href="/login"
                    className="inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <ArrowLeft className="size-3.5" aria-hidden />
                    Different email
                  </Link>
                </div>

                <p className="rounded-lg bg-muted/60 p-3 text-xs leading-relaxed text-muted-foreground">
                  Did not get it? Check your spam or promotions folder. The code expires after a short time, so use the
                  newest one.
                </p>
              </div>
            ) : (
              <form action={requestCode} className="grid gap-5">
                <div className="grid gap-2">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    required
                    autoFocus
                    autoComplete="email"
                    spellCheck={false}
                    placeholder="you@company.com"
                    className="h-11 text-base md:text-sm"
                  />
                </div>
                <LoginButton label="Send sign-in code" className="h-11" />
              </form>
            )}
            {passwordForm && !askCode && !mobile ? (
              <form action={signInWithPassword} className="mt-8 grid gap-5 border-t pt-8">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Or sign in with a password</p>
                <div className="grid gap-2">
                  <Label htmlFor="pw-email">Email</Label>
                  <Input id="pw-email" name="email" type="email" required autoComplete="username" spellCheck={false} className="h-11 text-base md:text-sm" />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="pw-password">Password</Label>
                  <PasswordInput id="pw-password" name="password" required autoComplete="current-password" className="h-11 text-base md:text-sm" />
                </div>
                <LoginButton label="Sign in with password" className="h-11" />
              </form>
            ) : null}
          </div>

          <p className="mt-10 text-xs leading-relaxed text-muted-foreground">
            Only people who have been added can sign in. If you need access, ask the owner to add your email.
          </p>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            To keep the system secure it records each sign-in and each page you open, with your IP address and browser, and page speed is
            measured by Vercel. Sign-in and page-visit records are deleted after 90 days.
          </p>

          <LoginNotices notices={notices} className="mt-10 lg:hidden" />
        </div>
      </section>
    </main>
  );
}
