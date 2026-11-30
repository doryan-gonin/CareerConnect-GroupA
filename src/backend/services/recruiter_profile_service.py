from sqlmodel import Session, col, select

from backend.models import Profile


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


def application_attribution(
    recruiter_id: int | None, profile: Profile | None, job_company: str
) -> dict:
    if recruiter_id is None:
        return {}
    return {
        "updated_by_id": recruiter_id,
        "updated_by_name": recruiter_display_name(profile),
        "updated_by_company": (profile.company_name if profile else None) or job_company,
        "updated_by_title": profile.job_title if profile else None,
    }
