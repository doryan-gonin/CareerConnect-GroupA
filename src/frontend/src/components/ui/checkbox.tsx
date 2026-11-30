import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";
import { cn } from "cn";
import { CheckIcon, MinusIcon } from "lucide-react";

function Checkbox({ className, ...props }: CheckboxPrimitive.Root.Props) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "peer relative flex size-4 shrink-0 items-center justify-center rounded-[5px] border border-input bg-control transition-colors after:absolute after:-inset-x-3 after:-inset-y-2 hover:border-control-hover focus-visible:focus-ring group-has-[>[data-slot=field]]/field-label:focus-visible:outline-none data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground data-indeterminate:border-primary data-indeterminate:bg-secondary data-indeterminate:text-primary data-disabled:cursor-not-allowed data-disabled:border-border data-disabled:bg-disabled data-disabled:text-disabled-foreground aria-invalid:border-destructive",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="group/check-indicator grid place-content-center text-current [&>svg]:size-3.5"
      >
        <CheckIcon className="group-data-indeterminate/check-indicator:hidden" />
        <MinusIcon className="hidden group-data-indeterminate/check-indicator:block" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
