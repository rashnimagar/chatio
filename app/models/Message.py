from ..extensions import db
from datetime import datetime


class Message(db.Model):
    __tablename__ = "messages"

    id          = db.Column(db.Integer, primary_key=True)
    content     = db.Column(db.Text, nullable=True)
    file_url = db.Column(db.String(512), nullable=True)
    file_type = db.Column(db.String(100), nullable=True)
    file_name = db.Column(db.String(100), nullable=True)
    sender_id   = db.Column(db.Integer, db.ForeignKey("users.id"),       nullable=False)
    receiver_id = db.Column(db.Integer, db.ForeignKey("users.id"),       nullable=True)
    group_id    = db.Column(db.Integer, db.ForeignKey("group_chats.id"), nullable=True)
    is_read     = db.Column(db.Boolean, default=False, nullable=False)
    is_deleted  = db.Column(db.Boolean, default=False, nullable=False)
    timestamp   = db.Column(db.DateTime, default=datetime.utcnow, nullable=False)

    # ── Relationships ────────────────────────────────────────
    # foreign_keys must be explicit — two FKs point to the same User table
    sender   = db.relationship("User",      foreign_keys=[sender_id],   back_populates="messages")
    receiver = db.relationship("User",      foreign_keys=[receiver_id])
    group    = db.relationship("GroupChat", back_populates="messages")

    # ── Indexes & Constraints ─────────────────────────────────
    __table_args__ = (
        # Fetch full DM conversation between two users sorted by time
        # covers queries like: WHERE sender_id=X AND receiver_id=Y ORDER BY timestamp
        db.Index("ix_dm_conversation", "sender_id", "receiver_id", "timestamp"),

        # Fetch all messages in a group sorted by time
        # covers: WHERE group_id=X ORDER BY timestamp
        db.Index("ix_group_messages", "group_id", "timestamp"),

        # Count or fetch unread DMs for a user
        # covers: WHERE receiver_id=X AND is_read=False
        db.Index("ix_unread_messages", "receiver_id", "is_read"),

        # Ensure message targets either a user (DM) or a group, never both/neither
        db.CheckConstraint(
            "(receiver_id IS NOT NULL AND group_id IS NULL) OR "
            "(receiver_id IS NULL     AND group_id IS NOT NULL)",
            name="chk_message_target"
        ),
    )

    # ── Properties ───────────────────────────────────────────
    @property
    def is_group_message(self):
        return self.group_id is not None

    # ── Soft delete ───────────────────────────────────────────
    def soft_delete(self):
        self.is_deleted = True
        self.content    = "This message was deleted."
        db.session.commit()

    # ── Serializer ────────────────────────────────────────────
    def to_dict(self):
        return {
            "id": self.id,
            "content": self.content if not self.is_deleted else "This message was deleted.",
            "file_url": self.file_url,
            "file_type": self.file_type,
            "file_name": self.file_name,
            "timestamp": self.timestamp.isoformat() + "Z",
            "sender_id": self.sender_id,
            "sender": self.sender.username,
            "receiver_id": self.receiver_id,
            "group_id": self.group_id,
            "is_read": self.is_read,
            "is_deleted": self.is_deleted,
        }

    def __repr__(self):
        dest = f"group:{self.group_id}" if self.group_id else f"user:{self.receiver_id}"
        return f"<Message {self.sender_id} → {dest}>"