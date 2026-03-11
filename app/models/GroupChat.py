from ..extensions import db
from .GroupMembers import group_members
from datetime import datetime
from sqlalchemy import select


class GroupChat(db.Model):
    __tablename__ = "group_chats"

    id          = db.Column(db.Integer, primary_key=True)
    name        = db.Column(db.String(100), nullable=False)
    description = db.Column(db.String(255), nullable=True)
    avatar_url  = db.Column(db.String(256), nullable=True)  # group profile picture
    created_by  = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    created_at  = db.Column(db.DateTime, default=datetime.utcnow, nullable=False)
    is_deleted  = db.Column(db.Boolean, default=False, nullable=False)

    # ── Relationships ────────────────────────────────────────
    creator  = db.relationship("User",    foreign_keys=[created_by])
    members  = db.relationship("User",    secondary=group_members, back_populates="groups")
    messages = db.relationship("Message", back_populates="group", lazy="dynamic",
                               cascade="all, delete-orphan")

    # ── Indexes ───────────────────────────────────────────────
    __table_args__ = (
        db.Index("ix_group_chats_created_by", "created_by"),
        db.Index("ix_group_chats_is_deleted",  "is_deleted"),
    )

    # ── Helpers ───────────────────────────────────────────────
    def is_member(self, user_id):
        """Check if a user_id is in this group."""
        return any(u.id == user_id for u in self.members)

    def is_admin(self, user):
        """Creator is always admin.
        Other members are admin if their role in group_members = 'admin'."""
        if self.created_by == user.id:
            return True
        row = db.session.execute(
            select(group_members.c.role).where(
                group_members.c.group_id == self.id,
                group_members.c.user_id  == user.id,
            )
        ).first()
        return row is not None and row.role == "admin"

    def get_active_messages(self):
        """Return only non-deleted messages ordered by timestamp."""
        return self.messages.filter_by(is_deleted=False).order_by("timestamp").all()

    def soft_delete(self):
        self.is_deleted = True
        db.session.commit()

    # ── Serializers ───────────────────────────────────────────
    def to_dict(self, viewer_id=None):
        """Lightweight dict for list views and socket events."""
        viewer_is_admin = False
        if viewer_id is not None:
            from ..models import User
            u = User.query.get(viewer_id)
            viewer_is_admin = self.is_admin(u) if u else False

        return {
            "id":           self.id,
            "name":         self.name,
            "description":  self.description or "",
            "avatar":       self.avatar_url,
            "created_by":   self.created_by,
            "created_at":   self.created_at.isoformat() + "Z",
            "member_count": len(self.members),
            "is_admin":     viewer_is_admin,
        }

    def members_dict(self):
        """Full member list with roles and online status for the sidebar."""
        rows = db.session.execute(
            select(
                group_members.c.user_id,
                group_members.c.role,
                group_members.c.joined_at,
            ).where(group_members.c.group_id == self.id)
        ).all()

        role_map   = {r.user_id: r.role      for r in rows}
        joined_map = {r.user_id: r.joined_at for r in rows}

        result = []
        for u in self.members:
            role = "admin" if self.created_by == u.id else role_map.get(u.id, "member")
            jat  = joined_map.get(u.id, self.created_at)
            result.append({
                "user_id":   u.id,
                "username":  u.username,
                "avatar":    u.avatar_url or "default-avatar.jpg",
                "is_admin":  role == "admin",
                "is_online": u.is_online,
                "joined_at": jat.isoformat() + "Z" if jat else None,
            })
        return result

    def __repr__(self):
        return f"<GroupChat #{self.id} '{self.name}'>"