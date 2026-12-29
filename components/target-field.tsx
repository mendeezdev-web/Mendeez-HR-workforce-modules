import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { FieldDef } from "@/lib/types";
import { fieldName } from "@/lib/ecom-targets-form";

/** One field of the e-com targets. `disabled` shows it to someone who may look but not change it; it is then not sent. */
export function TargetField({ field, value, disabled = false }: { field: FieldDef; value: string; disabled?: boolean }) {
  const name = fieldName(field);
  if (field.kind === "check") {
    return (
      <Label className="leading-normal font-normal sm:col-span-2 xl:col-span-3">
        {/* key: the box keeps its own state, so it is drawn again when the saved value changes */}
        <Checkbox key={value} name={name} defaultChecked={value === "on"} disabled={disabled} />
        {field.label}
      </Label>
    );
  }
  return (
    <Label className="grid content-start gap-1 leading-normal font-normal">
      {field.label}
      <Input
        name={name}
        defaultValue={value}
        inputMode={field.kind === "text" ? "text" : "decimal"}
        required={field.kind !== "text" && !field.optional}
        disabled={disabled}
      />
      {field.hint ? <span className="text-xs text-muted-foreground">{field.hint}</span> : null}
    </Label>
  );
}
