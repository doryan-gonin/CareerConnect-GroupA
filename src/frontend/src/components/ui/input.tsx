import * as React from "react";
import { Input as InputPrimitive } from "@base-ui/react/input";
import { cn } from "cn";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "h-8 w-full min-w-0 rounded-lg border border-input bg-control px-2.5 py-1 text-base caret-primary transition-colors file:mr-2 file:inline-flex file:h-5 file:rounded-md file:border-0 file:bg-secondary file:px-2 file:text-sm file:font-semibold file:text-secondary-foreground placeholder:text-muted-foreground enabled:hover:border-control-hover focus-visible:focus-ring disabled:cursor-not-allowed disabled:border-border disabled:bg-disabled disabled:text-disabled-foreground disabled:placeholder:text-disabled-foreground aria-invalid:border-destructive aria-invalid:hover:border-destructive md:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
