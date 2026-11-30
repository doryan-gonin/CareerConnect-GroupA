import { useState } from "react";
import {
  addProfileEducation,
  addProfileExperience,
  addProfileLanguage,
  addProfileLink,
  deleteProfileEducation,
  deleteProfileExperience,
  deleteProfileLanguage,
  deleteProfileLink,
} from "../api/profiles";
import {
  profileEducationFormSchema,
  profileExperienceFormSchema,
  profileLanguageFormSchema,
  profileLinkFormSchema,
  profileWebUrlSchema,
} from "../api/schemas";
import { PROFILE_LINK_LABELS, PROFILE_LINK_TYPES } from "../api/types";
import type {
  ProfileDetails,
  ProfileEducation,
  ProfileEducationInput,
  ProfileExperience,
  ProfileExperienceInput,
} from "../api/types";
import type { FormEvent, ReactNode } from "react";
import MarkdownView from "./MarkdownView";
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
import { Button } from "./ui/button";
import { FieldError } from "./ui/field";
import { Skeleton } from "./ui/skeleton";

type Mutation = (operation: () => Promise<unknown>, success: string) => Promise<void>;

const profileDetails = {
  links: { title: "Professional Links", itemName: "Link" },
  languages: { title: "Languages", itemName: "Language" },
  education: { title: "Education & Diplomas", itemName: "Education" },
  experience: { title: "Work Experience", itemName: "Experience" },
};

export function ProfileDetailsSkeleton() {
  return (
    <div className="space-y-5" aria-hidden="true">
      {Object.values(profileDetails).map(({ title, itemName }) => (
        <section key={title} className="space-y-3 border-t pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">{title}</span>
            <Button type="button" size="sm" variant="outline" className="invisible" disabled>
              Add {itemName.toLowerCase()}
            </Button>
          </div>
          <span className="flex h-5 items-center">
            <Skeleton className="h-3 w-20 motion-reduce:animate-none" />
          </span>
        </section>
      ))}
    </div>
  );
}

type DetailListProps<T, Entry> = {
  title: string;
  itemName: string;
  label: (entry: Entry) => string;
  items: Entry[];
  initialValue: T;
  canAdd?: boolean;
  busy: boolean;
  fields: (value: T, onChange: (next: T) => void) => ReactNode;
  display: (entry: Entry) => ReactNode;
  parse: (
    value: T,
  ) => { success: true; data: T } | { success: false; error: { issues: { message: string }[] } };
  add: (value: T) => Promise<unknown>;
  remove: (id: number) => Promise<unknown>;
  mutate: Mutation;
};

function DetailList<T, Entry extends { id: number }>({
  title,
  itemName,
  label,
  items,
  initialValue,
  canAdd = true,
  busy,
  fields,
  display,
  parse,
  add,
  remove,
  mutate,
}: DetailListProps<T, Entry>) {
  const [draft, setDraft] = useState<T | null>(null);
  const [error, setError] = useState("");

  function toggleForm() {
    setError("");
    setDraft(draft === null ? initialValue : null);
  }

  function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft === null || busy) return;
    const parsed = parse(draft);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? `Check the ${itemName.toLowerCase()} details.`);
      return;
    }

    setError("");
    void mutate(async () => {
      await add(parsed.data);
      setDraft(null);
    }, `${itemName} added.`);
  }

  return (
    <section className="space-y-3 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">{title}</h3>
        {canAdd && (
          <Button type="button" size="sm" variant="outline" onClick={toggleForm} disabled={busy}>
            {draft === null ? `Add ${itemName.toLowerCase()}` : "Cancel"}
          </Button>
        )}
      </div>
      {items.length ? (
        <ul className="space-y-2">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-start justify-between gap-2 rounded-lg bg-muted/40 p-3 text-sm"
            >
              <div className="min-w-0">{display(item)}</div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Remove ${label(item)}`}
                className="text-destructive"
                disabled={busy}
                onClick={() => void mutate(() => remove(item.id), `${itemName} removed.`)}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">None added.</p>
      )}
      {draft !== null && canAdd && (
        <form noValidate aria-label={`Add ${itemName.toLowerCase()}`} onSubmit={handleAdd}>
          <fieldset disabled={busy} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {fields(draft, setDraft)}
            {error && <FieldError className="sm:col-span-2">{error}</FieldError>}
            <Button className="sm:col-span-2" type="submit">
              Save {itemName.toLowerCase()}
            </Button>
          </fieldset>
        </form>
      )}
    </section>
  );
}

function formatDateRange(start?: string | null, end?: string | null) {
  if (!start && !end) return null;
  return `${start || "Unknown start"} – ${end || "Present"}`;
}

export default function ProfileDetailsSection({
  token,
  profile,
  busy,
  mutate,
}: {
  token: string;
  profile: ProfileDetails;
  busy: boolean;
  mutate: Mutation;
}) {
  const availableLinkTypes = PROFILE_LINK_TYPES.filter(
    (type) => !profile.links.some((link) => link.link_type === type),
  );

  return (
    <div className="space-y-5">
      <DetailList
        {...profileDetails.links}
        label={(link) => PROFILE_LINK_LABELS[link.link_type]}
        items={profile.links}
        initialValue={{ link_type: availableLinkTypes[0] ?? "github", url: "" }}
        canAdd={availableLinkTypes.length > 0}
        busy={busy}
        fields={(value, onChange) => (
          <ProfileLinkFields value={value} onChange={onChange} linkTypes={availableLinkTypes} />
        )}
        display={(link) => (
          <div className="break-all">
            <span className="font-medium">{PROFILE_LINK_LABELS[link.link_type]}: </span>
            {profileWebUrlSchema.safeParse(link.url).success ? (
              <a
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline underline-offset-4"
              >
                {link.url}
              </a>
            ) : (
              link.url
            )}
          </div>
        )}
        parse={profileLinkFormSchema.safeParse}
        add={(value) => addProfileLink(token, value)}
        remove={(id) => deleteProfileLink(token, id)}
        mutate={mutate}
      />
      <DetailList
        {...profileDetails.languages}
        label={(item) => item.language}
        items={profile.languages}
        initialValue={EMPTY_PROFILE_LANGUAGE}
        busy={busy}
        fields={(value, onChange) => <ProfileLanguageFields value={value} onChange={onChange} />}
        display={(item) => (
          <p>
            <span className="font-medium">{item.language}</span> — {item.fluency_level}
          </p>
        )}
        parse={profileLanguageFormSchema.safeParse}
        add={(value) => addProfileLanguage(token, value)}
        remove={(id) => deleteProfileLanguage(token, id)}
        mutate={mutate}
      />
      <DetailList<ProfileEducationInput, ProfileEducation>
        {...profileDetails.education}
        label={(item) => `${item.degree} at ${item.institution}`}
        items={profile.education}
        initialValue={EMPTY_PROFILE_EDUCATION}
        busy={busy}
        fields={(value, onChange) => <ProfileEducationFields value={value} onChange={onChange} />}
        display={(item) => (
          <div className="space-y-1">
            <p className="font-medium">
              {item.degree}
              {item.field_of_study ? ` in ${item.field_of_study}` : ""}
            </p>
            <p className="text-muted-foreground">{item.institution}</p>
            <p className="text-muted-foreground">
              {formatDateRange(item.start_date, item.end_date)}
            </p>
            {item.description && <p className="whitespace-pre-wrap">{item.description}</p>}
          </div>
        )}
        parse={profileEducationFormSchema.safeParse}
        add={(value) => addProfileEducation(token, value)}
        remove={(id) => deleteProfileEducation(token, id)}
        mutate={mutate}
      />
      <DetailList<ProfileExperienceInput, ProfileExperience>
        {...profileDetails.experience}
        label={(item) => `${item.job_title} at ${item.company_name}`}
        items={profile.experience}
        initialValue={EMPTY_PROFILE_EXPERIENCE}
        busy={busy}
        fields={(value, onChange) => <ProfileExperienceFields value={value} onChange={onChange} />}
        display={(item) => (
          <div className="space-y-1">
            <p className="font-medium">
              {item.job_title} at {item.company_name}
            </p>
            <p className="text-muted-foreground">
              {formatDateRange(item.start_date, item.end_date)}
            </p>
            {item.description && (
              <details>
                <summary className="cursor-pointer text-primary">Description</summary>
                <MarkdownView content={item.description} />
              </details>
            )}
          </div>
        )}
        parse={profileExperienceFormSchema.safeParse}
        add={(value) => addProfileExperience(token, value)}
        remove={(id) => deleteProfileExperience(token, id)}
        mutate={mutate}
      />
    </div>
  );
}
