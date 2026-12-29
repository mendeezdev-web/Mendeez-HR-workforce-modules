import { AD_CONNECT_MESSAGES } from "@/lib/constants";
import { headers } from "next/headers";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Disclosure } from "@/components/disclosure";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { disconnectAdAction, removeSupermetricsKeyAction, saveSupermetricsKeyAction, saveSupermetricsSourceAction } from "@/lib/actions/ad-connect";
import { supermetricsState } from "@/lib/live/supermetrics";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { adConnections, callbackUrl } from "@/lib/live/ad-connect";
import { adChannelViews } from "@/lib/live/ad-channels";
import { money, pkr } from "./ui";

const HOW: Record<string, { where: string; steps: string }> = {
  tiktok: {
    where: "business-api.tiktok.com → Become a Developer → Create App (reporting / ad-account read)",
    steps: "Put the redirect address below in the app, then add its App ID and Secret in Vercel as TIKTOK_APP_ID and TIKTOK_APP_SECRET.",
  },
  google: {
    where: "Google Ads → Tools → API Center for a developer token (Basic access), and console.cloud.google.com → enable the Google Ads API → Credentials → OAuth client ID (Web application)",
    steps: "Put the redirect address below in the OAuth client, then add GOOGLE_ADS_CLIENT_ID, GOOGLE_ADS_CLIENT_SECRET and GOOGLE_ADS_DEVELOPER_TOKEN in Vercel (and GOOGLE_ADS_LOGIN_CUSTOMER_ID if the account sits under a manager account). Connect with a Google login that can see account 133-350-4497.",
  },
  snapchat: {
    where: "business.snapchat.com → Business Details → OAuth Apps → New OAuth App (an organization admin)",
    steps: "Put the redirect address below in the app, then add its Client ID and Client Secret in Vercel as SNAP_CLIENT_ID and SNAP_CLIENT_SECRET.",
  },
};

/** Marketing > Ad accounts: connect TikTok and Snapchat once, then their figures are read live (lib/live/ad-connect.ts). */
export async function ConnectTab({ ok, error }: { ok?: string; error?: string }) {
  const h = await headers();
  const host = h.get("x-forwarded-host") || h.get("host") || "";
  const origin = `${(h.get("x-forwarded-proto") || (host.startsWith("localhost") ? "http" : "https")).split(",")[0]}://${host.split(",")[0]}`;
  const [connections, views, sm] = await Promise.all([adConnections(), adChannelViews(), supermetricsState()]);
  const message = AD_CONNECT_MESSAGES[ok || error || ""];
  return (
    <>
      {message ? (
        <Alert variant={message[0] ? "success" : "error"} className="mt-4">
          <AlertDescription className="text-inherit">{message[1]}</AlertDescription>
        </Alert>
      ) : null}
      <p className="mt-4 text-sm text-muted-foreground">
        Connect each ad account once, directly below or through Supermetrics further down. After that its spend, purchases and ROAS are read live whenever Marketing opens, next to Meta. Keys are stored encrypted and never shown.
      </p>
      <div className="mt-4 grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {connections.map((c) => {
          const view = views.find((v) => v.id === c.id);
          return (
            <Card key={c.id}>
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                  {c.label}
                  {c.connected && !c.broken ? <Badge variant="secondary">Connected</Badge> : c.broken ? <Badge variant="destructive">Connect again</Badge> : <Badge variant="outline">Not connected</Badge>}
                  {view?.live ? <Badge>{view.source === "supermetrics" ? "Live via Supermetrics" : "Live"}</Badge> : null}
                </CardTitle>
                <CardDescription>
                  {c.connected ? `Connected by ${c.by} on ${c.at.slice(0, 10)}.` : c.appReady ? "The app is set up. Press Connect and approve read access." : `Waiting for ${c.missing.join(" and ")} in Vercel.`}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm">
                {view?.live && view.month && view.week ? (
                  <p>
                    {money(view.month.spend)} this month · {money(view.week.spend)} last 7 days · {pkr.format(Math.round(view.month.purchases))} purchases · ROAS{" "}
                    {view.month.spend > 0 ? (view.month.revenue / view.month.spend).toFixed(2) : "0.00"}
                  </p>
                ) : null}
                {view?.refused ? <p className="text-red-700">Not added: {view.refused}</p> : null}
                {view?.liveError ? <p className="text-red-700">The live read failed: {view.liveError}</p> : null}
                <div className="flex flex-wrap items-center gap-2">
                  {c.appReady ? (
                    <a href={`/api/oauth/${c.id}/start`} className={buttonVariants({ size: "sm", variant: c.connected && !c.broken ? "outline" : "default" })}>
                      {c.connected ? "Reconnect" : `Connect ${c.label}`}
                    </a>
                  ) : (
                    <Button size="sm" disabled>Connect {c.label}</Button>
                  )}
                  {c.connected ? (
                    <form action={disconnectAdAction}>
                      <input type="hidden" name="channel" value={c.id} />
                      <Button type="submit" size="sm" variant="ghost">Disconnect</Button>
                    </form>
                  ) : null}
                </div>
                {!c.appReady || !c.connected ? (
                  <Alert className="border-0 bg-muted/50 p-3 text-muted-foreground">
                    <AlertDescription className="text-xs text-inherit">
                      <p><span className="font-medium text-foreground">Set up once:</span> {HOW[c.id].where}. {HOW[c.id].steps}</p>
                      <p className="mt-1.5">Redirect address: <code className="break-all rounded bg-background px-1 py-0.5 text-foreground">{callbackUrl(origin, c.id)}</code></p>
                    </AlertDescription>
                  </Alert>
                ) : null}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            Supermetrics
            {sm.connected && !sm.broken ? <Badge variant="secondary">Key saved</Badge> : sm.broken ? <Badge variant="destructive">Save the key again</Badge> : <Badge variant="outline">No key</Badge>}
          </CardTitle>
          <CardDescription>
            A second way to read TikTok, Snapchat and Google live, for any of them that is not connected directly above. It uses the API key of the company&apos;s Supermetrics account (Supermetrics → Team settings → API keys; the plan must include API access).
            {sm.connected ? ` Saved by ${sm.by} on ${sm.at.slice(0, 10)}.` : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm">
          <div className="flex flex-wrap items-end gap-2">
            <form action={saveSupermetricsKeyAction} className="flex flex-wrap items-end gap-2">
              <div className="grid gap-1.5">
                <Label htmlFor="sm-key">{sm.connected ? "Replace the API key" : "API key"}</Label>
                <Input id="sm-key" name="key" type="password" autoComplete="off" required minLength={20} maxLength={400} placeholder="Paste the key" className="max-w-full w-80 max-w-full" />
              </div>
              <Button type="submit" size="sm">Save key</Button>
            </form>
            {sm.connected ? (
              <form action={removeSupermetricsKeyAction}>
                <Button type="submit" size="sm" variant="ghost">Remove key</Button>
              </form>
            ) : null}
          </div>
          <Card className="rounded-lg bg-muted/40 py-0 ring-0">
            <CardContent className="px-3">
              <Disclosure summary="Query per channel (data source and field IDs)" triggerClassName="py-3" contentClassName="flow-root pb-3">
                <p className="text-xs text-muted-foreground">
                  Copy the IDs from Supermetrics&apos; Query Manager if a channel shows an error. Leave a channel off to skip it. Say which currency the ad account bills in: Supermetrics does not, and the figures are not added until it is stated. A channel connected directly above always uses its direct connection.
                </p>
                <div className="mt-3 grid gap-3">
                  {connections.map((c) => {
                    const src = sm.sources[c.id];
                    return (
                      <form key={c.id} action={saveSupermetricsSourceAction} className="grid gap-2 rounded-md bg-background p-3 sm:grid-cols-[7rem_repeat(6,minmax(0,1fr))_auto] sm:items-end">
                        <input type="hidden" name="channel" value={c.id} />
                        <Label className="leading-normal">
                          {/* key: the box keeps its own state, so it is drawn again when the saved value changes */}
                          <Checkbox key={String(src.on)} name="on" defaultChecked={src.on} /> {c.label}
                        </Label>
                        {(
                          [
                            ["ds_id", "Data source"],
                            ["spend", "Spend field"],
                            ["purchases", "Purchases field"],
                            ["revenue", "Value field"],
                            ["ds_user", "Login (optional)"],
                          ] as const
                        ).map(([k, label]) => (
                          <div key={k} className="grid gap-1">
                            <Label htmlFor={`${c.id}-${k}`} className="text-xs text-muted-foreground">{label}</Label>
                            <Input id={`${c.id}-${k}`} name={k} defaultValue={src[k]} required={k !== "ds_user"} maxLength={k === "ds_user" ? 120 : 80} className="h-8" />
                          </div>
                        ))}
                        <div className="grid gap-1">
                          <Label htmlFor={`${c.id}-currency`} className="text-xs text-muted-foreground">Billed in</Label>
                          <NativeSelect key={src.currency} id={`${c.id}-currency`} name="currency" defaultValue={src.currency} className="h-8">
                            <NativeSelectOption value="">Not stated</NativeSelectOption>
                            <NativeSelectOption value="PKR">PKR</NativeSelectOption>
                            <NativeSelectOption value="USD">USD</NativeSelectOption>
                          </NativeSelect>
                        </div>
                        <Button type="submit" size="sm" variant="outline">Save</Button>
                      </form>
                    );
                  })}
                </div>
              </Disclosure>
            </CardContent>
          </Card>
        </CardContent>
      </Card>
    </>
  );
}
