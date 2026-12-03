"use client";

import { useFormStatus } from "react-dom";
import { LoaderCircle, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";

export function LoginButton({ label = "Sign in" }: { label?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full" disabled={pending}>
      {pending ? <LoaderCircle className="animate-spin" /> : <LogIn />}
      {pending ? "Please wait" : label}
    </Button>
  );
}
