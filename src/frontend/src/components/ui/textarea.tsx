import * as React from "react";
import { cn } from "cn";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full rounded-lg border border-input bg-control px-2.5 py-2 text-base caret-primary transition-colors placeholder:text-muted-foreground enabled:hover:border-control-hover focus-visible:focus-ring disabled:cursor-not-allowed disabled:border-border disabled:bg-disabled disabled:text-disabled-foreground disabled:placeholder:text-disabled-foreground aria-invalid:border-destructive aria-invalid:hover:border-destructive md:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
