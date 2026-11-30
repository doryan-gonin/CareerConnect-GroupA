import { profileWebUrlSchema } from "../api/schemas";
import { PROFILE_LINK_LABELS } from "../api/types";
import type { ApplicationProfileSnapshot } from "../api/types";
import type { ReactNode } from "react";

function DetailGroup({ title, children }: { title: string; children: ReactNode[] | undefined }) {
  return (
    <section className="space-y-2">
      <h3 className="font-medium">{title}</h3>
      {children?.length ? (
        <ul className="space-y-2">{children}</ul>
      ) : (
        <p className="text-muted-foreground">None provided.</p>
      )}
    </section>
  );
}

function DatedDetail({
  title,
  subtitle,
  start,
  end,
  description,
}: {
  title: string;
  subtitle: string;
  start?: string | null;
  end?: string | null;
  description?: string | null;
}) {
  return (
    <li className="rounded-lg bg-muted/40 p-3">
      <p className="font-medium">{title}</p>
      <p className="text-muted-foreground">{subtitle}</p>
      {(start || end) && (
        <p className="text-muted-foreground">
          {start || "Unknown start"} – {end || "Present"}
        </p>
      )}
      {description && <p className="mt-2 whitespace-pre-wrap">{description}</p>}
    </li>
  );
}

export default function SubmittedProfileDetails({
  details,
  recruiter = false,
}: {
  details: ApplicationProfileSnapshot;
  recruiter?: boolean;
}) {
  return (
    <div className="space-y-4 wrap-anywhere">
      <DetailGroup title="Professional Links">
        {details.links?.map(({ link_type, url }, index) => (
          <li key={index} className="rounded-lg bg-muted/40 p-3">
            <span className="font-medium">{PROFILE_LINK_LABELS[link_type]}: </span>
            {profileWebUrlSchema.safeParse(url).success ? (
              <a
                className="text-primary underline underline-offset-4"
                href={url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {url}
              </a>
            ) : (
              <span>{url}</span>
            )}
          </li>
        ))}
      </DetailGroup>
      {!recruiter && (
        <>
          <DetailGroup title="Languages">
            {details.languages?.map(({ language, fluency_level }, index) => (
              <li key={index} className="rounded-lg bg-muted/40 p-3">
                {language} · {fluency_level}
              </li>
            ))}
          </DetailGroup>
          <DetailGroup title="Education & Diplomas">
            {details.education?.map((entry, index) => (
              <DatedDetail
                key={index}
                title={[entry.degree, entry.field_of_study].filter(Boolean).join(" · ")}
                subtitle={entry.institution}
                start={entry.start_date}
                end={entry.end_date}
                description={entry.description}
              />
            ))}
          </DetailGroup>
        </>
      )}
      <DetailGroup title="Work Experience">
        {details.experience?.map((entry, index) => (
          <DatedDetail
            key={index}
            title={entry.job_title}
            subtitle={entry.company_name}
            start={entry.start_date}
            end={entry.end_date}
            description={entry.description}
          />
        ))}
      </DetailGroup>
    </div>
  );
}
