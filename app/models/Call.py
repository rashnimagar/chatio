from ..extensions import db
from datetime import datetime

class CallLog(db.Model):
    __tablename__ = "call_logs"

    id = db.Column(db.Integer, primary_key=True)
    caller_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    receiver_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    call_type = db.Column(db.String(10), nullable=False)  # audio | video
    status = db.Column(db.String(20), nullable=False, default="missed")  # missed | decliined | completed
    duration = db.Column(db.Integer, nullable=True)  # seconds; Null untill call ends
    started_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)
    ended_at = db.Column(db.DateTime, nullable=True)

    #  relationships
    caller = db.relationship("User", foreign_keys=[caller_id], backref="calls_made")
    receiver = db.relationship("User", foreign_keys=[receiver_id], backref="calls_received")

    #  indexes
    __table_args__ = (
        # fetching call history for a user (as caller or receiver) sorted by time
        db.Index("ix_call_caller", "caller_id", "started_at"),
        db.Index("ix_call_receiver", "receiver_id", "started_at")
    )

    #  properties
    @property
    def formatted_duration(self):
        """Return 'mm:ss' string or None."""
        if self.duration is None:
            return None
        m, s = divmod(self.duration, 60)
        return f"{m}:{s:02d}"
    
    #  serializer
    def to_dict(self, viewer_id=None):
        """
        viewer_id - the user looking at the log.
        Determines direction: 'outgoing' vs 'incoming'.
        """

        direction = None
        if viewer_id is not None:
            direction = "outgoing" if self.caller_id == viewer_id else "incoming"

        other = self.receiver if (viewer_id and self.caller_id == viewer_id) else self.caller

        return {
            "id": self.id,
            "call_type": self.call_type,
            "status": self.status,
            "direction": direction,
            "duration": self.duration,
            "duration_fmt": self.formatted_duration,
            "started_at": self.started_at.isoformat() + "Z",
            "ended_at": self.ended_at.isoformat() + "Z" if self.ended_at else None,
            "other_user": {
                "id": other.id,
                "username": other.username,
                "avatar": other.avatar_url or "default-avatar.jpg"
            }
        }
    
    def __repr__(self):
        return f"<CallLog {self.caller_id} - {self.receiver_id} [{self.call_type}] {self.status}>"