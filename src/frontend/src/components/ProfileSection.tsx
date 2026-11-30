import { useState, useEffect } from "react";
import { getProfile, updateProfile } from "../api/profiles";
import { profileFormSchema } from "../api/schemas";
import type { Profile, RecruiterFields } from "../api/types";
import type { ChangeEvent, FormEvent } from "react";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "./ui/field";
import { Input } from "./ui/input";
import { Skeleton } from "./ui/skeleton";
import { Textarea } from "./ui/textarea";
import ProfileDetailsSection, { ProfileDetailsSkeleton } from "./ProfileDetailsSection";

const recruiterFields = [
  { key: "company_name", label: "Company", maxLength: 150 },
  { key: "job_title", label: "Job Title", maxLength: 150 },
  { key: "location", label: "Location", maxLength: 150 },
  { key: "bio", label: "Bio", maxLength: 2000 },
] as const;

function ProfileSection({ token, isRecruiter = false }: { token: string; isRecruiter?: boolean }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [recruiterDraft, setRecruiterDraft] = useState<RecruiterFields>({});
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    let isMounted = true;

    async function loadProfile() {
      try {
        setError("");
        const data = await getProfile(token);
        if (isMounted) {
          setProfile(data);
          setFirstName(data.first_name || "");
          setLastName(data.last_name || "");
        }
      } catch (err: unknown) {
        if (isMounted) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    if (token) {
      loadProfile();
    }

    return () => {
      isMounted = false;
    };
  }, [token]);

  async function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setSuccess("");
    const parsed = profileFormSchema.safeParse({ firstName, lastName });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please enter your name.");
      return;
    }
    setIsSaving(true);

    try {
      const updated = await updateProfile(token, {
        ...parsed.data,
        ...(isRecruiter ? recruiterDraft : {}),
      });
      setProfile(updated);
      setFirstName(updated.first_name);
      setLastName(updated.last_name);
      setIsEditing(false);
      setSuccess("Profile updated successfully.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSaving(false);
    }
  }

  function handleCancel() {
    setFirstName(profile?.first_name || "");
    setLastName(profile?.last_name || "");
    setIsEditing(false);
    setError("");
  }

  async function handleDetailMutation(operation: () => Promise<unknown>, successMessage: string) {
    setError("");
    setSuccess("");
    setIsSaving(true);
    try {
      await operation();
      setProfile(await getProfile(token));
      setSuccess(successMessage);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between border-b">
        <CardTitle>Profile Information</CardTitle>
        {!isEditing && (
          <Button
            type="button"
            variant="link"
            className={isLoading ? "invisible" : undefined}
            disabled={isSaving || isLoading}
            onClick={() => {
              setSuccess("");
              setError("");
              setRecruiterDraft({
                company_name: profile?.company_name,
                job_title: profile?.job_title,
                location: profile?.location,
                bio: profile?.bio,
              });
              setIsEditing(true);
            }}
          >
            Edit
          </Button>
        )}
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {success && (
          <Alert className="mt-4">
            <AlertDescription>{success}</AlertDescription>
          </Alert>
        )}

        {error && (
          <Alert className="mt-4" variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {isLoading ? (
          <div className="flex flex-col gap-4" role="status" aria-label="Loading profile">
            <div aria-hidden="true" className="flex flex-col gap-3 text-sm">
              {[
                "First Name",
                "Last Name",
                ...(isRecruiter ? recruiterFields.map(({ label }) => label) : []),
              ].map((label) => (
                <div key={label} className="flex flex-col sm:flex-row sm:justify-between">
                  <span className="text-muted-foreground">{label}</span>
                  <span className="flex h-5 items-center">
                    <Skeleton className="h-3 w-24 motion-reduce:animate-none" />
                  </span>
                </div>
              ))}
            </div>
            <ProfileDetailsSkeleton />
          </div>
        ) : isEditing ? (
          <form onSubmit={handleSave} className="mt-4">
            <FieldGroup>
              <Field data-invalid={Boolean(error)}>
                <FieldLabel htmlFor="profile-first-name">First Name</FieldLabel>
                <Input
                  id="profile-first-name"
                  type="text"
                  value={firstName}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setFirstName(e.target.value)}
                  placeholder="e.g. Jane"
                  aria-invalid={Boolean(error)}
                />
              </Field>

              <Field data-invalid={Boolean(error)}>
                <FieldLabel htmlFor="profile-last-name">Last Name</FieldLabel>
                <Input
                  id="profile-last-name"
                  type="text"
                  value={lastName}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setLastName(e.target.value)}
                  placeholder="e.g. Doe"
                  aria-invalid={Boolean(error)}
                />
                {error && <FieldError>{error}</FieldError>}
              </Field>

              {isRecruiter &&
                recruiterFields.map(({ key, label, maxLength }) => {
                  const props = {
                    id: `recruiter-${key}`,
                    maxLength,
                    value: recruiterDraft[key] ?? "",
                    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                      setRecruiterDraft((previous) => ({ ...previous, [key]: e.target.value }));
                    },
                  };
                  return (
                    <Field key={key}>
                      <FieldLabel htmlFor={props.id}>{label}</FieldLabel>
                      {key === "bio" ? <Textarea {...props} /> : <Input {...props} />}
                    </Field>
                  );
                })}

              <div className="flex items-center gap-3 pt-2">
                <Button type="submit" disabled={isSaving}>
                  {isSaving ? "Saving…" : "Save changes"}
                </Button>
                <Button type="button" variant="outline" onClick={handleCancel} disabled={isSaving}>
                  Cancel
                </Button>
              </div>
            </FieldGroup>
          </form>
        ) : (
          <dl className="flex flex-col gap-3 text-sm">
            <div className="flex flex-col sm:flex-row sm:justify-between">
              <dt className="text-muted-foreground">First Name</dt>
              <dd className="font-medium">
                {profile?.first_name || (
                  <span className="italic text-muted-foreground">Not provided</span>
                )}
              </dd>
            </div>

            <div className="flex flex-col sm:flex-row sm:justify-between">
              <dt className="text-muted-foreground">Last Name</dt>
              <dd className="font-medium">
                {profile?.last_name || (
                  <span className="italic text-muted-foreground">Not provided</span>
                )}
              </dd>
            </div>
            {isRecruiter &&
              recruiterFields.map(({ key, label }) => (
                <div key={key} className="flex flex-col gap-x-4 sm:flex-row sm:justify-between">
                  <dt className="shrink-0 text-muted-foreground">{label}</dt>
                  <dd className="whitespace-pre-wrap wrap-anywhere font-medium sm:text-right">
                    {profile?.[key] || (
                      <span className="italic text-muted-foreground">Not provided</span>
                    )}
                  </dd>
                </div>
              ))}
          </dl>
        )}

        {isRecruiter && !isLoading && (
          <p className="text-sm text-muted-foreground">
            Signed-in users can see your name, recruiter details, professional links and work
            experience. Your sign-in email stays private.
          </p>
        )}
        {!isLoading && profile && (
          <ProfileDetailsSection
            token={token}
            profile={profile}
            busy={isSaving || isEditing}
            mutate={handleDetailMutation}
          />
        )}
        {profile?.last_updated && !isEditing && (
          <p className="border-t pt-3 text-sm text-muted-foreground">
            Last updated{" "}
            <time dateTime={profile.last_updated}>
              {new Date(profile.last_updated).toLocaleString()}
            </time>
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export default ProfileSection;
