# app/models/__init__.py
# ──────────────────────────────────────────────────────────────
# Import order matters — SQLAlchemy must see tables before any
# foreign keys that reference them are resolved.
#
#   1. GroupMembers  — association table, no model dependencies
#   2. FriendRequest — only references User by string (safe)
#   3. GroupChat     — depends on GroupMembers
#   4. Message       — depends on User + GroupChat
#   5. User          — depends on FriendRequest + GroupMembers
# ──────────────────────────────────────────────────────────────

from .GroupMembers import group_members
from .FriendRequest import FriendRequest
from .GroupChat import GroupChat
from .Message import Message
from .User import User

__all__ = [
    "group_members",
    "FriendRequest",
    "GroupChat",
    "Message",
    "User",
]