"""
Tests for founder <-> mentor messaging, the mentor portal, and the admin
endpoints that provision mentor logins.
"""
import pytest
from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APIClient

from apps.admin_panel.models import Mentor
from apps.messaging.models import DirectMessage, MentorThread
from apps.profiles.models import StartupProfile

User = get_user_model()

THREADS = "/api/v1/messaging/threads/"


def make_profile(user, sector="technology", **extra):
    return StartupProfile.objects.create(
        user=user,
        sector=sector,
        background_story="story",
        problem="problem",
        country="NG",
        city="Lagos",
        **extra,
    )


def make_mentor(name="Ada Mentor", sector="technology", with_account=True, **extra):
    mentor = Mentor.objects.create(
        name=name,
        title="Venture Partner",
        company="Acme Capital",
        sector=sector,
        bio="Bio",
        contact_email=f"{name.split()[0].lower()}@mentors.test",
        **extra,
    )
    if with_account:
        user = User.objects.create_user(
            email=mentor.contact_email,
            password="MentorPass123!",
            full_name=name,
            role=User.ROLE_MENTOR,
            is_email_verified=True,
        )
        mentor.user = user
        mentor.save()
    return mentor


def client_for(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


@pytest.fixture
def founder(db):
    user = User.objects.create_user(
        email="founder@example.com", password="FounderPass123!", full_name="Fola Founder"
    )
    make_profile(user, startup_name="PayFast", stage="idea", elevator_pitch="Payments")
    return user


@pytest.fixture
def other_founder(db):
    user = User.objects.create_user(
        email="other@example.com", password="OtherPass123!", full_name="Other Founder"
    )
    make_profile(user)
    return user


@pytest.fixture
def mentor(db):
    return make_mentor()


@pytest.fixture
def admin_user(db):
    return User.objects.create_superuser(
        email="admin@startpilot.io", password="AdminPass123!", full_name="Admin"
    )


def open_thread(founder, mentor):
    resp = client_for(founder).post(THREADS, {"mentor_id": mentor.id}, format="json")
    assert resp.status_code in (200, 201), resp.data
    return resp.data["id"]


# ─────────────────────────────────────────────────────────────────────────────
# User role
# ─────────────────────────────────────────────────────────────────────────────


@pytest.mark.django_db
class TestMentorRole:
    def test_mentor_role_survives_save_and_is_not_staff(self, mentor):
        mentor.user.save()
        mentor.user.refresh_from_db()
        assert mentor.user.role == "mentor"
        assert mentor.user.is_mentor
        assert not mentor.user.is_staff
        assert not mentor.user.is_superuser

    def test_me_exposes_mentor_id(self, mentor):
        resp = client_for(mentor.user).get("/api/v1/auth/me/")
        assert resp.status_code == 200
        assert resp.data["role"] == "mentor"
        assert resp.data["mentor_id"] == mentor.id

    def test_founder_has_no_mentor_id(self, founder):
        resp = client_for(founder).get("/api/v1/auth/me/")
        assert resp.data["mentor_id"] is None


# ─────────────────────────────────────────────────────────────────────────────
# Starting a thread
# ─────────────────────────────────────────────────────────────────────────────


@pytest.mark.django_db
class TestStartThread:
    def test_founder_opens_thread(self, founder, mentor):
        resp = client_for(founder).post(THREADS, {"mentor_id": mentor.id}, format="json")
        assert resp.status_code == status.HTTP_201_CREATED
        assert resp.data["viewer_role"] == "founder"
        assert resp.data["counterpart"]["name"] == "Ada Mentor"

    def test_opening_twice_reuses_thread(self, founder, mentor):
        first = open_thread(founder, mentor)
        resp = client_for(founder).post(THREADS, {"mentor_id": mentor.id}, format="json")
        assert resp.status_code == status.HTTP_200_OK
        assert resp.data["id"] == first
        assert MentorThread.objects.count() == 1

    def test_other_sector_mentor_is_hidden(self, founder):
        health = make_mentor("Hana Health", sector="health")
        resp = client_for(founder).post(THREADS, {"mentor_id": health.id}, format="json")
        assert resp.status_code == status.HTTP_404_NOT_FOUND

    def test_cross_sector_mentor_is_allowed(self, founder):
        anyone = make_mentor("Alex Anywhere", sector="all")
        resp = client_for(founder).post(THREADS, {"mentor_id": anyone.id}, format="json")
        assert resp.status_code == status.HTTP_201_CREATED

    def test_mentor_without_login_cannot_be_messaged(self, founder):
        no_login = make_mentor("Nia NoLogin", with_account=False)
        resp = client_for(founder).post(THREADS, {"mentor_id": no_login.id}, format="json")
        assert resp.status_code == status.HTTP_400_BAD_REQUEST

    def test_inactive_mentor_not_available(self, founder):
        gone = make_mentor("Ivy Inactive", is_active=False)
        resp = client_for(founder).post(THREADS, {"mentor_id": gone.id}, format="json")
        assert resp.status_code == status.HTTP_404_NOT_FOUND

    def test_mentor_cannot_start_threads(self, mentor):
        other = make_mentor("Bo Other")
        resp = client_for(mentor.user).post(THREADS, {"mentor_id": other.id}, format="json")
        assert resp.status_code == status.HTTP_403_FORBIDDEN

    def test_requires_auth(self, mentor):
        resp = APIClient().post(THREADS, {"mentor_id": mentor.id}, format="json")
        assert resp.status_code == status.HTTP_401_UNAUTHORIZED

    def test_invalid_mentor_id(self, founder):
        resp = client_for(founder).post(THREADS, {"mentor_id": "abc"}, format="json")
        assert resp.status_code == status.HTTP_400_BAD_REQUEST


# ─────────────────────────────────────────────────────────────────────────────
# Conversation flow
# ─────────────────────────────────────────────────────────────────────────────


@pytest.mark.django_db
class TestConversation:
    def test_full_round_trip_and_unread_counters(self, founder, mentor):
        thread_id = open_thread(founder, mentor)
        msgs = f"{THREADS}{thread_id}/messages/"

        sent = client_for(founder).post(msgs, {"content": "  Hello mentor  "}, format="json")
        assert sent.status_code == status.HTTP_201_CREATED
        assert sent.data["content"] == "Hello mentor"
        assert sent.data["sender_role"] == "founder"
        assert sent.data["mine"] is True

        # Mentor sees one unread message
        unread = client_for(mentor.user).get("/api/v1/messaging/unread/")
        assert unread.data["unread"] == 1
        inbox = client_for(mentor.user).get(THREADS)
        assert inbox.data["threads"][0]["unread"] == 1
        assert inbox.data["threads"][0]["viewer_role"] == "mentor"

        # Founder has nothing unread yet
        assert client_for(founder).get("/api/v1/messaging/unread/").data["unread"] == 0

        # Mentor opens and marks read, then replies
        read = client_for(mentor.user).post(f"{THREADS}{thread_id}/read/")
        assert read.status_code == 200
        assert client_for(mentor.user).get("/api/v1/messaging/unread/").data["unread"] == 0
        reply = client_for(mentor.user).post(msgs, {"content": "Welcome!"}, format="json")
        assert reply.data["sender_role"] == "mentor"
        assert reply.data["mine"] is True

        assert client_for(founder).get("/api/v1/messaging/unread/").data["unread"] == 1
        history = client_for(founder).get(msgs)
        assert [m["content"] for m in history.data["messages"]] == ["Hello mentor", "Welcome!"]
        assert [m["mine"] for m in history.data["messages"]] == [True, False]

    def test_polling_returns_only_newer_messages(self, founder, mentor):
        thread_id = open_thread(founder, mentor)
        msgs = f"{THREADS}{thread_id}/messages/"
        first = client_for(founder).post(msgs, {"content": "one"}, format="json").data["id"]
        client_for(founder).post(msgs, {"content": "two"}, format="json")

        newer = client_for(mentor.user).get(msgs, {"after": first})
        assert [m["content"] for m in newer.data["messages"]] == ["two"]
        none_left = client_for(mentor.user).get(msgs, {"after": newer.data["messages"][0]["id"]})
        assert none_left.data["messages"] == []

    def test_limit_returns_latest_messages_in_order(self, founder, mentor):
        thread_id = open_thread(founder, mentor)
        msgs = f"{THREADS}{thread_id}/messages/"
        for i in range(5):
            client_for(founder).post(msgs, {"content": f"m{i}"}, format="json")
        resp = client_for(founder).get(msgs, {"limit": 2})
        assert [m["content"] for m in resp.data["messages"]] == ["m3", "m4"]

    @pytest.mark.parametrize("content", ["", "   ", None])
    def test_empty_message_rejected(self, founder, mentor, content):
        thread_id = open_thread(founder, mentor)
        resp = client_for(founder).post(
            f"{THREADS}{thread_id}/messages/", {"content": content}, format="json"
        )
        assert resp.status_code == status.HTTP_400_BAD_REQUEST
        assert DirectMessage.objects.count() == 0

    def test_too_long_message_rejected(self, founder, mentor):
        thread_id = open_thread(founder, mentor)
        resp = client_for(founder).post(
            f"{THREADS}{thread_id}/messages/", {"content": "x" * 4001}, format="json"
        )
        assert resp.status_code == status.HTTP_400_BAD_REQUEST

    def test_cannot_message_deactivated_mentor(self, founder, mentor):
        thread_id = open_thread(founder, mentor)
        mentor.is_active = False
        mentor.save()
        resp = client_for(founder).post(
            f"{THREADS}{thread_id}/messages/", {"content": "hi"}, format="json"
        )
        assert resp.status_code == status.HTTP_403_FORBIDDEN

    def test_thread_list_only_shows_own_threads(self, founder, other_founder, mentor):
        open_thread(founder, mentor)
        assert len(client_for(founder).get(THREADS).data["threads"]) == 1
        assert client_for(other_founder).get(THREADS).data["threads"] == []

    def test_mentor_sees_only_their_threads(self, founder, mentor):
        other_mentor = make_mentor("Bo Other")
        open_thread(founder, mentor)
        open_thread(founder, other_mentor)
        assert len(client_for(mentor.user).get(THREADS).data["threads"]) == 1


@pytest.mark.django_db
class TestThreadPrivacy:
    def test_outsider_cannot_read_or_write(self, founder, other_founder, mentor):
        thread_id = open_thread(founder, mentor)
        client = client_for(other_founder)
        base = f"{THREADS}{thread_id}/"
        assert client.get(base).status_code == 404
        assert client.get(base + "messages/").status_code == 404
        assert client.post(base + "messages/", {"content": "hi"}, format="json").status_code == 404
        assert client.post(base + "read/").status_code == 404

    def test_other_mentor_cannot_read_thread(self, founder, mentor):
        thread_id = open_thread(founder, mentor)
        intruder = make_mentor("Eve Intruder")
        assert client_for(intruder.user).get(f"{THREADS}{thread_id}/").status_code == 404

    def test_mentor_gets_founder_context_without_contact_details(self, founder, mentor):
        thread_id = open_thread(founder, mentor)
        resp = client_for(mentor.user).get(f"{THREADS}{thread_id}/")
        profile = resp.data["founder_profile"]
        assert profile["startup_name"] == "PayFast"
        assert profile["sector"] == "technology"
        assert "email" not in profile and "phone" not in profile
        assert "founder@example.com" not in str(resp.data)

    def test_founder_does_not_get_founder_context(self, founder, mentor):
        thread_id = open_thread(founder, mentor)
        resp = client_for(founder).get(f"{THREADS}{thread_id}/")
        assert "founder_profile" not in resp.data


# ─────────────────────────────────────────────────────────────────────────────
# Mentor portal
# ─────────────────────────────────────────────────────────────────────────────

OVERVIEW = "/api/v1/mentor/overview/"
PROFILE = "/api/v1/mentor/profile/"


@pytest.mark.django_db
class TestMentorPortal:
    def test_overview_stats(self, founder, other_founder, mentor):
        t1 = open_thread(founder, mentor)
        open_thread(other_founder, mentor)
        client_for(founder).post(f"{THREADS}{t1}/messages/", {"content": "a"}, format="json")
        client_for(founder).post(f"{THREADS}{t1}/messages/", {"content": "b"}, format="json")

        resp = client_for(mentor.user).get(OVERVIEW)
        assert resp.status_code == 200
        assert resp.data["mentor"]["id"] == mentor.id
        assert resp.data["stats"]["mentees"] == 2
        assert resp.data["stats"]["unread_messages"] == 2
        assert resp.data["stats"]["messages_received"] == 2
        assert resp.data["stats"]["active_this_week"] == 1
        assert len(resp.data["recent_threads"]) == 2

    def test_overview_forbidden_for_founder_and_anonymous(self, founder):
        assert client_for(founder).get(OVERVIEW).status_code == 403
        assert APIClient().get(OVERVIEW).status_code == 401

    def test_mentor_role_without_profile_is_forbidden(self, db):
        orphan = User.objects.create_user(
            email="orphan@x.test", password="OrphanPass123!", full_name="Orphan", role="mentor"
        )
        assert client_for(orphan).get(OVERVIEW).status_code == 403

    def test_update_own_profile(self, mentor):
        resp = client_for(mentor.user).patch(
            PROFILE,
            {
                "bio": "New bio",
                "availability": "busy",
                "expertise": "Fundraising, GTM , ",
                "calendly_url": "https://calendly.com/ada",
            },
            format="json",
        )
        assert resp.status_code == 200
        mentor.refresh_from_db()
        assert mentor.bio == "New bio"
        assert mentor.availability == "busy"
        assert mentor.expertise == ["Fundraising", "GTM"]

    def test_admin_only_fields_are_not_editable(self, mentor):
        before = (mentor.rating, mentor.sector, mentor.is_active, mentor.notes)
        client_for(mentor.user).patch(
            PROFILE,
            {"rating": 1.0, "sector": "health", "is_active": False, "notes": "x", "name": "Hacked"},
            format="json",
        )
        mentor.refresh_from_db()
        assert (mentor.rating, mentor.sector, mentor.is_active, mentor.notes) == before
        assert mentor.name == "Ada Mentor"

    def test_invalid_availability_rejected(self, mentor):
        resp = client_for(mentor.user).patch(PROFILE, {"availability": "vacation"}, format="json")
        assert resp.status_code == 400
        assert "availability" in resp.data["field_errors"]

    def test_blank_bio_rejected(self, mentor):
        resp = client_for(mentor.user).patch(PROFILE, {"bio": "  "}, format="json")
        assert resp.status_code == 400


# ─────────────────────────────────────────────────────────────────────────────
# Admin: mentor login provisioning + route regression
# ─────────────────────────────────────────────────────────────────────────────


@pytest.mark.django_db
class TestAdminMentorAccount:
    def url(self, mentor):
        return f"/api/v1/admin/mentors/{mentor.id}/account/"

    def test_create_account_generates_password_and_can_login(self, admin_user):
        mentor = make_mentor("Zed Zero", with_account=False)
        resp = client_for(admin_user).post(self.url(mentor))
        assert resp.status_code == 200
        assert resp.data["has_account"] is True
        password = resp.data["temporary_password"]

        login = APIClient().post(
            "/api/v1/auth/login/",
            {"email": mentor.contact_email, "password": password},
            format="json",
        )
        assert login.status_code == 200, login.data
        assert login.data["user"]["role"] == "mentor"
        mentor.refresh_from_db()
        assert mentor.user.is_email_verified

    def test_explicit_password_is_validated_and_not_echoed(self, admin_user):
        mentor = make_mentor("Yan Why", with_account=False)
        weak = client_for(admin_user).post(self.url(mentor), {"password": "123"}, format="json")
        assert weak.status_code == 400
        ok = client_for(admin_user).post(self.url(mentor), {"password": "Str0ng-Pass-99"}, format="json")
        assert ok.status_code == 200
        assert "temporary_password" not in ok.data

    def test_email_belonging_to_a_founder_is_rejected(self, admin_user, founder):
        mentor = make_mentor("Xia Ex", with_account=False)
        resp = client_for(admin_user).post(
            self.url(mentor), {"email": founder.email}, format="json"
        )
        assert resp.status_code == 400
        founder.refresh_from_db()
        assert founder.role == "user"

    def test_reset_password_for_existing_account(self, admin_user, mentor):
        resp = client_for(admin_user).post(self.url(mentor))
        assert resp.status_code == 200
        assert "temporary_password" in resp.data
        mentor.user.refresh_from_db()
        assert mentor.user.check_password(resp.data["temporary_password"])

    def test_disable_account_blocks_messaging(self, admin_user, founder, mentor):
        thread_id = open_thread(founder, mentor)
        assert client_for(admin_user).delete(self.url(mentor)).status_code == 200
        mentor.user.refresh_from_db()
        assert not mentor.user.is_active
        # Public directory no longer offers in-app chat for this mentor
        listing = client_for(founder).get("/api/v1/mentors/")
        assert listing.data["mentors"][0]["can_message"] is False
        # and a fresh conversation cannot be opened
        other = make_mentor("Quin Other", with_account=False)
        assert client_for(founder).post(THREADS, {"mentor_id": other.id}, format="json").status_code == 400
        assert thread_id

    def test_non_admin_forbidden(self, founder, mentor):
        assert client_for(founder).post(self.url(mentor)).status_code == 403
        assert client_for(mentor.user).post(self.url(mentor)).status_code == 403

    def test_unknown_mentor_404(self, admin_user):
        assert client_for(admin_user).post("/api/v1/admin/mentors/99999/account/").status_code == 404

    def test_admin_list_shows_account_state(self, admin_user, mentor):
        make_mentor("Wes NoLogin", with_account=False)
        resp = client_for(admin_user).get("/api/v1/admin/mentors/")
        by_name = {m["name"]: m for m in resp.data["mentors"]}
        assert by_name["Ada Mentor"]["has_account"] is True
        assert by_name["Wes NoLogin"]["has_account"] is False

    def test_mentor_detail_routes_accept_integer_ids(self, admin_user, mentor):
        """Regression: these routes used <uuid:pk> and 404'd for integer ids."""
        client = client_for(admin_user)
        url = f"/api/v1/admin/mentors/{mentor.id}/"
        assert client.get(url).status_code == 200
        patched = client.patch(url, {"availability": "busy"}, format="json")
        assert patched.status_code == 200
        mentor.refresh_from_db()
        assert mentor.availability == "busy"

    def test_deleting_mentor_locks_their_login(self, admin_user, mentor):
        user = mentor.user
        assert client_for(admin_user).delete(f"/api/v1/admin/mentors/{mentor.id}/").status_code == 200
        user.refresh_from_db()
        assert not user.is_active


@pytest.mark.django_db
class TestPublicMentorDirectory:
    def test_can_message_flag(self, founder):
        make_mentor("Has Login")
        make_mentor("No Login", with_account=False)
        resp = client_for(founder).get("/api/v1/mentors/")
        flags = {m["name"]: m["can_message"] for m in resp.data["mentors"]}
        assert flags == {"Has Login": True, "No Login": False}


# ─────────────────────────────────────────────────────────────────────────────
# Notifications
# ─────────────────────────────────────────────────────────────────────────────


class TestMessageNotifications:
    def test_founder_message_notifies_mentor_and_emails_once(self, founder, mentor, mailoutbox):
        from apps.notifications.models import Notification

        thread_id = open_thread(founder, mentor)
        msgs = f"{THREADS}{thread_id}/messages/"

        client_for(founder).post(msgs, {"content": "First question"}, format="json")
        client_for(founder).post(msgs, {"content": "Second question"}, format="json")

        # One in-app notification per message...
        assert Notification.objects.filter(
            user=mentor.user, category="mentorship_message"
        ).count() == 2
        # ...but only the first unread message triggers an email.
        assert len(mailoutbox) == 1
        assert mailoutbox[0].to == [mentor.user.email]
        assert f"/mentor/messages?thread={thread_id}" in mailoutbox[0].body

    def test_mentor_reply_notifies_founder(self, founder, mentor, mailoutbox):
        from apps.notifications.models import Notification

        thread_id = open_thread(founder, mentor)
        msgs = f"{THREADS}{thread_id}/messages/"
        client_for(mentor.user).post(msgs, {"content": "Happy to help"}, format="json")

        assert Notification.objects.filter(user=founder, category="mentorship_message").count() == 1
        assert len(mailoutbox) == 1
        assert mailoutbox[0].to == [founder.email]
        assert f"/dashboard/messages?thread={thread_id}" in mailoutbox[0].body

    def test_notification_failure_does_not_block_message(self, founder, mentor, monkeypatch):
        def boom(*args, **kwargs):
            raise RuntimeError("mail down")

        monkeypatch.setattr("apps.messaging.notifications.send_email", boom)
        thread_id = open_thread(founder, mentor)
        resp = client_for(founder).post(
            f"{THREADS}{thread_id}/messages/", {"content": "Still delivered"}, format="json"
        )
        assert resp.status_code == status.HTTP_201_CREATED
        assert DirectMessage.objects.filter(thread_id=thread_id).count() == 1


# ─────────────────────────────────────────────────────────────────────────────
# Assigning a mentor profile to an email
# ─────────────────────────────────────────────────────────────────────────────

ASSIGN = "/api/v1/admin/mentors/{}/assign-email/"
REGISTER = "/api/v1/auth/register/"


def register_payload(email):
    return {
        "email": email,
        "full_name": "New Person",
        "password": "Str0ngPass!word",
        "password_confirm": "Str0ngPass!word",
    }


class TestAssignMentorEmail:
    def test_signup_with_assigned_email_becomes_mentor(self, admin_user):
        mentor = make_mentor(with_account=False)
        resp = client_for(admin_user).post(
            ASSIGN.format(mentor.id), {"email": "Ada.New@Example.com"}, format="json"
        )
        assert resp.status_code == status.HTTP_200_OK
        assert resp.data["pending_email"] == "ada.new@example.com"
        assert resp.data["has_account"] is False
        assert resp.data["linked_now"] is False

        reg = APIClient().post(REGISTER, register_payload("ada.new@example.com"), format="json")
        assert reg.status_code == status.HTTP_201_CREATED, reg.data
        assert reg.data["user"]["role"] == "mentor"
        assert reg.data["user"]["mentor_id"] == mentor.id

        mentor.refresh_from_db()
        assert mentor.user.email == "ada.new@example.com"
        assert mentor.invited_email == ""
        assert not mentor.user.is_staff and not mentor.user.is_superuser

    def test_existing_account_is_linked_immediately(self, admin_user, founder):
        mentor = make_mentor(with_account=False)
        resp = client_for(admin_user).post(
            ASSIGN.format(mentor.id), {"email": founder.email}, format="json"
        )
        assert resp.status_code == status.HTTP_200_OK
        assert resp.data["linked_now"] is True
        assert resp.data["has_account"] is True
        founder.refresh_from_db()
        assert founder.role == "mentor"
        mentor.refresh_from_db()
        assert mentor.user_id == founder.id

    def test_unrelated_signup_is_not_promoted(self, admin_user):
        mentor = make_mentor(with_account=False)
        client_for(admin_user).post(ASSIGN.format(mentor.id), {"email": "ada@x.io"}, format="json")
        reg = APIClient().post(REGISTER, register_payload("someone.else@x.io"), format="json")
        assert reg.data["user"]["role"] == "user"
        mentor.refresh_from_db()
        assert mentor.user_id is None and mentor.invited_email == "ada@x.io"

    def test_admins_cannot_be_assigned(self, admin_user):
        mentor = make_mentor(with_account=False)
        resp = client_for(admin_user).post(
            ASSIGN.format(mentor.id), {"email": admin_user.email}, format="json"
        )
        assert resp.status_code == status.HTTP_400_BAD_REQUEST
        admin_user.refresh_from_db()
        assert admin_user.is_superuser and admin_user.role != "mentor"

    def test_email_cannot_be_assigned_to_two_mentors(self, admin_user):
        a = make_mentor("Ada Mentor", with_account=False)
        b = make_mentor("Bola Mentor", with_account=False)
        admin = client_for(admin_user)
        assert admin.post(ASSIGN.format(a.id), {"email": "dup@x.io"}, format="json").status_code == 200
        resp = admin.post(ASSIGN.format(b.id), {"email": "DUP@x.io"}, format="json")
        assert resp.status_code == status.HTTP_400_BAD_REQUEST

    def test_cancel_pending_assignment(self, admin_user):
        mentor = make_mentor(with_account=False)
        admin = client_for(admin_user)
        admin.post(ASSIGN.format(mentor.id), {"email": "gone@x.io"}, format="json")
        resp = admin.delete(ASSIGN.format(mentor.id))
        assert resp.status_code == 200 and resp.data["pending_email"] == ""
        reg = APIClient().post(REGISTER, register_payload("gone@x.io"), format="json")
        assert reg.data["user"]["role"] == "user"

    def test_mentor_with_login_rejects_assignment(self, admin_user, mentor):
        resp = client_for(admin_user).post(
            ASSIGN.format(mentor.id), {"email": "new@x.io"}, format="json"
        )
        assert resp.status_code == status.HTTP_400_BAD_REQUEST

    def test_only_admins_can_assign(self, founder):
        mentor = make_mentor(with_account=False)
        resp = client_for(founder).post(ASSIGN.format(mentor.id), {"email": "x@x.io"}, format="json")
        assert resp.status_code == status.HTTP_403_FORBIDDEN

    def test_pending_email_shown_in_admin_list(self, admin_user):
        mentor = make_mentor(with_account=False)
        admin = client_for(admin_user)
        admin.post(ASSIGN.format(mentor.id), {"email": "wait@x.io"}, format="json")
        listing = admin.get("/api/v1/admin/mentors/")
        row = next(m for m in listing.data["mentors"] if m["id"] == str(mentor.id))
        assert row["pending_email"] == "wait@x.io"


# ─────────────────────────────────────────────────────────────────────────────
# Assigning a mentor role from User Management
# ─────────────────────────────────────────────────────────────────────────────


def user_mentor_url(user):
    return f"/api/v1/admin/users/{user.id}/mentor/"


class TestAdminUserMentor:
    def test_user_takes_over_existing_profile(self, admin_user, founder):
        profile = make_mentor("Ada Mentor", with_account=False)
        resp = client_for(admin_user).post(
            user_mentor_url(founder), {"mentor_id": profile.id}, format="json"
        )
        assert resp.status_code == status.HTTP_200_OK, resp.data
        assert resp.data["role"] == "mentor" and resp.data["mentor_id"] == str(profile.id)
        founder.refresh_from_db()
        profile.refresh_from_db()
        assert founder.role == "mentor" and profile.user_id == founder.id

        me = client_for(founder).get("/api/v1/mentor/overview/")
        assert me.status_code == status.HTTP_200_OK

    def test_create_new_profile_from_user(self, admin_user, founder):
        resp = client_for(admin_user).post(user_mentor_url(founder), {"create": True}, format="json")
        assert resp.status_code == status.HTTP_200_OK, resp.data
        profile = Mentor.objects.get(user=founder)
        assert profile.name == "Fola Founder" and profile.contact_email == founder.email

    def test_requires_a_choice(self, admin_user, founder):
        resp = client_for(admin_user).post(user_mentor_url(founder), {}, format="json")
        assert resp.status_code == status.HTTP_400_BAD_REQUEST

    def test_profile_with_login_cannot_be_taken(self, admin_user, founder, mentor):
        resp = client_for(admin_user).post(
            user_mentor_url(founder), {"mentor_id": mentor.id}, format="json"
        )
        assert resp.status_code == status.HTTP_400_BAD_REQUEST

    def test_admin_cannot_be_made_mentor(self, admin_user):
        resp = client_for(admin_user).post(user_mentor_url(admin_user), {"create": True}, format="json")
        assert resp.status_code == status.HTTP_400_BAD_REQUEST
        admin_user.refresh_from_db()
        assert admin_user.is_superuser

    def test_suspended_user_stays_suspended(self, admin_user, founder):
        founder.is_active = False
        founder.save()
        client_for(admin_user).post(user_mentor_url(founder), {"create": True}, format="json")
        founder.refresh_from_db()
        assert founder.role == "mentor" and founder.is_active is False

    def test_remove_mentor_role_keeps_profile_and_history(self, admin_user, founder, mentor):
        thread_id = open_thread(founder, mentor)
        client_for(founder).post(f"{THREADS}{thread_id}/messages/", {"content": "Hi"}, format="json")
        resp = client_for(admin_user).delete(user_mentor_url(mentor.user))
        assert resp.status_code == status.HTTP_200_OK
        assert resp.data["role"] == "user" and resp.data["mentor_id"] is None
        mentor.refresh_from_db()
        assert mentor.user_id is None
        assert DirectMessage.objects.filter(thread_id=thread_id).count() == 1

    def test_remove_role_from_non_mentor_fails(self, admin_user, founder):
        resp = client_for(admin_user).delete(user_mentor_url(founder))
        assert resp.status_code == status.HTTP_400_BAD_REQUEST

    def test_users_list_shows_mentor_link(self, admin_user, mentor):
        listing = client_for(admin_user).get("/api/v1/admin/users/")
        row = next(u for u in listing.data["users"] if u["email"] == mentor.user.email)
        assert row["role"] == "mentor" and row["mentor_id"] == str(mentor.id)

    def test_changing_role_via_patch_unlinks_mentor(self, admin_user, mentor):
        resp = client_for(admin_user).patch(
            f"/api/v1/admin/users/{mentor.user.id}/", {"role": "user"}, format="json"
        )
        assert resp.status_code == status.HTTP_200_OK
        mentor.refresh_from_db()
        assert mentor.user_id is None

    def test_only_admins_can_assign(self, founder, other_founder):
        resp = client_for(founder).post(user_mentor_url(other_founder), {"create": True}, format="json")
        assert resp.status_code == status.HTTP_403_FORBIDDEN
