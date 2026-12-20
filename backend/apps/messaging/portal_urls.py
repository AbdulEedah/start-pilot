"""URL patterns for the mentor portal, mounted at /api/v1/mentor/."""
from django.urls import path

from .portal_views import MentorOverviewView, MentorProfileView

app_name = "mentor_portal"

urlpatterns = [
    path("overview/", MentorOverviewView.as_view(), name="overview"),
    path("profile/", MentorProfileView.as_view(), name="profile"),
]
