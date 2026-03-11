from datetime import datetime
from flask_login import current_user
from ..extensions import db
from ..models import User, Message


# ── Helper ────────────────────────────────────────────────────
def check_current_user():
    if not current_user.is_authenticated:
        return
    

def dm_room(uid1, uid2):
    """
    Canonical DM room name.
    Always smaller ID first so both users land in the same room
    regardless of who initiates the conversation.
    """
    return f"dm_{min(uid1, uid2)}_{max(uid1, uid2)}"


# ── Message logic ─────────────────────────────────────────────
def get_messages(sender_id, receiver_id):
    """
    Fetch full message history between two users, ordered oldest first.
    Returns a list of dicts ready to jsonify.
    """
    messages = Message.query.filter(
        db.or_(
            db.and_(
                Message.sender_id   == sender_id,
                Message.receiver_id == receiver_id
            ),
            db.and_(
                Message.sender_id   == receiver_id,
                Message.receiver_id == sender_id
            )
        )
    ).order_by(Message.timestamp.asc()).all()

    return [m.to_dict() for m in messages]


def save_message(sender_id, receiver_id, content=None,
                 file_url=None, file_type=None, file_name=None):
    if not content and not file_url:
        return None, "Empty message"

    # Normalise — None → '' so NOT NULL is never violated
    if content is None:
        content = ''

    sender   = User.query.get(sender_id)
    receiver = User.query.get(receiver_id)
    if not sender or not receiver:
        return None, "Invalid users"
    if not sender.is_friend_with(receiver):
        return None, "Not friends"

    msg = Message(
        sender_id   = sender_id,
        receiver_id = receiver_id,
        content     = content,
        file_url    = file_url,
        file_type   = file_type,
        file_name   = file_name,
    )
    db.session.add(msg)
    db.session.commit()
    return msg, None


def mark_messages_read(sender_id, receiver_id):
    """
    Mark all unread messages from sender to receiver as read.
    Call this when a user opens a conversation.
    """
    Message.query.filter_by(
        sender_id   = sender_id,
        receiver_id = receiver_id,
        is_read     = False
    ).update({"is_read": True})
    db.session.commit()


def get_unread_count(user_id):
    """
    Return total unread message count for a user across all conversations.
    Useful for notification badges.
    """
    return Message.query.filter_by(
        receiver_id = user_id,
        is_read     = False
    ).count()


def get_conversations(user_id):
    """
    Return a list of recent conversations for a user.
    Each entry contains the friend and the last message.
    Ordered by most recent message first.
    """
    friends = User.query.get(user_id).get_friends()
    conversations = []

    for friend in friends:
        last_msg = Message.query.filter(
            db.or_(
                db.and_(Message.sender_id   == user_id,
                        Message.receiver_id == friend.id),
                db.and_(Message.sender_id   == friend.id,
                        Message.receiver_id == user_id)
            )
        ).order_by(Message.timestamp.desc()).first()

        unread = Message.query.filter_by(
            sender_id   = friend.id,
            receiver_id = user_id,
            is_read     = False
        ).count()

        conversations.append({
            "friend":   friend,
            "last_msg": last_msg,
            "unread":   unread
        })

    # Sort by last message timestamp, most recent first
    conversations.sort(
        key     = lambda c: c["last_msg"].timestamp if c["last_msg"] else datetime.min,
        reverse = True
    )

    return conversations


# ── User presence logic ───────────────────────────────────────
def set_user_online(user_id):
    """Mark a user as online. Called on socket connect."""
    user = User.query.get(user_id)
    if user:
        user.is_online = True
        db.session.commit()


def set_user_offline(user_id):
    """Mark a user as offline and update last_seen. Called on socket disconnect."""
    user = User.query.get(user_id)
    if user:
        user.is_online = False
        user.last_seen = datetime.utcnow()
        db.session.commit()