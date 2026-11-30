from sqlmodel import Session, col, select

from backend.models import Application, Profile, as_utc


def recruiter_display_name(profile: Profile | None) -> str:
    """Use only the recruiter-provided public name, never their login identity."""
    if profile is not None:
        name = " ".join(part.strip() for part in (profile.first_name, profile.last_name)).strip()
        if name and "@" not in name:
            return name
    return "Recruiter"


def get_recruiter_profiles(session: Session, recruiter_ids: set[int]) -> dict[int, Profile]:
    if not recruiter_ids:
        return {}
    return {
        profile.user_id: profile
        for profile in session.exec(select(Profile).where(col(Profile.user_id).in_(recruiter_ids)))
    }


def attributed_recruiter_id(application: Application) -> int | None:
    """Suppress authors left by an older writer that could not refresh the marker."""
    if (
        application.attributed_at is not None
        and application.updated_at is not None
        and as_utc(application.attributed_at) == as_utc(application.updated_at)
    ):
        return application.updated_by_id
    return None


def application_attribution(
    recruiter_id: int | None, profile: Profile | None, job_company: str
) -> dict:
    if recruiter_id is None:
        return {"updated_by_id": None}
    return {
        "updated_by_id": recruiter_id,
        "updated_by_name": recruiter_display_name(profile),
        "updated_by_company": (profile.company_name if profile else None) or job_company,
        "updated_by_title": profile.job_title if profile else None,
    }
