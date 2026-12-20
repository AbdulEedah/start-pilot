from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("admin_panel", "0005_mentor_role"),
    ]

    operations = [
        migrations.AddField(
            model_name="mentor",
            name="invited_email",
            field=models.EmailField(
                blank=True,
                default="",
                help_text="Whoever signs up with this email becomes this mentor automatically.",
                max_length=254,
                verbose_name="assigned login email",
            ),
        ),
    ]
