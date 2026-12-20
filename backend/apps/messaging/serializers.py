"""
Serializers / presenters for the messaging app.

Output is built by small functions (viewer-aware) rather than ModelSerializers
because a thread looks different to the founder and to the mentor.
"""
from rest_framework import serializers

from .models import DirectMessage, MentorThread
from .services import MAX_MESSAGE_LENGTH, viewer_role

PREVIEW_LENGTH = 140


class StartThreadSerializer(serializers.Serializer):
    mentor_id = serializers.IntegerField(min_value=1)


class SendMessageSerializer(serializers.Serializer):
    content = serializers.CharField(max_length=MAX_MESSAGE_LENGTH, trim_whitespace=True)


def present_message(message: DirectMessage, viewer) -> dict:
    thread = message.thread
    sender_role = "founder" if message.sender_id == thread.founder_id else "mentor"
    return {
        "id": message.id,
        "thread": message.thread_id,
        "sender_id": message.sender_id,
        "sender_role": sender_role,
        "sender_name": message.sender.full_name or message.sender.email,
        "content": message.content,
        "created_at": message.created_at.isoformat(),
        "mine": message.sender_id == viewer.id,
    }


def _last_message(thread: MentorThread):
    return thread.messages.select_related("sender").order_by("-id").first()


def present_mentor(mentor) -> dict:
    return {
        "id": mentor.id,
        "name": mentor.name,
        "title": mentor.title,
        "company": mentor.company,
        "avatar": mentor.avatar,
        "sector": mentor.sector,
        "availability": mentor.availability,
        "expertise": mentor.expertise,
        "is_active": mentor.is_active,
    }


def present_founder_profile(founder) -> dict:
    """
    Founder context shown to a mentor. Deliberately excludes contact details
    (email / phone): mentors converse with founders inside the platform.
    """
    data = {
        "id": founder.id,
        "name": founder.full_name or "Founder",
        "joined": founder.date_joined.date().isoformat() if founder.date_joined else None,
        "sector": "",
        "startup_name": "",
        "elevator_pitch": "",
        "problem": "",
        "solution": "",
        "target_audience": "",
        "stage": "",
        "country": "",
        "state": "",
        "city": "",
        "team_status": "",
        "time_commitment": "",
        "key_skills": [],
        "validation_score": None,
        "onboarding_completed": False,
    }
    profile = getattr(founder, "startup_profile", None)
    if not profile:
        return data

    for field in (
        "sector", "startup_name", "elevator_pitch", "problem", "solution",
        "target_audience", "stage", "country", "state", "city",
        "team_status", "time_commitment",
    ):
        data[field] = getattr(profile, field, "") or ""
    data["key_skills"] = profile.key_skills if isinstance(profile.key_skills, list) else []
    data["onboarding_completed"] = bool(profile.onboarding_completed)
    try:
        data["validation_score"] = profile.validation_report.score
    except Exception:
        pass
    return data


def present_thread(thread: MentorThread, viewer, *, include_context: bool = False) -> dict:
    role = viewer_role(thread, viewer)
    last = _last_message(thread)
    mentor = thread.mentor
    founder = thread.founder

    if role == "mentor":
        profile = getattr(founder, "startup_profile", None)
        counterpart = {
            "name": founder.full_name or "Founder",
            "subtitle": (getattr(profile, "startup_name", "") or "").strip()
            or (getattr(profile, "sector", "") or "").strip()
            or "Founder",
            "avatar": founder.avatar or "",
        }
        unread = thread.mentor_unread
    else:
        counterpart = {
            "name": mentor.name,
            "subtitle": ", ".join(p for p in (mentor.title, mentor.company) if p),
            "avatar": mentor.avatar or "",
        }
        unread = thread.founder_unread

    data = {
        "id": thread.id,
        "viewer_role": role,
        "counterpart": counterpart,
        "mentor": present_mentor(mentor),
        "unread": unread,
        "last_message_at": thread.last_message_at.isoformat() if thread.last_message_at else None,
        "last_message": (
            {
                "id": last.id,
                "content": last.content[:PREVIEW_LENGTH],
                "sender_role": "founder" if last.sender_id == thread.founder_id else "mentor",
                "created_at": last.created_at.isoformat(),
            }
            if last
            else None
        ),
        "created_at": thread.created_at.isoformat(),
    }
    if role == "mentor" and include_context:
        data["founder_profile"] = present_founder_profile(founder)
    return data
