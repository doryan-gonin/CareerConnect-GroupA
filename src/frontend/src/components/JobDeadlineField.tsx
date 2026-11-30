import { useId, useRef } from "react";
import { Button } from "./ui/button";
import { Field, FieldDescription, FieldLabel } from "./ui/field";
import { Input } from "./ui/input";

export default function JobDeadlineField({
  value,
  onChange,
  error,
  canClear = false,
}: {
  value: string;
  onChange: (value: string) => void;
  error: string;
  canClear?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  return (
    <Field className="mt-5 min-w-0 max-w-sm" data-invalid={Boolean(error)}>
      <FieldLabel htmlFor={id}>Application deadline (optional)</FieldLabel>
      <Input
        id={id}
        ref={input}
        type="datetime-local"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-help ${id}-error` : `${id}-help`}
        className="h-11 max-w-full"
      />
      <FieldDescription id={`${id}-help`}>
        Enter the date and time in your local time zone. Applications close at that time.
      </FieldDescription>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      {canClear && value && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-9 self-start"
          onClick={() => {
            onChange("");
            input.current?.focus();
          }}
        >
          Clear deadline
        </Button>
      )}
    </Field>
  );
}
