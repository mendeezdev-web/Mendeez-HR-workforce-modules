"use client";

import { browserSupportsWebAuthn, startAuthentication } from "@simplewebauthn/browser";
import { Fingerprint, LoaderCircle } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { loginKeyFinishAction, loginKeyOptionsAction } from "@/lib/actions/login";

export function LoginKey() {
  const [message, setMessage] = useState("");
  const [busy, start] = useTransition();

  function go() {
    start(async () => {
      setMessage("");
      if (!browserSupportsWebAuthn()) return setMessage("This browser cannot use a fingerprint or Face ID key.");
      const r = await loginKeyOptionsAction();
      if (!r.ok) return setMessage("That took too long. Start again from the sign-in page.");
      let response;
      try {
        response = await startAuthentication({ optionsJSON: r.options });
      } catch {
        return setMessage("The fingerprint or Face ID was cancelled or did not match. Try again.");
      }
      const result = await loginKeyFinishAction(response);
      if (result && !result.ok) setMessage("That key is not one added to this login. Try again, or start from the sign-in page.");
    });
  }

  return (
    <div className="grid gap-3">
      <Button type="button" onClick={go} disabled={busy}>
        {busy ? <LoaderCircle className="animate-spin" /> : <Fingerprint />} Use my fingerprint or Face ID
      </Button>
      {message ? <p className="text-sm text-red-700">{message}</p> : null}
    </div>
  );
}
