from flask import request, jsonify, current_app
from flask_login import login_required, current_user
from flask_socketio import emit, join_room, leave_room
from werkzeug.utils import secure_filename
from ..extensions import socketio, db
from ..models import User
from . import chat
import os, uuid
from datetime import datetime
from ..models.Call import CallLog
from ..models.GroupCallLog import GroupCallLog
from .services import (
    check_current_user,
    dm_room,
    get_messages,
    save_message,
    mark_messages_read,
    set_user_online,
    set_user_offline,
)


# ════════════════════════════════════════════════════════════
# HTTP ROUTES
# ════════════════════════════════════════════════════════════

@chat.route('/messages/<int:friend_id>')
@login_required
def fetch_messages(friend_id):
    friend = User.query.get_or_404(friend_id)

    if not current_user.is_friend_with(friend):
        return jsonify({"error": "Not friends"}), 403

    # Mark their messages to us as read when we open the conversation
    mark_messages_read(sender_id=friend_id, receiver_id=current_user.id)

    messages = get_messages(current_user.id, friend_id)
    return jsonify(messages)


@chat.route('/calls/history/<int:friend_id>')
@login_required
def call_history_with_friend(friend_id):
    uid  = current_user.id
    logs = (
        CallLog.query
        .filter(
            db.or_(
                db.and_(CallLog.caller_id == uid,         CallLog.receiver_id == friend_id),
                db.and_(CallLog.caller_id == friend_id,   CallLog.receiver_id == uid),
            )
        )
        .order_by(CallLog.started_at.asc())
        .all()
    )
    return jsonify([log.to_dict(viewer_id=uid) for log in logs])


# ════════════════════════════════════════════════════════════
# SOCKET.IO EVENTS
# ════════════════════════════════════════════════════════════

@socketio.on("connect")
def handle_connect():
    if not current_user.is_authenticated:
        return False  # reject connection

    join_room(f"user_{current_user.id}")  # personal room for targeted events
    set_user_online(current_user.id)


@socketio.on("disconnect")
def handle_disconnect():
    check_current_user()

    set_user_offline(current_user.id)


@socketio.on("join_room")
def handle_join(data):
    check_current_user()

    friend_id = data.get("friend_id")
    if not friend_id:
        return

    join_room(dm_room(current_user.id, friend_id))


@socketio.on("leave_room")
def handle_leave(data):
    check_current_user()

    friend_id = data.get("friend_id")
    if not friend_id:
        return

    leave_room(dm_room(current_user.id, friend_id))


@socketio.on("send_message")
def handle_send_message(data):
    check_current_user()

    receiver_id = data.get("receiver_id")
    content     = data.get("content", "")

    message, error = save_message(
        sender_id   = current_user.id,
        receiver_id = receiver_id,
        content     = content
    )

    if error:
        emit("error", {"msg": error})
        return

    emit("new_message", message.to_dict(), room=dm_room(current_user.id, receiver_id))

# socket events for calling
@socketio.on("call_user")
def handle_call(data):
    check_current_user()
    receiver_id = int(data.get("receiver_id"))
    call_type   = data.get("call_type", "audio")

    log = CallLog(
        caller_id   = current_user.id,
        receiver_id = receiver_id,
        call_type   = call_type,
        status      = "missed",
        started_at  = datetime.utcnow(),
    )
    db.session.add(log)
    db.session.commit()

    emit("incoming_call", {
        "from_user_id":  current_user.id,
        "from_username": current_user.username,
        "from_avatar":   current_user.avatar_url or "default-avatar.jpg",
        "call_type":     call_type,
        "call_log_id":   log.id,
    }, room=f"user_{receiver_id}")

@socketio.on("accept_call")
def handle_accept(data):
    check_current_user()
    call_log_id = data.get("call_log_id")
    if call_log_id:
        log = CallLog.query.get(int(call_log_id))
        if log:
            log.status = "completed"
            db.session.commit()
    emit("call_accepted", {
        "by_user_id":  current_user.id,
        "call_log_id": call_log_id,
    }, room=f"user_{data.get('caller_id')}")

@socketio.on("reject_call")
def handle_reject(data):
    check_current_user()
    call_log_id = data.get("call_log_id")
    if call_log_id:
        log = CallLog.query.get(int(call_log_id))
        if log:
            log.status   = "declined"
            log.ended_at = datetime.utcnow()
            db.session.commit()
    emit("call_rejected", {
        "by_username": current_user.username,
        "call_log_id": call_log_id,
        "call_type":   data.get("call_type", "audio"),
    }, room=f"user_{data.get('caller_id')}")

@socketio.on("end_call")
def handle_end(data):
    check_current_user()
    call_log_id  = data.get("call_log_id")
    duration_sec = int(data.get("duration") or 0)
    if call_log_id:
        log = CallLog.query.get(int(call_log_id))
        if log and log.status != "declined":
            log.ended_at = datetime.utcnow()
            log.duration = duration_sec
            log.status   = "completed"
            db.session.commit()
    emit("call_ended", {
        "call_log_id": call_log_id,
        "duration":    duration_sec,
        "call_type":   data.get("call_type", "audio"),
    }, room=f"user_{data.get('receiver_id')}")

# In-memory group call tracking
_active_group_calls = {}

@socketio.on("group_call_start")
def handle_group_call_start(data):
    check_current_user()
    group_id  = data.get("group_id")
    call_type = data.get("call_type", "audio")

    from ..models.GroupChat import GroupChat
    from ..models.GroupMembers import group_members
    from sqlalchemy import select as sa_select

    group = GroupChat.query.filter_by(id=group_id, is_deleted=False).first()
    if not group:
        return

    rows = db.session.execute(
        sa_select(group_members.c.user_id).where(group_members.c.group_id == group_id)
    ).fetchall()
    member_ids = [r[0] for r in rows]

    # Persist to DB so history survives restarts
    call_log = GroupCallLog(
        group_id     = group_id,
        initiator_id = current_user.id,
        call_type    = call_type,
        status       = "active",
        started_at   = datetime.utcnow(),
    )
    db.session.add(call_log)
    db.session.commit()

    _active_group_calls[group_id] = {
        "log_id":       call_log.id,
        "started_at":   call_log.started_at,
        "call_type":    call_type,
        "initiator":    current_user.username,
        "initiator_id": current_user.id,
    }

    for uid in member_ids:
        if uid != current_user.id:
            emit("incoming_group_call", {
                "group_id":      group_id,
                "group_name":    group.name,
                "group_avatar":  group.avatar_url or None,
                "from_user_id":  current_user.id,
                "from_username": current_user.username,
                "from_avatar":   current_user.avatar_url or "default-avatar.jpg",
                "call_type":     call_type,
                "member_count":  len(member_ids),
            }, room=f"user_{uid}")


@socketio.on("group_call_joined")
def handle_group_call_joined(data):
    check_current_user()
    group_id     = data.get("group_id")
    existing_ids = data.get("existing_ids", [])
    for uid in existing_ids:
        emit("group_peer_joined", {
            "new_user_id":  current_user.id,
            "new_username": current_user.username,
            "new_avatar":   current_user.avatar_url or "default-avatar.jpg",
            "group_id":     group_id,
        }, room=f"user_{uid}")


@socketio.on("group_call_left")
def handle_group_call_left(data):
    check_current_user()
    group_id   = data.get("group_id")
    notify_ids = data.get("notify_ids", [])

    for uid in notify_ids:
        emit("group_peer_left", {
            "user_id":  current_user.id,
            "group_id": group_id,
        }, room=f"user_{uid}")

    if not notify_ids and group_id in _active_group_calls:
        call_info = _active_group_calls.pop(group_id)
        duration  = int((datetime.utcnow() - call_info["started_at"]).total_seconds())

        # Finalize the DB record
        log_id = call_info.get("log_id")
        if log_id:
            log = GroupCallLog.query.get(log_id)
            if log:
                log.status   = "completed"
                log.duration = duration
                log.ended_at = datetime.utcnow()
                db.session.commit()

        # Emit to group room — frontend deduplicates by log_id
        from .group_routes import group_room
        emit("group_call_history", {
            "log_id":     log_id,
            "group_id":   group_id,
            "call_type":  call_info["call_type"],
            "initiator":  call_info["initiator"],
            "duration":   duration,
            "status":     "completed",
            "started_at": call_info["started_at"].isoformat(),
        }, room=group_room(group_id))


@socketio.on("group_call_declined")
def handle_group_call_declined(data):
    check_current_user()
    emit("group_call_decline_ack", {
        "by_username": current_user.username,
    }, room=f"user_{data.get('caller_id')}")


#WebRTC signaling - just forwarding between peers
@socketio.on("webrtc_offer")
def handle_offer(data):
    emit("webrtc_offer", {
        "offer": data.get("offer"),
        "from_user_id": current_user.id
    }, room=f"user_{data.get('receiver_id')}")

@socketio.on("webrtc_answer")
def handle_answer(data):
    emit("webrtc_answer", {
        "answer": data.get("answer")
    }, room=f"user_{data.get('caller_id')}")

@socketio.on("ice_candidate")
def handle_ice(data):
    emit("ice_candidate", {
        "candidate": data.get("candidate"),
        "from_user_id": current_user.id
    }, room=f"user_{data.get('receiver_id')}")


# for uploading files/photos/videos
ALLOWED_EXTENSIONS = {
    'png', 'jpg', 'jpeg', 'gif', 'webp', # images
    'mp4', 'mov', 'webm', # video
    'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt' # files
}
MAX_FILE_MB = 20

def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS

@chat.route('/upload_media', methods=['POST'])
@login_required
def upload_media():
    file = request.files.get('file')
    if not file or not file.filename:
        return jsonify({'error': 'No file'}), 400
    
    if not allowed_file(file.filename):
        return jsonify({'error': 'File type not allowed'}), 400
    
    # size check
    file.seek(0, 2)
    size_mb = file.tell() / (1024 * 1024)
    file.seek(0)
    if size_mb > MAX_FILE_MB:
        return jsonify({'error': f'File exceeds {MAX_FILE_MB}'}), 400
    
    ext = file.filename.rsplit('.', 1)[1].lower()
    unique_name = f"{uuid.uuid4().hex}.{ext}"
    save_dir = os.path.join(current_app.config['MEDIA_UPLOAD_FOLDER'])
    os.makedirs(save_dir, exist_ok=True)
    file.save(os.path.join(save_dir, unique_name))

    url = f"/static/uploads/upload_media/{unique_name}"
    return jsonify({'url': url, 'name': secure_filename(file.filename), 'ext': ext})


@socketio.on('send_media')
def handle_send_media(data):
    check_current_user()

    receiver_id = data.get('receiver_id')

    # Force int in case JS sends a string
    try:
        receiver_id = int(receiver_id)
    except (TypeError, ValueError):
        emit('error', {'msg': 'Invalid receiver'})
        return

    message, error = save_message(
        sender_id   = current_user.id,
        receiver_id = receiver_id,
        file_url    = data.get('file_url'),
        file_type   = data.get('file_type'),
        file_name   = data.get('file_name'),
    )

    if error:
        emit('error', {'msg': error})
        return

    emit('receive_media', message.to_dict(), room=f"user_{receiver_id}")

from . import group_routes  # noqa