import { useRef } from "react";
import type { ReactNode } from "react";
import type { ProfileLinkInput } from "../api/types";
import {
  ProfileEducationFields,
  ProfileExperienceFields,
  ProfileLanguageFields,
  ProfileLinkFields,
} from "./ProfileDetailFields";
import {
  EMPTY_PROFILE_EDUCATION,
  EMPTY_PROFILE_EXPERIENCE,
  EMPTY_PROFILE_LANGUAGE,
} from "./profileDetailDrafts";
import type { ApplicationProfileDraft, DraftRow } from "./profileDetailDrafts";
import { Button } from "./ui/button";

function SnapshotList<T>({
  title,
  itemName,
  rows,
  onChange,
  initialValue,
  fields,
}: {
  title: string;
  itemName: string;
  rows: DraftRow<T>[];
  onChange: (rows: DraftRow<T>[]) => void;
  initialValue: T;
  fields: (value: T, onChange: (next: T) => void) => ReactNode;
}) {
  const nextId = useRef(0);
  return (
    <section className="flex flex-col gap-3 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">{title}</h3>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() =>
            onChange([...rows, { id: `new-${nextId.current++}`, value: initialValue }])
          }
        >
          Add {itemName}
        </Button>
      </div>
      {rows.map((row, index) => (
        <fieldset key={row.id} className="rounded-md border bg-muted/30 p-3">
          <legend className="px-1 text-sm font-medium">
            {index + 1}. {itemName}
          </legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {fields(row.value, (value) =>
              onChange(rows.map((item) => (item.id === row.id ? { ...item, value } : item))),
            )}
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="mt-2 text-destructive"
            onClick={() => onChange(rows.filter((item) => item.id !== row.id))}
          >
            Remove {itemName}
          </Button>
        </fieldset>
      ))}
    </section>
  );
}

const EMPTY_PROFILE_LINK: ProfileLinkInput = { link_type: "github", url: "" };

export default function ApplicationProfileDetails({
  draft,
  onChange,
  disabled,
}: {
  draft: ApplicationProfileDraft;
  onChange: (draft: ApplicationProfileDraft) => void;
  disabled: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-4">
      <legend className="mb-2 text-lg font-medium">Profile Details for This Application</legend>
      <p className="text-sm text-muted-foreground">
        Autofilled from your profile. Changes here only apply to this application.
      </p>
      <SnapshotList
        title="Professional Links"
        itemName="link"
        rows={draft.links}
        initialValue={EMPTY_PROFILE_LINK}
        onChange={(links) => onChange({ ...draft, links })}
        fields={(value, onChange) => <ProfileLinkFields value={value} onChange={onChange} />}
      />
      <SnapshotList
        title="Languages"
        itemName="language"
        rows={draft.languages}
        initialValue={EMPTY_PROFILE_LANGUAGE}
        onChange={(languages) => onChange({ ...draft, languages })}
        fields={(value, onChange) => <ProfileLanguageFields value={value} onChange={onChange} />}
      />
      <SnapshotList
        title="Education & Diplomas"
        itemName="education"
        rows={draft.education}
        initialValue={EMPTY_PROFILE_EDUCATION}
        onChange={(education) => onChange({ ...draft, education })}
        fields={(value, onChange) => <ProfileEducationFields value={value} onChange={onChange} />}
      />
      <SnapshotList
        title="Work Experience"
        itemName="experience"
        rows={draft.experience}
        initialValue={EMPTY_PROFILE_EXPERIENCE}
        onChange={(experience) => onChange({ ...draft, experience })}
        fields={(value, onChange) => <ProfileExperienceFields value={value} onChange={onChange} />}
      />
    </fieldset>
  );
}
