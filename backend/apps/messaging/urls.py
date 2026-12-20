"""URL patterns for founder <-> mentor messaging, mounted at /api/v1/messaging/."""
from django.urls import path

from .views import (
    ThreadDetailView,
    ThreadListCreateView,
    ThreadMessagesView,
    ThreadReadView,
    UnreadCountView,
)

app_name = "messaging"

urlpatterns = [
    path("threads/", ThreadListCreateView.as_view(), name="threads"),
    path("threads/<int:thread_id>/", ThreadDetailView.as_view(), name="thread-detail"),
    path("threads/<int:thread_id>/messages/", ThreadMessagesView.as_view(), name="thread-messages"),
    path("threads/<int:thread_id>/read/", ThreadReadView.as_view(), name="thread-read"),
    path("unread/", UnreadCountView.as_view(), name="unread"),
]
