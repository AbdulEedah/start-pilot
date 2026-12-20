"""
Views for founder <-> mentor messaging.

Endpoints (mounted under /api/v1/messaging/):
    GET  threads/                      - Inbox for the current user (founder or mentor).
    POST threads/                      - Founder opens a thread with a mentor.
    GET  threads/<id>/                 - One thread (mentors also get founder context).
    GET  threads/<id>/messages/        - Messages; ?after=<id> for polling.
    POST threads/<id>/messages/        - Send a message.
    POST threads/<id>/read/            - Mark the thread read for the caller.
    GET  unread/                       - Total unread count (for nav badges).

The same endpoints serve both sides of a conversation; what a caller sees is
decided by which side of the thread they are on.
"""
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from . import services
from .permissions import MessagingThrottle
from .serializers import (
    SendMessageSerializer,
    StartThreadSerializer,
    present_message,
    present_thread,
)


class _MessagingView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [MessagingThrottle]


class ThreadListCreateView(_MessagingView):
    def get(self, request):
        threads = services.threads_for(request.user)
        return Response(
            {"threads": [present_thread(t, request.user) for t in threads]}
        )

    def post(self, request):
        serializer = StartThreadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        thread, created = services.get_or_create_thread(
            request.user, serializer.validated_data["mentor_id"]
        )
        # Re-fetch with relations for presentation.
        thread = services.get_thread_for(request.user, thread.pk)
        return Response(
            present_thread(thread, request.user),
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class ThreadDetailView(_MessagingView):
    def get(self, request, thread_id):
        thread = services.get_thread_for(request.user, thread_id)
        return Response(present_thread(thread, request.user, include_context=True))


class ThreadMessagesView(_MessagingView):
    def get(self, request, thread_id):
        thread = services.get_thread_for(request.user, thread_id)
        try:
            after = int(request.query_params.get("after", 0)) or None
        except ValueError:
            after = None
        try:
            limit = int(request.query_params.get("limit", services.DEFAULT_PAGE_SIZE))
        except ValueError:
            limit = services.DEFAULT_PAGE_SIZE

        messages = services.list_messages(thread, after, limit)
        return Response(
            {"messages": [present_message(m, request.user) for m in messages]}
        )

    def post(self, request, thread_id):
        thread = services.get_thread_for(request.user, thread_id)
        serializer = SendMessageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        message = services.send_message(
            thread, request.user, serializer.validated_data["content"]
        )
        return Response(
            present_message(message, request.user), status=status.HTTP_201_CREATED
        )


class ThreadReadView(_MessagingView):
    def post(self, request, thread_id):
        thread = services.get_thread_for(request.user, thread_id)
        services.mark_read(thread, request.user)
        return Response({"unread": 0})


class UnreadCountView(_MessagingView):
    def get(self, request):
        return Response({"unread": services.unread_total(request.user)})
