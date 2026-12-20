"""Permissions and throttles for the messaging app."""
from rest_framework.permissions import BasePermission
from rest_framework.throttling import UserRateThrottle


class MessagingThrottle(UserRateThrottle):
    """
    Dedicated throttle for chat endpoints.

    The default 200/hour user limit would be exhausted within minutes by
    the client polling for new messages, so chat uses its own scope.
    """

    scope = "messaging"


def get_mentor_profile(user):
    """Return the Mentor linked to ``user`` or None."""
    try:
        return user.mentor_profile
    except Exception:  # RelatedObjectDoesNotExist / anonymous user
        return None


class IsMentorUser(BasePermission):
    """Allow only active users with the mentor role and a linked Mentor profile."""

    message = "Mentor account required."

    def has_permission(self, request, view):
        user = request.user
        return bool(
            user
            and user.is_authenticated
            and getattr(user, "role", "") == "mentor"
            and get_mentor_profile(user) is not None
        )
