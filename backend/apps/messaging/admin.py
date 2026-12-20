from django.contrib import admin

from .models import DirectMessage, MentorThread


class DirectMessageInline(admin.TabularInline):
    model = DirectMessage
    extra = 0
    readonly_fields = ("sender", "content", "created_at")
    can_delete = False


@admin.register(MentorThread)
class MentorThreadAdmin(admin.ModelAdmin):
    list_display = ("id", "founder", "mentor", "founder_unread", "mentor_unread", "last_message_at")
    search_fields = ("founder__email", "founder__full_name", "mentor__name")
    inlines = [DirectMessageInline]


@admin.register(DirectMessage)
class DirectMessageAdmin(admin.ModelAdmin):
    list_display = ("id", "thread", "sender", "created_at")
    search_fields = ("content", "sender__email")
