"use strict";

// NOTE: formatTime is defined in utils.js (loaded first).
// It uses toLocaleTimeString() with no locale argument so the browser
// automatically displays time in the visitor's local timezone —
// e.g. Nepal shows "01:36 AM", New York shows "3:51 PM", etc.

// ── Tablet: right sidebar overlay helpers ─────────────
function isTablet() {
  return window.innerWidth > 768 && window.innerWidth <= 1024;
}

function openProfileSidebar() {
  if (!isTablet()) return;
  const sidebar = document.querySelector(".sidebar-right");
  if (!sidebar) return;
  sidebar.classList.add("is-open");

  let overlay = document.querySelector(".sidebar-right-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.className = "sidebar-right-overlay";
    overlay.addEventListener("click", closeProfileSidebar);
    document.body.appendChild(overlay);
  }
  overlay.classList.add("active");
}

function closeProfileSidebar() {
  const sidebar = document.querySelector(".sidebar-right");
  if (sidebar) sidebar.classList.remove("is-open");
  const overlay = document.querySelector(".sidebar-right-overlay");
  if (overlay) overlay.classList.remove("active");
}

// Close tablet sidebar on resize to desktop
window.addEventListener("resize", function () {
  if (!isTablet()) closeProfileSidebar();
});

// ── Friend Search ──────────────────────────────────────
function filterFriends(val) {
  const q = val.toLowerCase();
  document.querySelectorAll(".friend-item").forEach((item) => {
    item.classList.toggle(
      "hidden",
      !item.dataset.name.toLowerCase().includes(q),
    );
  });
}

// ── Select Friend ──────────────────────────────────────
document.querySelectorAll(".friend-item").forEach((item) => {
  item.addEventListener("click", () => selectFriend(item));
});

async function selectFriend(item) {
  if (currentFriendId)
    socket.emit("leave_room", { friend_id: currentFriendId });

  document
    .querySelectorAll(".friend-item")
    .forEach((i) => i.classList.remove("active"));
  item.classList.add("active");

  currentFriendId = parseInt(item.dataset.id, 10);
  const friendName = item.dataset.name;
  const friendOnline = item.dataset.online === "true";
  const friendBio = item.dataset.bio;
  const friendAvatar = item.dataset.avatar;
  const pipColor = friendOnline ? "var(--online)" : "var(--offline)";
  const statusText = friendOnline ? "Online" : "Offline";
  const statusClass = friendOnline ? "status-online" : "status-offline";

  socket.emit("join_room", { friend_id: currentFriendId });

  // Chat header
  el("chat-header").innerHTML = `
    <button class="mobile-back-btn" onclick="mobileView('friends')" title="Back">
      <i class="bi bi-arrow-left"></i>
    </button>
    <div class="chat-topbar-tap-area" onclick="if(typeof mobileView==='function' && window.innerWidth<=768){mobileView('profile')}else if(window.innerWidth>768&&window.innerWidth<=1024){openProfileSidebar()}">
      <div class="avatar-wrap">
        <img src="${friendAvatar}" width="36" height="36"
             style="border-radius:50%;object-fit:cover;"
             onerror="this.src='/static/uploads/profile/default-avatar.jpg'"
             alt="${escHtml(friendName)}" />
        <span class="pip" style="background:${pipColor};width:11px;height:11px;"></span>
      </div>
      <div style="min-width:0;">
        <div class="topbar-name">${escHtml(friendName)}</div>
        <small class="${statusClass}" style="font-size:.72rem;">${statusText}</small>
      </div>
    </div>
    <div class="ms-auto d-flex gap-2">
      <button class="call-btn audio" onclick="startCall('audio')" title="Audio Call">
        <i class="bi bi-telephone-fill"></i>
      </button>
      <button class="call-btn video" onclick="startCall('video')" title="Video Call">
        <i class="bi bi-camera-video-fill"></i>
      </button>
    </div>`;

  // Enable input
  const fileInput = el("fileInput");
  const uploadBtn = document.querySelector(".upload-btn");
  const msgInput = el("message-input");
  const sendBtn = el("send-btn");
  fileInput.disabled = false;
  uploadBtn.classList.remove("disabled");
  msgInput.disabled = false;
  sendBtn.disabled = false;
  msgInput.placeholder = `Message ${friendName}…`;
  msgInput.focus();
  if (typeof mobileView === "function") mobileView("chat");

  // Load messages + call history merged chronologically
  el("chat-messages").innerHTML =
    `<div class="loading-state"><div class="spinner"></div></div>`;

  try {
    const fid = currentFriendId;
    const [msgs, callLogs] = await Promise.all([
      fetch(`/chat/messages/${fid}`).then((r) => {
        if (!r.ok) throw new Error();
        return r.json();
      }),
      fetch(`/chat/calls/history/${fid}`).then((r) => (r.ok ? r.json() : [])),
    ]);

    // Unified timeline sorted by time
    const timeline = [];
    msgs.forEach((m) =>
      timeline.push({ _type: "msg", _ts: new Date(m.timestamp), data: m }),
    );
    (callLogs || []).forEach((cl) =>
      timeline.push({ _type: "call", _ts: new Date(cl.started_at), data: cl }),
    );
    timeline.sort((a, b) => a._ts - b._ts);

    const box = el("chat-messages");
    box.innerHTML = "";

    if (!timeline.length) {
      box.innerHTML = `
        <div class="empty-chat">
          <i class="bi bi-chat"></i>
          <p>No messages yet. Say hi! 👋</p>
        </div>`;
    } else {
      let lastDateStr = null;
      timeline.forEach(({ _type, _ts, data }) => {
        const dateStr = _ts.toDateString();
        if (dateStr !== lastDateStr) {
          const sep = document.createElement("div");
          sep.className = "date-sep";
          sep.textContent = formatDateSep(_ts.toISOString());
          box.appendChild(sep);
          lastDateStr = dateStr;
        }
        if (_type === "msg") {
          appendMessage(data);
        } else {
          appendCallBubble({
            call_type: data.call_type,
            status: data.status,
            direction: data.direction,
            duration: data.duration,
            timestamp: data.started_at,
          });
        }
      });
    }
  } catch (err) {
    console.error("Load chat error:", err);
    el("chat-messages").innerHTML = `
      <div class="empty-chat">
        <i class="bi bi-exclamation-circle" style="color:var(--danger);opacity:0.6;"></i>
        <p>Failed to load messages. Please try again.</p>
      </div>`;
  }

  // Right sidebar — rebuild so switching from group never leaves stale markup
  el("profile-empty").style.display = "none";
  const profileContent = el("profile-content");
  profileContent.style.display = "flex";
  profileContent.innerHTML = `
    <button class="mobile-profile-back" onclick="mobileView('chat')" title="Back">
      <i class="bi bi-arrow-left"></i>
    </button>
    <div class="profile-header">
      <div class="profile-avatar-wrap">
        <img id="profile-avatar" src="${escHtml(friendAvatar)}" alt="${escHtml(friendName)}"
             onerror="this.src='/static/uploads/profile/default-avatar.jpg'" />
        <span id="profile-pip" class="pip" style="background:${pipColor}"></span>
      </div>
      <div class="profile-name" id="profile-name">${escHtml(friendName)}</div>
      <small id="profile-status" class="${statusClass}" style="font-size:0.75rem">${statusText}</small>
    </div>
    <div class="profile-body">
      <p class="section-label">About</p>
      <p class="profile-bio-text" id="profile-bio">${escHtml(friendBio)}</p>
      <hr class="profile-divider" />
      <p class="section-label">Actions</p>
      <a id="profile-view-link" href="/auth/profile/${currentFriendId}" class="btn-outline-accent">
        <i class="bi bi-person"></i> View Full Profile
      </a>
    </div>`;
}

// ── Append Message Bubble ──────────────────────────────
function appendMessage(msg) {
  const box = el("chat-messages");
  const isMine = msg.sender_id === currentUserId;

  const row = document.createElement("div");
  row.className = `msg-row ${isMine ? "mine" : "theirs"}`;

  const ts = document.createElement("span");
  ts.className = "msg-time";
  ts.textContent = formatTime(msg.timestamp);

  const bubble = document.createElement("div");

  // Media message
  if (msg.file_url) {
    bubble.className = "msg-bubble msg-bubble--media";

    if (msg.file_type && msg.file_type.startsWith("image/")) {
      bubble.innerHTML = `
        <a href="${msg.file_url}" target="_blank" rel="noopener">
          <img src="${msg.file_url}" class="chat-media-img"
               alt="Image" loading="lazy" />
        </a>`;
    } else if (msg.file_type && msg.file_type.startsWith("video/")) {
      bubble.innerHTML = `
        <video controls class="chat-media-video" preload="metadata">
          <source src="${msg.file_url}" type="${msg.file_type}">
        </video>`;
    } else {
      bubble.appendChild(fileFallback(msg.file_name || "File", msg.file_url));
    }

    // Text message
  } else {
    bubble.className = "msg-bubble";
    bubble.textContent = msg.content;
  }

  row.appendChild(isMine ? ts : bubble);
  row.appendChild(isMine ? bubble : ts);
  box.appendChild(row);
  box.scrollTop = box.scrollHeight;
}

// ── Call History Bubble ───────────────────────────────
function appendCallBubble({
  call_type,
  status,
  direction,
  duration,
  timestamp,
}) {
  const box = el("chat-messages");
  const isOut = direction === "outgoing"; // caller side → mine (right)
  const missed = status === "missed" || status === "declined";
  const isVideo = call_type === "video";
  const side = isOut ? "mine" : "theirs";
  const mod = missed ? "missed" : "completed";

  let iconClass;
  if (missed)
    iconClass = isOut ? "bi-telephone-x-fill" : "bi-telephone-missed-fill";
  else if (isVideo) iconClass = "bi-camera-video-fill";
  else iconClass = "bi-telephone-fill";

  let label;
  if (missed && !isOut) label = "Missed Call";
  else if (missed && isOut) label = "No Answer";
  else label = (isVideo ? "Video" : "Audio") + " Call";

  const sub =
    !missed && duration
      ? formatDuration(duration)
      : isVideo
        ? "Video call"
        : "Audio call";

  const row = document.createElement("div");
  row.className = `msg-row ${side}`;

  // suppress the outer msg-time — time is inside the bubble
  const ts = document.createElement("span");
  ts.className = "msg-time";
  ts.style.display = "none";

  const bubble = document.createElement("div");
  bubble.className = `call-bubble call-bubble--${mod} call-bubble--${side}`;
  bubble.innerHTML = `
    <div class="call-bubble-icon"><i class="bi ${iconClass}"></i></div>
    <div class="call-bubble-body">
      <span class="call-bubble-label">${label}</span>
      <span class="call-bubble-dur">${sub}</span>
    </div>
    <span class="call-bubble-time">${formatTime(timestamp)}</span>`;

  row.appendChild(isOut ? ts : bubble);
  row.appendChild(isOut ? bubble : ts);
  box.appendChild(row);
  box.scrollTop = box.scrollHeight;
}

function formatDuration(secs) {
  if (!secs) return "0:00";
  const m = Math.floor(secs / 60);
  const s = String(secs % 60).padStart(2, "0");
  return `${m}:${s}`;
}

// ── Send Message ───────────────────────────────────────
async function sendMessage() {
  if (typeof currentGroupId !== "undefined" && currentGroupId) return;
  const input = el("message-input");
  const content = input.value.trim();
  if (!content || !currentFriendId) return;
  socket.emit("send_message", { receiver_id: currentFriendId, content });
  input.value = "";
  input.focus();
}

// ── Receive Message ────────────────────────────────────
socket.on("new_message", (msg) => {
  if (typeof currentGroupId !== "undefined" && currentGroupId) return;
  if (!currentFriendId) return;
  if (msg.sender_id !== currentFriendId && msg.sender_id !== currentUserId)
    return;

  const emptyEl = document.querySelector("#chat-messages .empty-chat");
  if (emptyEl) emptyEl.remove();

  appendMessage(msg);
});

// ── File Upload & Preview ──────────────────────────────
const ALLOWED_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "video/mp4",
  "video/mov",
  "video/webm",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain",
];
const MAX_MB = 20;

document.addEventListener("change", async function (e) {
  if (e.target.id !== "fileInput") return;
  const file = e.target.files[0];
  if (!file) return;

  // Validate type
  if (!ALLOWED_TYPES.includes(file.type)) {
    showUploadError("File type not supported.");
    e.target.value = "";
    return;
  }

  // Validate size
  if (file.size > MAX_MB * 1024 * 1024) {
    showUploadError(`File exceeds ${MAX_MB}MB limit.`);
    e.target.value = "";
    return;
  }

  await sendFile(file);
  e.target.value = "";
});

async function sendFile(file) {
  if (typeof currentGroupId !== "undefined" && currentGroupId) return;
  if (!currentFriendId) return;

  // Show uploading bubble
  const tempId = `upload-${Date.now()}`;
  appendUploadingBubble(tempId, file);

  const formData = new FormData();
  formData.append("file", file);
  formData.append("receiver_id", currentFriendId);

  try {
    const res = await fetch("/chat/upload_media", {
      method: "POST",
      body: formData,
    });
    if (!res.ok) throw new Error("Upload failed");
    const data = await res.json();

    // Replace uploading bubble with real one
    removeUploadingBubble(tempId);
    appendMediaBubble({
      file_url: data.url,
      file_type: file.type,
      file_name: data.name,
      sender_id: currentUserId,
      timestamp: new Date().toISOString(),
    });

    socket.emit("send_media", {
      receiver_id: currentFriendId,
      file_url: data.url,
      file_type: file.type,
      file_name: data.name,
    });
  } catch (e) {
    removeUploadingBubble(tempId);
    showUploadError("Upload failed. Please try again.");
  }
}

// ── Receive media from socket ──────────────────────────
socket.on("receive_media", (data) => {
  if (!currentFriendId) return;
  if (data.sender_id !== currentFriendId) return;
  appendMediaBubble(data);
});

// ── Build media bubble ─────────────────────────────────
function appendMediaBubble(data) {
  const box = el("chat-messages");
  const isMine = data.sender_id === currentUserId;

  const row = document.createElement("div");
  row.className = `msg-row ${isMine ? "mine" : "theirs"}`;

  const ts = document.createElement("span");
  ts.className = "msg-time";
  ts.textContent = formatTime(data.timestamp);

  const bubble = document.createElement("div");
  bubble.className = "msg-bubble msg-bubble--media";

  if (data.file_type.startsWith("image/")) {
    bubble.innerHTML = `
      <a href="${data.file_url}" target="_blank" rel="noopener">
        <img src="${data.file_url}" class="chat-media-img"
             alt="Image" loading="lazy"
             onerror="this.replaceWith(fileFallback('${escHtml(data.file_name)}','${data.file_url}'))" />
      </a>`;
  } else if (data.file_type.startsWith("video/")) {
    bubble.innerHTML = `
      <video controls class="chat-media-video" preload="metadata">
        <source src="${data.file_url}" type="${data.file_type}">
      </video>`;
  } else {
    bubble.appendChild(fileFallback(data.file_name, data.file_url));
  }

  row.appendChild(isMine ? ts : bubble);
  row.appendChild(isMine ? bubble : ts);
  box.appendChild(row);
  box.scrollTop = box.scrollHeight;
}

// ── File download chip ─────────────────────────────────
function fileFallback(name, url) {
  const chip = document.createElement("a");
  chip.href = url;
  chip.target = "_blank";
  chip.rel = "noopener";
  chip.className = "chat-file-chip";

  const ext = name.split(".").pop().toUpperCase();
  chip.innerHTML = `
    <span class="chat-file-icon"><i class="bi bi-file-earmark-text"></i></span>
    <span class="chat-file-info">
      <span class="chat-file-name">${escHtml(name)}</span>
      <span class="chat-file-ext">${ext} · Download</span>
    </span>`;
  return chip;
}

// ── Uploading placeholder bubble ───────────────────────
function appendUploadingBubble(id, file) {
  const box = el("chat-messages");

  const row = document.createElement("div");
  row.className = "msg-row mine";
  row.id = id;

  const bubble = document.createElement("div");
  bubble.className = "msg-bubble msg-bubble--uploading";
  bubble.innerHTML = `
    <div class="upload-progress">
      <div class="upload-spinner"></div>
      <span>${escHtml(file.name)}</span>
    </div>`;

  row.appendChild(bubble);
  box.appendChild(row);
  box.scrollTop = box.scrollHeight;
}

function removeUploadingBubble(id) {
  el(id)?.remove();
}

// ── Upload error toast ─────────────────────────────────
function showUploadError(msg) {
  const toast = document.createElement("div");
  toast.className = "upload-toast";
  toast.textContent = msg;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}

// ═══════════════════════════════════════════════════════
//  GROUP CALL HISTORY — merged timeline, dedup, persist
// ═══════════════════════════════════════════════════════

// Tracks log_ids already rendered this session to prevent duplicates.
// Cleared each time a new group is opened via loadGroupChatTimeline().
const _renderedGroupCallLogIds = new Set();

/**
 * Render one group-call system pill in the chat.
 * Safe to call multiple times with the same log_id — deduped by Set.
 */
function appendGroupCallSystem(log) {
  const { log_id, call_type, initiator, duration, started_at } = log;

  // Dedup: same event can arrive from socket AND from HTTP history load
  if (log_id != null) {
    if (_renderedGroupCallLogIds.has(log_id)) return;
    _renderedGroupCallLogIds.add(log_id);
  }

  const box = el("chat-messages");
  if (!box) return;

  const isVideo = call_type === "video";
  const icon = isVideo ? "bi-camera-video-fill" : "bi-telephone-fill";
  const typeLabel = isVideo ? "Video" : "Audio";

  let durationStr = "";
  if (duration && duration > 0) {
    const m = Math.floor(duration / 60);
    const s = String(duration % 60).padStart(2, "0");
    durationStr = ` · ${m}:${s}`;
  }

  const timeStr = started_at ? formatTime(started_at) : "";

  const pill = document.createElement("div");
  pill.className = "group-call-system-msg";
  pill.innerHTML = `
    <i class="bi ${icon}"></i>
    <span><strong>${escHtml(initiator)}</strong> started a ${typeLabel} Call${durationStr}</span>
    <span class="gcm-time">${timeStr}</span>`;

  box.appendChild(pill);
  box.scrollTop = box.scrollHeight;
}

// ── Live socket event (fires when the last person leaves) ─
// Rendered for every member in the group room — dedup Set prevents double bubble.
socket.on("group_call_history", (data) => {
  // Only show if this group chat is currently open
  if (typeof currentGroupId === "undefined" || !currentGroupId) return;
  if (data.group_id !== currentGroupId) return;
  appendGroupCallSystem(data);
});

/**
 * Called by dashboard.js when a group chat is opened.
 * Fetches messages + call history together and renders a merged
 * chronological timeline — so call pills appear in the right position,
 * not dumped at the top or bottom.
 *
 * Usage in dashboard.js openGroup():
 *   await loadGroupChatTimeline(groupId);
 */
async function loadGroupChatTimeline(groupId) {
  // Clear dedup set for the new group
  _renderedGroupCallLogIds.clear();

  const box = el("chat-messages");
  if (!box) return;
  box.innerHTML = `<div class="loading-state"><div class="spinner"></div></div>`;

  try {
    const [msgs, callLogs] = await Promise.all([
      fetch(`/chat/groups/${groupId}/messages`).then((r) =>
        r.ok ? r.json() : [],
      ),
      fetch(`/chat/groups/${groupId}/call_history`).then((r) =>
        r.ok ? r.json() : [],
      ),
    ]);

    // Build unified timeline sorted chronologically
    const timeline = [];
    (msgs || []).forEach((m) =>
      timeline.push({ _type: "msg", _ts: new Date(m.timestamp), data: m }),
    );
    (callLogs || []).forEach((cl) =>
      timeline.push({ _type: "call", _ts: new Date(cl.started_at), data: cl }),
    );
    timeline.sort((a, b) => a._ts - b._ts);

    box.innerHTML = "";

    if (!timeline.length) {
      box.innerHTML = `
        <div class="empty-chat">
          <i class="bi bi-chat"></i>
          <p>No messages yet. Say hi! 👋</p>
        </div>`;
      return;
    }

    let lastDateStr = null;
    timeline.forEach(({ _type, _ts, data }) => {
      const dateStr = _ts.toDateString();
      if (dateStr !== lastDateStr) {
        const sep = document.createElement("div");
        sep.className = "date-sep";
        sep.textContent = formatDateSep(_ts.toISOString());
        box.appendChild(sep);
        lastDateStr = dateStr;
      }
      if (_type === "msg") {
        appendGroupMessage(data);
      } else {
        // Mark as rendered in the Set before calling appendGroupCallSystem
        // so the dedup guard doesn't block it (first render is intentional)
        appendGroupCallSystem(data);
      }
    });

    box.scrollTop = box.scrollHeight;
  } catch (err) {
    console.error("loadGroupChatTimeline error:", err);
    box.innerHTML = `
      <div class="empty-chat">
        <i class="bi bi-exclamation-circle" style="color:var(--danger);opacity:0.6;"></i>
        <p>Failed to load messages. Please try again.</p>
      </div>`;
  }
}

/**
 * Render a single group message bubble.
 * Mirrors appendMessage() but uses sender_name from the msg dict
 * (group messages include the sender's username, not just id).
 */
function appendGroupMessage(msg) {
  const box = el("chat-messages");
  if (!box) return;
  const isMine = msg.sender_id === currentUserId;

  const row = document.createElement("div");
  row.className = `msg-row ${isMine ? "mine" : "theirs"}`;

  const ts = document.createElement("span");
  ts.className = "msg-time";
  ts.textContent = formatTime(msg.timestamp);

  const bubble = document.createElement("div");

  if (msg.file_url) {
    bubble.className = "msg-bubble msg-bubble--media";
    if (msg.file_type && msg.file_type.startsWith("image/")) {
      bubble.innerHTML = `
        <a href="${msg.file_url}" target="_blank" rel="noopener">
          <img src="${msg.file_url}" class="chat-media-img" alt="Image" loading="lazy" />
        </a>`;
    } else if (msg.file_type && msg.file_type.startsWith("video/")) {
      bubble.innerHTML = `
        <video controls class="chat-media-video" preload="metadata">
          <source src="${msg.file_url}" type="${msg.file_type}">
        </video>`;
    } else {
      bubble.appendChild(fileFallback(msg.file_name || "File", msg.file_url));
    }
  } else {
    bubble.className = "msg-bubble";
    // Show sender name above bubble for group messages from others
    if (!isMine && msg.sender_name) {
      const name = document.createElement("div");
      name.className = "group-msg-sender";
      name.textContent = msg.sender_name;
      row.appendChild(name);
    }
    bubble.textContent = msg.content;
  }

  row.appendChild(isMine ? ts : bubble);
  row.appendChild(isMine ? bubble : ts);
  box.appendChild(row);
  box.scrollTop = box.scrollHeight;
}

// ── Live new group message ─────────────────────────────
socket.on("new_group_message", (msg) => {
  if (typeof currentGroupId === "undefined" || !currentGroupId) return;
  if (msg.group_id !== currentGroupId) return;

  const emptyEl = document.querySelector("#chat-messages .empty-chat");
  if (emptyEl) emptyEl.remove();

  appendGroupMessage(msg);
});

// Expose so dashboard.js can call them
window.loadGroupChatTimeline = loadGroupChatTimeline;
window.appendGroupCallSystem = appendGroupCallSystem;
window.appendGroupMessage = appendGroupMessage;
