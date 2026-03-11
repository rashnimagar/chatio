"""
app/models/GroupCallLog.py

One row per group call. Written on call_start (status="active"),
updated on call_end (status="completed", duration filled in).
"""
from datetime import datetime
from ..extensions import db


class GroupCallLog(db.Model):
    __tablename__ = "group_call_logs"

    id           = db.Column(db.Integer, primary_key=True)
    group_id     = db.Column(db.Integer, db.ForeignKey("group_chats.id"),
                             nullable=False, index=True)
    initiator_id = db.Column(db.Integer, db.ForeignKey("users.id"),
                             nullable=False)
    call_type    = db.Column(db.String(10),  nullable=False, default="audio")
    status       = db.Column(db.String(20),  nullable=False, default="active")
    duration     = db.Column(db.Integer,     nullable=True)   # seconds
    started_at   = db.Column(db.DateTime,    nullable=False,
                             default=datetime.utcnow)
    ended_at     = db.Column(db.DateTime,    nullable=True)

    initiator = db.relationship("User",      foreign_keys=[initiator_id],
                                lazy="joined")
    group     = db.relationship("GroupChat", foreign_keys=[group_id],
                                lazy="select")

    def to_dict(self):
        return {
            "log_id":       self.id,
            "group_id":     self.group_id,
            "initiator":    self.initiator.username if self.initiator else "Unknown",
            "initiator_id": self.initiator_id,
            "call_type":    self.call_type,
            "status":       self.status,
            "duration":     self.duration,
            "started_at":   self.started_at.isoformat() if self.started_at else None,
            "ended_at":     self.ended_at.isoformat()   if self.ended_at   else None,
        }