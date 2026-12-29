import { PRODUCT_CHECKS } from "@/lib/constants";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

/** The three things the approver says yes to before a product goes on the website. */
export function ProductChecks() {
  return Object.entries(PRODUCT_CHECKS).map(([id, text]) => (
    <Label key={id} className="items-start leading-normal font-normal">
      <Checkbox name={`check-${id}`} value="yes" className="mt-0.5" />
      <span>{text}.</span>
    </Label>
  ));
}
