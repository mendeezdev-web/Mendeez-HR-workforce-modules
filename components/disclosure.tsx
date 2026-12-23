// A part of a page that opens on request: the shadcn Accordion with one item. What is inside is always in the page,
// open or not, so the fields of a form that sits in a closed part are still sent with it.
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { cn } from "cn";

export function Disclosure({
  summary,
  defaultOpen = false,
  className,
  triggerClassName,
  contentClassName,
  id,
  children,
}: {
  /** The line that is always shown and opens the part. No links or buttons in it: it is a button itself. */
  summary: React.ReactNode;
  /** Open at first. Where this follows the address, give the Disclosure a `key` that changes with it. */
  defaultOpen?: boolean;
  className?: string;
  triggerClassName?: string;
  contentClassName?: string;
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <Accordion id={id} defaultValue={defaultOpen ? ["open"] : []} className={className}>
      <AccordionItem value="open">
        <AccordionTrigger className={cn("gap-2", triggerClassName)}>{summary}</AccordionTrigger>
        <AccordionContent keepMounted className={contentClassName}>
          {children}
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
