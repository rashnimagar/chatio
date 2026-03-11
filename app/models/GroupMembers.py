from ..extensions import db

# ──────────────────────────────────────────────────────────────
# Group membership association table
# Defined first — imported by both User and GroupChat
# ──────────────────────────────────────────────────────────────
group_members = db.Table(
    "group_members",
    db.Column("user_id",   db.Integer, db.ForeignKey("users.id"),       primary_key=True),
    db.Column("group_id",  db.Integer, db.ForeignKey("group_chats.id"), primary_key=True),
    db.Column("role",      db.String(20), nullable=False, default="member"),  # 'admin' | 'member'
    db.Column("joined_at", db.DateTime, default=db.func.current_timestamp()),

    # Index to quickly fetch all groups a user belongs to
    db.Index("ix_group_members_user_id",  "user_id"),
    # Index to quickly fetch all members of a group
    db.Index("ix_group_members_group_id", "group_id"),
)