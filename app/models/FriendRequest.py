from ..extensions import db
from datetime import datetime


class FriendRequest(db.Model):
    __tablename__ = "friend_requests"

    id          = db.Column(db.Integer, primary_key=True)
    sender_id   = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    receiver_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    status      = db.Column(db.String(20), nullable=False, default="pending")
    # status options: 'pending' | 'accepted' | 'rejected'
    created_at  = db.Column(db.DateTime, default=datetime.utcnow, nullable=False)

    # ── Relationships ────────────────────────────────────────
    sender   = db.relationship("User", foreign_keys=[sender_id],   back_populates="sent_requests")
    receiver = db.relationship("User", foreign_keys=[receiver_id], back_populates="received_requests")

    # ── Indexes & Constraints ─────────────────────────────────
    __table_args__ = (
        # Fetch all requests sent by a user (e.g. show outgoing requests)
        db.Index("ix_friend_requests_sender_id", "sender_id"),

        # Fetch all requests received by a user (e.g. show incoming requests)
        db.Index("ix_friend_requests_receiver_id", "receiver_id"),

        # Fetch pending requests for a specific receiver — most common query
        db.Index("ix_friend_requests_receiver_status", "receiver_id", "status"),

        # Prevent duplicate requests between the same two users
        db.UniqueConstraint("sender_id", "receiver_id", name="uq_friend_request"),
    )

    def __repr__(self):
        return f"<FriendRequest {self.sender_id} → {self.receiver_id} [{self.status}]>"