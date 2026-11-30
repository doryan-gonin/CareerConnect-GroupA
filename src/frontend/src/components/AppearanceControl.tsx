import { PaletteIcon } from "lucide-react";
import { useId, useSyncExternalStore } from "react";
import {
  getAppearance,
  isMode,
  isPalette,
  MODES,
  PALETTES,
  setAppearance,
  subscribeAppearance,
} from "../lib/appearance";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./ui/dialog";
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "./ui/field";
import { RadioGroup, RadioGroupItem } from "./ui/radio-group";

export default function AppearanceControl({ showLabel = false }: { showLabel?: boolean }) {
  const id = useId();
  const { palette, mode, persistenceFailed } = useSyncExternalStore(
    subscribeAppearance,
    getAppearance,
  );

  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" className="min-h-9 min-w-9" />}>
        <PaletteIcon data-icon="inline-start" aria-hidden="true" />
        <span className={showLabel ? undefined : "sr-only sm:not-sr-only"}>Appearance</span>
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Appearance</DialogTitle>
          <DialogDescription>
            Choose a color palette and how light or dark it appears.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <FieldSet>
            <FieldLegend id={`${id}-palette`}>Color palette</FieldLegend>
            <RadioGroup
              aria-labelledby={`${id}-palette`}
              value={palette}
              onValueChange={(value) => {
                if (isPalette(value)) setAppearance({ palette: value });
              }}
            >
              {Object.entries(PALETTES).map(([value, label]) => (
                <FieldLabel key={value}>
                  <Field orientation="horizontal">
                    <RadioGroupItem value={value} />
                    {label}
                    <span
                      className="appearance-swatch ms-auto size-4"
                      data-swatch={value}
                      aria-hidden="true"
                    />
                  </Field>
                </FieldLabel>
              ))}
            </RadioGroup>
          </FieldSet>
          <FieldSet>
            <FieldLegend id={`${id}-mode`}>Color mode</FieldLegend>
            <RadioGroup
              aria-labelledby={`${id}-mode`}
              aria-describedby={`${id}-system-description`}
              value={mode}
              onValueChange={(value) => {
                if (isMode(value)) setAppearance({ mode: value });
              }}
              className="min-[370px]:grid-cols-3"
            >
              {Object.entries(MODES).map(([value, label]) => (
                <FieldLabel key={value}>
                  <Field orientation="horizontal">
                    <RadioGroupItem value={value} />
                    {label}
                  </Field>
                </FieldLabel>
              ))}
            </RadioGroup>
            <p id={`${id}-system-description`} className="text-muted-foreground">
              System follows your device’s light or dark setting.
            </p>
          </FieldSet>
        </FieldGroup>
        {persistenceFailed && (
          <p role="status" className="text-muted-foreground">
            Browser storage is unavailable. Changes work until you reload this page.
          </p>
        )}
        <DialogClose render={<Button variant="outline" size="lg" className="justify-self-end" />}>
          Done
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
