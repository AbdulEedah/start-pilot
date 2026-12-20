"""
Links user accounts to mentor profiles.

An administrator can assign a mentor profile to an email address. If a user
with that email already exists they are linked straight away; otherwise the
email is stored on the profile and the first account created with it (by
sign-up or Google) is linked automatically and lands in the mentor portal.
"""
import logging

from django.contrib.auth import get_user_model

from .models import Mentor

logger = logging.getLogger(__name__)
User = get_user_model()


class AssignmentError(Exception):
    """Raised when an email cannot be assigned to a mentor profile."""


def normalise_email(email: str) -> str:
    return (email or "").strip().lower()


def link_user_to_mentor(mentor: Mentor, user) -> None:
    """Attach ``user`` to ``mentor`` and give them the mentor role."""
    mentor.user = user
    mentor.invited_email = ""
    mentor.save(update_fields=["user", "invited_email", "updated_at"])
    user.role = User.ROLE_MENTOR
    user.save()  # User.save() enforces mentor flags (no staff/superuser)


def assign_email(mentor: Mentor, email: str):
    """
    Assign ``email`` to ``mentor``. Returns ``(user_or_None, linked_now)``.

    Raises AssignmentError for emails that cannot be assigned.
    """
    email = normalise_email(email)
    if not email or "@" not in email:
        raise AssignmentError("Enter a valid email address.")
    if mentor.user_id:
        raise AssignmentError(
            "This mentor already has a login. Reset its password or disable it instead."
        )
    if Mentor.objects.exclude(pk=mentor.pk).filter(invited_email__iexact=email).exists():
        raise AssignmentError("This email is already assigned to another mentor.")

    user = User.objects.filter(email__iexact=email).first()
    if user is None:
        mentor.invited_email = email
        mentor.save(update_fields=["invited_email", "updated_at"])
        return None, False

    if user.is_staff or user.is_superuser or user.role in (User.ROLE_ADMIN, User.ROLE_SUPER_ADMIN):
        raise AssignmentError("This email belongs to an administrator and cannot be made a mentor.")
    if Mentor.objects.exclude(pk=mentor.pk).filter(user=user).exists():
        raise AssignmentError("This account is already linked to another mentor.")

    link_user_to_mentor(mentor, user)
    return user, True


def _check_user_assignable(user) -> None:
    if user.is_staff or user.is_superuser or user.role in (User.ROLE_ADMIN, User.ROLE_SUPER_ADMIN):
        raise AssignmentError("Administrators cannot be made mentors.")
    if Mentor.objects.filter(user=user).exists():
        raise AssignmentError("This user is already a mentor. Remove the mentor role first.")


def assign_user_to_mentor(user, mentor: Mentor | None = None) -> Mentor:
    """
    Make an existing ``user`` a mentor. With ``mentor`` they take over that
    unlinked profile; with ``None`` a new profile is created from their details.
    """
    _check_user_assignable(user)
    if mentor is not None:
        if mentor.user_id:
            raise AssignmentError("That mentor profile already has a login.")
    else:
        mentor = Mentor.objects.create(
            name=user.full_name or user.email.split("@")[0],
            title="Mentor",
            company="",
            sector="all",
            bio="",
            contact_email=user.email,
            availability="available",
        )
    link_user_to_mentor(mentor, user)
    return mentor


def unlink_user_from_mentor(user) -> bool:
    """
    Remove the mentor role from ``user``. The profile stays in the directory
    (without a login) and its conversation history is kept. Returns True if
    the user was linked to a profile.
    """
    mentor = Mentor.objects.filter(user=user).first()
    if mentor is not None:
        mentor.user = None
        mentor.save(update_fields=["user", "updated_at"])
    if user.role == User.ROLE_MENTOR:
        user.role = User.ROLE_USER
        user.save()
    return mentor is not None


def claim_mentor_profile(user) -> Mentor | None:
    """
    Called when an account is created. If an administrator assigned this
    email to a mentor profile, link them. Never raises: a failure here must
    not break sign-up.
    """
    try:
        email = normalise_email(getattr(user, "email", ""))
        if not email or user.is_staff or user.is_superuser:
            return None
        mentor = (
            Mentor.objects.filter(invited_email__iexact=email, user__isnull=True, is_active=True)
            .order_by("id")
            .first()
        )
        if mentor is None:
            return None
        link_user_to_mentor(mentor, user)
        logger.info("Account %s claimed mentor profile %s", user.pk, mentor.pk)
        return mentor
    except Exception:  # noqa: BLE001
        logger.exception("Could not link new account to a mentor profile")
        return None
