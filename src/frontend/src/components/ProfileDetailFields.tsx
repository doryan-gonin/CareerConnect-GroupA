import { useId } from "react";
import { PROFILE_FLUENCY_LEVELS, PROFILE_LINK_LABELS, PROFILE_LINK_TYPES } from "../api/types";
import type {
  ProfileEducationInput,
  ProfileExperienceInput,
  ProfileLanguageInput,
  ProfileLinkInput,
  ProfileLinkType,
} from "../api/types";
import MarkdownEditor from "./MarkdownEditor";
import { Field, FieldLabel } from "./ui/field";
import { Input } from "./ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Textarea } from "./ui/textarea";

type FieldsProps<T> = { value: T; onChange: (next: T) => void };

function DetailInput({
  label,
  value,
  onChange,
  type = "text",
}: FieldsProps<string> & { label: string; type?: "text" | "url" | "date" }) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input id={id} type={type} value={value} onChange={(event) => onChange(event.target.value)} />
    </Field>
  );
}

function DetailSelect<T extends string>({
  label,
  options,
  value,
  onChange,
}: FieldsProps<T> & { label: string; options: { value: T; label: string }[] }) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select
        value={value}
        onValueChange={(option) => option !== null && onChange(option)}
        items={options}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

const fluencyOptions = PROFILE_FLUENCY_LEVELS.map((level) => ({ value: level, label: level }));

export function ProfileLinkFields({
  value,
  onChange,
  linkTypes = PROFILE_LINK_TYPES,
}: FieldsProps<ProfileLinkInput> & { linkTypes?: readonly ProfileLinkType[] }) {
  return (
    <>
      <DetailSelect
        label="Link type"
        value={value.link_type}
        options={linkTypes.map((type) => ({ value: type, label: PROFILE_LINK_LABELS[type] }))}
        onChange={(link_type) => onChange({ ...value, link_type })}
      />
      <DetailInput
        label="URL"
        type="url"
        value={value.url}
        onChange={(url) => onChange({ ...value, url })}
      />
    </>
  );
}

export function ProfileLanguageFields({ value, onChange }: FieldsProps<ProfileLanguageInput>) {
  return (
    <>
      <DetailInput
        label="Language"
        value={value.language}
        onChange={(language) => onChange({ ...value, language })}
      />
      <DetailSelect
        label="Fluency level"
        value={value.fluency_level}
        options={fluencyOptions}
        onChange={(fluency_level) => onChange({ ...value, fluency_level })}
      />
    </>
  );
}

function ProfileDates<T extends { start_date?: string | null; end_date?: string | null }>({
  value,
  onChange,
}: FieldsProps<T>) {
  return (
    <>
      <DetailInput
        type="date"
        label="Start date (optional)"
        value={value.start_date ?? ""}
        onChange={(start_date) => onChange({ ...value, start_date })}
      />
      <DetailInput
        type="date"
        label="End date (optional)"
        value={value.end_date ?? ""}
        onChange={(end_date) => onChange({ ...value, end_date })}
      />
    </>
  );
}

export function ProfileEducationFields({ value, onChange }: FieldsProps<ProfileEducationInput>) {
  const descriptionId = useId();
  return (
    <>
      <DetailInput
        label="Institution"
        value={value.institution}
        onChange={(institution) => onChange({ ...value, institution })}
      />
      <DetailInput
        label="Degree / Diploma"
        value={value.degree}
        onChange={(degree) => onChange({ ...value, degree })}
      />
      <DetailInput
        label="Field of study (optional)"
        value={value.field_of_study ?? ""}
        onChange={(field_of_study) => onChange({ ...value, field_of_study })}
      />
      <ProfileDates value={value} onChange={onChange} />
      <Field className="sm:col-span-2">
        <FieldLabel htmlFor={descriptionId}>Education description (optional)</FieldLabel>
        <Textarea
          id={descriptionId}
          value={value.description ?? ""}
          onChange={(event) => onChange({ ...value, description: event.target.value })}
        />
      </Field>
    </>
  );
}

export function ProfileExperienceFields({ value, onChange }: FieldsProps<ProfileExperienceInput>) {
  const descriptionId = useId();
  return (
    <>
      <DetailInput
        label="Job title"
        value={value.job_title}
        onChange={(job_title) => onChange({ ...value, job_title })}
      />
      <DetailInput
        label="Company name"
        value={value.company_name}
        onChange={(company_name) => onChange({ ...value, company_name })}
      />
      <ProfileDates value={value} onChange={onChange} />
      <Field aria-labelledby={descriptionId} className="sm:col-span-2">
        <span id={descriptionId} className="text-sm font-medium">
          Experience description (optional)
        </span>
        <MarkdownEditor
          value={value.description ?? ""}
          onChange={(description) => onChange({ ...value, description })}
          placeholder="Describe your responsibilities and achievements (Markdown supported)"
          rows={4}
        />
      </Field>
    </>
  );
}
