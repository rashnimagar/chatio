"""
app/chat/group_routes.py
Registered onto the chat blueprint via:  from . import group_routes  (bottom of routes.py)
"""
from flask import request, jsonify, current_app
from flask_login import login_required, current_user
from flask_socketio import emit, join_room, leave_room
from sqlalchemy import insert, delete, update, select, and_
from ..extensions import socketio, db
from ..models import User, Message
from ..models.GroupChat import GroupChat
from ..models.GroupMembers import group_members
from . import chat
import os, uuid
from datetime import datetime


# ────────────────────────────────────────────────────────
#  HELPERS
# ────────────────────────────────────────────────────────

def group_room(gid):
    return f"group_{gid}"


def _get(group_id):
    """Return non-deleted group or None."""
    return GroupChat.query.filter_by(id=group_id, is_deleted=False).first()


AVATAR_EXTS = {"png", "jpg", "jpeg", "gif", "webp"}


# ════════════════════════════════════════════════════════
#  LIST / CREATE
# ════════════════════════════════════════════════════════

@chat.route("/groups", methods=["GET"])
@login_required
def list_groups():
    uid = current_user.id
    user_groups = (
        GroupChat.query
        .join(group_members, GroupChat.id == group_members.c.group_id)
        .filter(group_members.c.user_id == uid, GroupChat.is_deleted == False)
        .all()
    )

    result = []
    for g in user_groups:
        last = (
            Message.query
            .filter_by(group_id=g.id, is_deleted=False)
            .order_by(Message.timestamp.desc())
            .first()
        )
        d = g.to_dict(viewer_id=uid)
        d["last_message"] = last.to_dict() if last else None
        result.append(d)

    result.sort(
        key=lambda x: (x["last_message"]["timestamp"]
                       if x["last_message"] else x["created_at"]),
        reverse=True,
    )
    return jsonify(result)


@chat.route("/groups", methods=["POST"])
@login_required
def create_group():
    data        = request.get_json(force=True)
    name        = (data.get("name") or "").strip()
    description = (data.get("description") or "").strip()
    member_ids  = [int(x) for x in data.get("member_ids", [])]

    if not name:
        return jsonify({"error": "Name is required"}), 400

    friend_ids = {f.id for f in current_user.get_friends()}
    member_ids = [mid for mid in member_ids if mid in friend_ids]

    g = GroupChat(
        name=name[:100],
        description=description[:255] or None,
        created_by=current_user.id,
    )
    db.session.add(g)
    db.session.flush()  # get g.id before commit

    all_ids = list({current_user.id} | set(member_ids))
    for uid in all_ids:
        role = "admin" if uid == current_user.id else "member"
        db.session.execute(
            insert(group_members).values(
                user_id=uid, group_id=g.id,
                role=role, joined_at=datetime.utcnow(),
            )
        )

    db.session.commit()

    d = g.to_dict(viewer_id=current_user.id)
    for uid in all_ids:
        socketio.emit("added_to_group", d, room=f"user_{uid}")

    return jsonify(d), 201


# ════════════════════════════════════════════════════════
#  GET / UPDATE / DELETE
# ════════════════════════════════════════════════════════

@chat.route("/groups/<int:group_id>", methods=["GET"])
@login_required
def get_group(group_id):
    g = _get(group_id)
    if not g or not g.is_member(current_user.id):
        return jsonify({"error": "Not found"}), 404
    d = g.to_dict(viewer_id=current_user.id)
    d["members"] = g.members_dict()
    return jsonify(d)


@chat.route("/groups/<int:group_id>", methods=["PATCH"])
@login_required
def update_group(group_id):
    g = _get(group_id)
    if not g or not g.is_admin(current_user):
        return jsonify({"error": "Not allowed"}), 403

    data = request.get_json(force=True)
    if "name" in data:
        name = (data["name"] or "").strip()
        if not name:
            return jsonify({"error": "Name required"}), 400
        g.name = name[:100]
    if "description" in data:
        g.description = (data["description"] or "")[:255] or None

    db.session.commit()
    d = g.to_dict(viewer_id=current_user.id)
    socketio.emit("group_updated", d, room=group_room(group_id))
    return jsonify(d)


@chat.route("/groups/<int:group_id>/avatar", methods=["POST"])
@login_required
def upload_group_avatar(group_id):
    g = _get(group_id)
    if not g or not g.is_admin(current_user):
        return jsonify({"error": "Not allowed"}), 403

    file = request.files.get("avatar")
    if not file or not file.filename:
        return jsonify({"error": "No file"}), 400

    ext = file.filename.rsplit(".", 1)[-1].lower()
    if ext not in AVATAR_EXTS:
        return jsonify({"error": "Invalid type"}), 400

    filename = f"group_{group_id}_{uuid.uuid4().hex}.{ext}"
    save_dir  = os.path.join(current_app.config["UPLOAD_FOLDER"])
    os.makedirs(save_dir, exist_ok=True)
    file.save(os.path.join(save_dir, filename))

    g.avatar_url = filename
    db.session.commit()

    d = g.to_dict(viewer_id=current_user.id)
    socketio.emit("group_updated", d, room=group_room(group_id))
    return jsonify({"avatar": filename})


@chat.route("/groups/<int:group_id>", methods=["DELETE"])
@login_required
def delete_group(group_id):
    g = _get(group_id)
    if not g or not g.is_admin(current_user):
        return jsonify({"error": "Not allowed"}), 403

    socketio.emit("group_deleted", {"group_id": group_id},
                  room=group_room(group_id))
    g.soft_delete()
    return jsonify({"ok": True})


# ════════════════════════════════════════════════════════
#  MEMBERS
# ════════════════════════════════════════════════════════

@chat.route("/groups/<int:group_id>/members", methods=["POST"])
@login_required
def add_members(group_id):
    g = _get(group_id)
    if not g or not g.is_admin(current_user):
        return jsonify({"error": "Not allowed"}), 403

    data       = request.get_json(force=True)
    member_ids = [int(x) for x in data.get("member_ids", [])]
    friend_ids = {f.id for f in current_user.get_friends()}

    added = []
    for uid in member_ids:
        if uid not in friend_ids or g.is_member(uid):
            continue
        db.session.execute(
            insert(group_members).values(
                user_id=uid, group_id=group_id,
                role="member", joined_at=datetime.utcnow(),
            )
        )
        added.append(uid)

    if added:
        db.session.commit()
        db.session.expire(g)
        mems = g.members_dict()
        socketio.emit("group_members_updated",
                      {"group_id": group_id, "members": mems},
                      room=group_room(group_id))
        d = g.to_dict(viewer_id=current_user.id)
        for uid in added:
            socketio.emit("added_to_group", d, room=f"user_{uid}")

    return jsonify({"added": added})


@chat.route("/groups/<int:group_id>/members/<int:user_id>", methods=["DELETE"])
@login_required
def remove_member(group_id, user_id):
    g = _get(group_id)
    if not g:
        return jsonify({"error": "Not found"}), 404
    if not g.is_admin(current_user) and user_id != current_user.id:
        return jsonify({"error": "Not allowed"}), 403
    if not g.is_member(user_id):
        return jsonify({"error": "Not a member"}), 404

    db.session.execute(
        delete(group_members).where(
            and_(group_members.c.group_id == group_id,
                 group_members.c.user_id  == user_id)
        )
    )
    db.session.commit()
    db.session.expire(g)

    mems = g.members_dict()
    socketio.emit("group_members_updated",
                  {"group_id": group_id, "members": mems},
                  room=group_room(group_id))
    socketio.emit("removed_from_group",
                  {"group_id": group_id},
                  room=f"user_{user_id}")
    return jsonify({"ok": True})


@chat.route("/groups/<int:group_id>/members/<int:user_id>/promote", methods=["POST"])
@login_required
def promote_member(group_id, user_id):
    g = _get(group_id)
    if not g or not g.is_admin(current_user):
        return jsonify({"error": "Not allowed"}), 403
    if not g.is_member(user_id):
        return jsonify({"error": "Not a member"}), 404

    db.session.execute(
        update(group_members)
        .where(and_(group_members.c.group_id == group_id,
                    group_members.c.user_id  == user_id))
        .values(role="admin")
    )
    db.session.commit()
    db.session.expire(g)

    mems = g.members_dict()
    socketio.emit("group_members_updated",
                  {"group_id": group_id, "members": mems},
                  room=group_room(group_id))
    return jsonify({"ok": True})


# ════════════════════════════════════════════════════════
#  MESSAGES
# ════════════════════════════════════════════════════════

@chat.route("/groups/<int:group_id>/messages", methods=["GET"])
@login_required
def get_group_messages(group_id):
    g = _get(group_id)
    if not g or not g.is_member(current_user.id):
        return jsonify({"error": "Not found"}), 404
    return jsonify([m.to_dict() for m in g.get_active_messages()])


# ════════════════════════════════════════════════════════
#  SOCKET — ROOMS
# ════════════════════════════════════════════════════════

@chat.route("/groups/<int:group_id>/call_history", methods=["GET"])
@login_required
def get_group_call_history(group_id):
    """Return persisted completed group call logs from DB."""
    from ..models.GroupCallLog import GroupCallLog
    g = _get(group_id)
    if not g or not g.is_member(current_user.id):
        return jsonify([]), 403
    logs = (
        GroupCallLog.query
        .filter_by(group_id=group_id, status="completed")
        .order_by(GroupCallLog.started_at.asc())
        .all()
    )
    return jsonify([log.to_dict() for log in logs])


@socketio.on("join_group")
def handle_join_group(data):
    if not current_user.is_authenticated:
        return
    gid = data.get("group_id")
    g   = GroupChat.query.filter_by(id=gid, is_deleted=False).first()
    if g and g.is_member(current_user.id):
        join_room(group_room(gid))


@socketio.on("leave_group")
def handle_leave_group(data):
    leave_room(group_room(data.get("group_id")))


# ════════════════════════════════════════════════════════
#  SOCKET — MESSAGING
# ════════════════════════════════════════════════════════

@socketio.on("send_group_message")
def handle_group_message(data):
    if not current_user.is_authenticated:
        return

    gid     = int(data.get("group_id"))
    content = (data.get("content") or "").strip()

    g = GroupChat.query.filter_by(id=gid, is_deleted=False).first()
    if not g or not g.is_member(current_user.id):
        return

    msg = Message(
        sender_id=current_user.id,
        group_id=gid,
        content=content or None,
        file_url=data.get("file_url"),
        file_type=data.get("file_type"),
        file_name=data.get("file_name"),
    )
    db.session.add(msg)
    db.session.commit()

    payload = msg.to_dict()

    reply_to_id = data.get("reply_to_id")
    if reply_to_id:
        orig = Message.query.get(int(reply_to_id))
        if orig and orig.group_id == gid and not orig.is_deleted:
            payload["reply_to"] = {
                "id":      orig.id,
                "sender":  orig.sender.username,
                "content": orig.content or (orig.file_name or "📎 File"),
            }

    emit("new_group_message", payload, room=group_room(gid))