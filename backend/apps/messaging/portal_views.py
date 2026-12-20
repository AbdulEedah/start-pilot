"""
Mentor portal API, mounted at /api/v1/mentor/.

Endpoints:
    GET   overview/ - Dashboard stats and most recent conversations.
    GET   profile/  - The mentor's own public profile.
    PATCH profile/  - Edit the fields a mentor controls themselves.

Fields that affect trust or visibility (rating, sector, is_active, admin
notes) stay admin-only and are not editable here.
"""
from datetime import timedelta

from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from . import services
from .models import DirectMessage
from .permissions import IsMentorUser, MessagingThrottle, get_mentor_profile
from .serializers import present_thread

EDITABLE_TEXT_FIELDS = (
    "title",
    "company",
    "avatar",
    "bio",
    "background_story",
    "experience_years",
    "linkedin_url",
    "calendly_url",
    "phone",
)
AVAILABILITY_VALUES = {"available", "busy", "offline"}
MAX_EXPERTISE_TAGS = 15


def present_mentor_profile(mentor) -> dict:
    return {
        "id": mentor.id,
        "name": mentor.name,
        "title": mentor.title,
        "company": mentor.company,
        "avatar": mentor.avatar,
        "sector": mentor.sector,
        "bio": mentor.bio,
        "background_story": mentor.background_story,
        "expertise": mentor.expertise,
        "experience_years": mentor.experience_years,
        "rating": float(mentor.rating),
        "availability": mentor.availability,
        "contact_email": mentor.contact_email,
        "linkedin_url": mentor.linkedin_url,
        "calendly_url": mentor.calendly_url,
        "phone": mentor.phone,
        "is_active": mentor.is_active,
    }


class _PortalView(APIView):
    permission_classes = [IsMentorUser]
    throttle_classes = [MessagingThrottle]


class MentorOverviewView(_PortalView):
    def get(self, request):
        mentor = get_mentor_profile(request.user)
        threads = list(services.threads_for(request.user))
        week_ago = timezone.now() - timedelta(days=7)

        stats = {
            "mentees": len(threads),
            "unread_messages": sum(t.mentor_unread for t in threads),
            "active_this_week": sum(
                1 for t in threads if t.last_message_at and t.last_message_at >= week_ago
            ),
            "messages_received": DirectMessage.objects.filter(thread__mentor=mentor)
            .exclude(sender=request.user)
            .count(),
        }

        return Response(
            {
                "mentor": present_mentor_profile(mentor),
                "stats": stats,
                "recent_threads": [present_thread(t, request.user) for t in threads[:5]],
            }
        )


class MentorProfileView(_PortalView):
    def get(self, request):
        return Response(present_mentor_profile(get_mentor_profile(request.user)))

    def patch(self, request):
        mentor = get_mentor_profile(request.user)
        data = request.data
        errors = {}

        for field in EDITABLE_TEXT_FIELDS:
            if field in data:
                value = data[field]
                if not isinstance(value, str):
                    errors[field] = "Must be text."
                    continue
                setattr(mentor, field, value.strip())

        if "availability" in data:
            if data["availability"] in AVAILABILITY_VALUES:
                mentor.availability = data["availability"]
            else:
                errors["availability"] = "Must be one of: available, busy, offline."

        if "expertise" in data:
            raw = data["expertise"]
            if isinstance(raw, str):
                tags = [t.strip() for t in raw.split(",")]
            elif isinstance(raw, list) and all(isinstance(t, str) for t in raw):
                tags = [t.strip() for t in raw]
            else:
                tags = None
                errors["expertise"] = "Must be a list of tags or a comma-separated string."
            if tags is not None:
                mentor.expertise = [t for t in tags if t][:MAX_EXPERTISE_TAGS]

        if "title" in data and not mentor.title:
            errors["title"] = "Title cannot be empty."
        if "bio" in data and not mentor.bio:
            errors["bio"] = "Bio cannot be empty."

        if errors:
            raise ValidationError(errors)

        mentor.save()
        return Response(present_mentor_profile(mentor))
