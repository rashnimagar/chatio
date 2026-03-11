from ..extensions import db
from flask_login import UserMixin
from .FriendRequest import FriendRequest
from .GroupMembers import group_members
from datetime import datetime

class User(db.Model, UserMixin):
    __tablename__ = "users"

    id         = db.Column(db.Integer, primary_key=True)
    username   = db.Column(db.String(50),  unique=True, nullable=False)
    email      = db.Column(db.String(120), unique=True, nullable=False)
    password   = db.Column(db.String(255), nullable=False)               # bcrypt hash
    avatar_url = db.Column(db.String(300), nullable=True)
    bio        = db.Column(db.Text,        nullable=True)
    is_online  = db.Column(db.Boolean,     default=False,         nullable=False)
    last_seen  = db.Column(db.DateTime,    default=datetime.utcnow, nullable=False)
    created_at = db.Column(db.DateTime,    default=datetime.utcnow, nullable=False)

    # ── Relationships ────────────────────────────────────────
    sent_requests = db.relationship(
        "FriendRequest",
        foreign_keys="FriendRequest.sender_id",
        back_populates="sender",
        lazy="dynamic"
    )
    received_requests = db.relationship(
        "FriendRequest",
        foreign_keys="FriendRequest.receiver_id",
        back_populates="receiver",
        lazy="dynamic"
    )
    # foreign_keys required — Message has two FKs pointing to User
    messages = db.relationship(
        "Message",
        foreign_keys="Message.sender_id",
        back_populates="sender",
        lazy="dynamic"
    )
    groups = db.relationship(
        "GroupChat",
        secondary=group_members,
        back_populates="members"
    )

    # ── Indexes ───────────────────────────────────────────────
    __table_args__ = (
        # username and email already have UNIQUE constraints which auto-create indexes.
        # Additional indexes for frequent queries:

        # Filter online users (e.g. show online friends)
        db.Index("ix_users_is_online", "is_online"),

        # Sort or filter users by registration date
        db.Index("ix_users_created_at", "created_at"),
    )

    # ── Helper methods ────────────────────────────────────────
    def get_friends(self):
        """Return list of User objects who are confirmed friends."""
        accepted_sent = FriendRequest.query.filter_by(
            sender_id=self.id, status="accepted"
        ).all()
        accepted_received = FriendRequest.query.filter_by(
            receiver_id=self.id, status="accepted"
        ).all()

        friend_ids = (
            [r.receiver_id for r in accepted_sent] +
            [r.sender_id   for r in accepted_received]
        )
        return User.query.filter(User.id.in_(friend_ids)).all()

    def is_friend_with(self, other_user):
        """Return True if this user and other_user are confirmed friends."""
        return any(f.id == other_user.id for f in self.get_friends())

    def pending_request_with(self, other_user):
        """Return the pending FriendRequest between these two users, or None."""
        return FriendRequest.query.filter(
            db.or_(
                db.and_(
                    FriendRequest.sender_id   == self.id,
                    FriendRequest.receiver_id == other_user.id,
                ),
                db.and_(
                    FriendRequest.sender_id   == other_user.id,
                    FriendRequest.receiver_id == self.id,
                ),
            ),
            FriendRequest.status == "pending"
        ).first()

    def mark_online(self):
        self.is_online = True
        db.session.commit()

    def mark_offline(self):
        self.is_online = False
        self.last_seen = datetime.utcnow()
        db.session.commit()

    def __repr__(self):
        return f"<User {self.username}>"