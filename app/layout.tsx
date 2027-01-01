import { READ_ONLY_NOTE, SESSION_COOKIE } from "@/lib/constants";
import type { Metadata, Viewport } from "next";
import { Arimo } from "next/font/google";
import { cookies, headers } from "next/headers";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { AlertBell } from "@/components/alert-bell";
import { AppSidebar } from "@/components/app-sidebar";
import { SubmitWatcher } from "@/components/form-busy";
import { RouteProgress } from "@/components/loading/route-progress";
import { MobileTabs } from "@/components/mobile-tabs";
import { PageTrack } from "@/components/page-track";
import { ShiftTracker } from "@/components/workforce/shift-tracker";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { canOpen, navFor, person } from "@/lib/access";
import { isSignInAllowed, refreshAccess } from "@/lib/access-store";
import { hasBell } from "@/lib/services/alerts";
import { readSession } from "@/lib/services/auth";
import { frontDoorOpen } from "@/lib/services/cf-access";
import { getConfig } from "@/lib/config";
import { getWfSettings } from "@/lib/live/workforce";
import { isReadOnlyLogin } from "@/lib/session";
import { FrozenBanner } from "@/components/frozen-banner";
import "./globals.css";

const arimo = Arimo({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-arimo",
});

export const metadata: Metadata = {
  title: "Mendeez",
  description: "Live retail",
  // an iPhone opens the Home Screen icon as an app of its own, without Safari's bars
  appleWebApp: { capable: true, title: "Mendeez", statusBarStyle: "default" },
};

// viewportFit "cover" lets the bottom bar sit above an iPhone's home line (it pads itself by the safe area)
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

// The sidebar lives here, not in each page, so it stays mounted while pages change.
// Signed-out visitors (the login page) get no sidebar.
export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const jar = await cookies();
  const session = readSession(jar.get(SESSION_COOKIE)?.value);
  // The sidebar is shown only to a person who is still active. The pages themselves re-check through requireUser.
  let email: string | null = null;
  if (session && (await frontDoorOpen(headers))) {
    await refreshAccess();
    if (isSignInAllowed(session)) email = session;
  }
  // the company's location switch (Workforce > Settings). Off, which it is until HR turns it on, nothing is mounted at all
  const tracking = email
    ? await getWfSettings()
        .then((s) => s.tracking_on)
        .catch(() => false)
    : false;
  return (
    <html lang="en" className={arimo.variable}>
      <body className="min-h-svh bg-background font-sans text-foreground antialiased">
        <TooltipProvider>
          <SidebarProvider>
            {email ? (
              <>
                <AppSidebar email={email} name={person(email)?.name || ""} items={navFor(email)} />
                <SidebarInset data-bell={hasBell(email) || undefined} className="group/inset pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0 print:pb-0">
                  {/* shop logins can look but not save until their module is cut over from the live dashboard */}
                  {isReadOnlyLogin(email) ? (
                    <Alert variant="warning" role="status" className="rounded-none border-0 border-b px-4 py-2 dark:bg-amber-950 dark:text-amber-100">
                      <AlertDescription className="text-inherit">{READ_ONLY_NOTE}</AlertDescription>
                    </Alert>
                  ) : null}
                  {/* a module the live dashboard still owns opens here but does not save (NEW_APP_READONLY_MODULES) */}
                  <FrozenBanner tokens={getConfig().readonlyModules} />
                  {/* over the page's own header, so it stays put while pages change; the header leaves room for it */}
                  {hasBell(email) ? (
                    <div className="relative">
                      <div className="absolute top-2.5 right-3 z-20">
                        <AlertBell email={email} />
                      </div>
                    </div>
                  ) : null}
                  {children}
                </SidebarInset>
                {/* on a phone: the pages everyone uses, one press away, as an app has them */}
                <MobileTabs tasks={canOpen(email, "tasks")} />
              </>
            ) : (
              children
            )}
          </SidebarProvider>
        </TooltipProvider>
        {/* the bar across the top while a page, tab or filter is on its way */}
        <RouteProgress />
        {/* page load times from real visits, reported to Vercel Speed Insights (no personal data) */}
        {/* loading spinner on Search / Find / Filter buttons, which the browser submits itself */}
        <SubmitWatcher />
        {/* the pages a signed-in person opens, for their journey on Users and My profile */}
        {email ? <PageTrack /> : null}
        {/* location during the person's own shift, for those who agreed to it (components/workforce/shift-tracker.tsx) */}
        {tracking ? <ShiftTracker /> : null}
        <SpeedInsights />
        {/* visits and page views, counted by Vercel Analytics (no cookies, no personal data) */}
        <Analytics />
      </body>
    </html>
  );
}
