"use client";

import { useFormStatus } from "react-dom";
import { LoaderCircle, LogIn } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";

export function LoginButton({ label = "Sign in", className }: { label?: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className={cn("h-10 w-full text-sm", className)} disabled={pending}>
      {pending ? <LoaderCircle className="animate-spin" /> : <LogIn />}
      {pending ? "Please wait" : label}
    </Button>
  );
}
