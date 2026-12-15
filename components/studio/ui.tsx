// Small shadcn-based pieces shared by the Creative Studio, Competitors and CEO Creative screens.
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { cn } from "cn";

/** A message on the page: a problem, or something that is not set up yet. */
export function Note({ children, tone = "plain", className }: { children: React.ReactNode; tone?: "plain" | "problem"; className?: string }) {
  return (
    <Card size="sm" role={tone === "problem" ? "alert" : "status"} className={cn("mt-3", tone === "problem" && "ring-destructive/30", className)}>
      <CardContent className={tone === "problem" ? "text-destructive" : undefined}>{children}</CardContent>
    </Card>
  );
}

/** One headline number. */
export function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription className="text-xs uppercase tracking-wide">{label}</CardDescription>
        <CardTitle className="text-2xl font-semibold tabular-nums">{value}</CardTitle>
      </CardHeader>
      {sub ? <CardContent className="text-xs text-muted-foreground">{sub}</CardContent> : null}
    </Card>
  );
}

/** A labelled form control. `id` must be the id of the control inside. */
export function Field({ id, label, children, className }: { id: string; label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

/** A section heading on a page. */
export function SectionTitle({ children, className }: { children: React.ReactNode; className?: string }) {
  return <h2 className={cn("mt-8 font-heading text-base font-medium", className)}>{children}</h2>;
}

/** A row of quick picks. With `value`, the pick in use is filled in (one of a set); without it, each press just runs `onPick`. */
export function Chips({ label, options, value, onPick, disabled, className }: { label: string; options: readonly { key: string; label: string }[]; value?: string; onPick: (key: string) => void; disabled?: boolean; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cn("flex flex-wrap gap-1.5", className)}>
      {options.map((o) => {
        const on = value !== undefined && o.key === value;
        return (
          <button
            key={o.key}
            type="button"
            disabled={disabled}
            aria-pressed={value === undefined ? undefined : on}
            onClick={() => onPick(o.key)}
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
              on ? "border-foreground bg-foreground text-background" : "border-border bg-background hover:bg-accent hover:text-accent-foreground",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
