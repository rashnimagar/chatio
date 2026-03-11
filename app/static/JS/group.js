"use strict";

// ════════════════════════════════════════════════════════
//  GROUP STATE
// ════════════════════════════════════════════════════════
let currentGroupId = null;
let currentGroupData = null; // full group object {id, name, is_admin, members, …}
let replyingTo = null; // { id, sender, content }

//  group profile pic
function groupAvatarUrl(avatar) {
  return avatar ? `/static/uploads/profile/${avatar}` : null;
}

// ════════════════════════════════════════════════════════
//  SIDEBAR TABS — DMs / Groups
// ════════════════════════════════════════════════════════
function switchTab(tab) {
  document
    .querySelectorAll(".sidebar-tab-btn")
    .forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  el("friends-panel").style.display = tab === "dm" ? "flex" : "none";
  el("groups-panel").style.display = tab === "group" ? "flex" : "none";
  if (tab === "group") loadGroupList();
}

// ════════════════════════════════════════════════════════
//  LOAD GROUP LIST
// ════════════════════════════════════════════════════════
async function loadGroupList() {
  const list = el("groups-list");
  list.innerHTML = `<div class="loading-state"><div class="spinner"></div></div>`;
  try {
    const res = await fetch("/chat/groups");
    if (!res.ok) throw new Error(`Server error ${res.status}`);
    const groups = await res.json();
    list.innerHTML = "";
    if (!Array.isArray(groups) || !groups.length) {
      list.innerHTML = `
        <div class="friends-empty">
          <i class="bi bi-people"></i>
          <p>No groups yet.<br>Create one below.</p>
        </div>`;
      return;
    }
    groups.forEach((g) => renderGroupListItem(g));
  } catch (err) {
    console.error("Load groups error:", err);
    list.innerHTML = `<div class="friends-empty"><p>Failed to load groups.<br><small>${err.message}</small></p></div>`;
  }
}

function renderGroupListItem(g) {
  const list = el("groups-list");
  const exists = list.querySelector(`.group-item[data-id="${g.id}"]`);
  const item = exists || document.createElement("div");

  item.className = "friend-item group-item";
  item.dataset.id = g.id;

  const src = groupAvatarUrl(g.avatar);
  const lastText = g.last_message
    ? escHtml(
        (
          g.last_message.sender +
          ": " +
          (g.last_message.content || "📎 File")
        ).slice(0, 42),
      )
    : "No messages yet";

  item.innerHTML = `
    <div class="avatar-wrap">
      ${
        src
          ? `<img src="${src}" width="40" height="40" alt="" style="border-radius:50%;object-fit:cover;" onerror="this.src='/static/uploads/profile/default-avatar.jpg'">`
          : `<div class="group-avatar-placeholder"><i class="bi bi-people-fill"></i></div>`
      }
    </div>
    <div class="friend-meta">
      <div class="friend-name">${escHtml(g.name)}</div>
      <small class="status-offline">${lastText}</small>
    </div>`;

  if (!exists) {
    item.addEventListener("click", () => selectGroup(g.id));
    list.appendChild(item);
  }
}

// ════════════════════════════════════════════════════════
//  SELECT GROUP
// ════════════════════════════════════════════════════════
async function selectGroup(groupId) {
  // Leave any previous rooms
  if (currentGroupId) socket.emit("leave_group", { group_id: currentGroupId });
  if (currentFriendId) {
    socket.emit("leave_room", { friend_id: currentFriendId });
    currentFriendId = null;
  }
  currentGroupId = null;
  currentGroupData = null;
  replyingTo = null;
  clearReplyBanner();

  document
    .querySelectorAll(".friend-item, .group-item")
    .forEach((i) => i.classList.remove("active"));
  const item = document.querySelector(`.group-item[data-id="${groupId}"]`);
  if (item) item.classList.add("active");

  el("chat-messages").innerHTML =
    `<div class="loading-state"><div class="spinner"></div></div>`;

  try {
    const [g, msgs, callLogs] = await Promise.all([
      fetch(`/chat/groups/${groupId}`).then((r) => r.json()),
      fetch(`/chat/groups/${groupId}/messages`).then((r) => r.json()),
      fetch(`/chat/groups/${groupId}/call_history`).then((r) =>
        r.ok ? r.json() : [],
      ),
    ]);

    if (g.error) throw new Error(g.error);

    currentGroupId = groupId;
    currentGroupData = g;

    socket.emit("join_group", { group_id: groupId });

    renderGroupHeader(g);
    renderGroupSidebar(g);
    enableGroupInput(g);
    renderGroupMessages(msgs, callLogs);

    if (typeof mobileView === "function") mobileView("chat");
  } catch (err) {
    el("chat-messages").innerHTML = `
      <div class="empty-chat">
        <i class="bi bi-exclamation-circle" style="color:var(--danger)"></i>
        <p>Failed to load group.</p>
      </div>`;
  }
}

// ════════════════════════════════════════════════════════
//  HEADER
// ════════════════════════════════════════════════════════
function renderGroupHeader(g) {
  const src = groupAvatarUrl(g.avatar);

  el("chat-header").innerHTML = `
    <button class="mobile-back-btn" onclick="mobileView('friends')" title="Back">
      <i class="bi bi-arrow-left"></i>
    </button>
    <div class="chat-topbar-tap-area" onclick="openGroupSidebar()">
      <div class="avatar-wrap">
        ${
          src
            ? `<img src="${src}" width="36" height="36" style="border-radius:50%;object-fit:cover;" onerror="this.src='/static/uploads/profile/default-avatar.jpg'" alt="">`
            : `<div class="group-avatar-placeholder group-avatar-placeholder--sm"><i class="bi bi-people-fill"></i></div>`
        }
      </div>
      <div style="min-width:0">
        <div class="topbar-name">${escHtml(g.name)}</div>
        <small class="status-offline" style="font-size:.72rem;">${g.member_count} member${g.member_count !== 1 ? "s" : ""}</small>
      </div>
    </div>
    <div class="ms-auto d-flex gap-2">
      <button class="call-btn audio" onclick="startGroupCall('audio')" title="Group Audio Call">
        <i class="bi bi-telephone-fill"></i>
      </button>
      <button class="call-btn video" onclick="startGroupCall('video')" title="Group Video Call">
        <i class="bi bi-camera-video-fill"></i>
      </button>
      ${
        g.is_admin
          ? `
        <button class="btn-icon" onclick="openGroupAdmin()" title="Group settings">
          <i class="bi bi-gear-fill"></i>
        </button>`
          : ""
      }
    </div>`;
}

// ════════════════════════════════════════════════════════
//  RIGHT SIDEBAR — GROUP INFO
// ════════════════════════════════════════════════════════
function renderGroupSidebar(g) {
  el("profile-empty").style.display = "none";
  el("profile-content").style.display = "flex";

  const src = groupAvatarUrl(g.avatar);

  el("profile-content").innerHTML = `
    <button class="mobile-profile-back" onclick="mobileView('chat')" title="Back">
      <i class="bi bi-arrow-left"></i>
    </button>
    <div class="profile-header">
      <div class="profile-avatar-wrap">
        ${
          src
            ? `<img src="${src}" alt="" style="width:72px;height:72px;border-radius:50%;object-fit:cover;" onerror="this.src='/static/uploads/profile/default-avatar.jpg'">`
            : `<div class="group-avatar-placeholder group-avatar-placeholder--lg"><i class="bi bi-people-fill"></i></div>`
        }
      </div>
      <div class="profile-name">${escHtml(g.name)}</div>
      <small style="font-size:.74rem;color:var(--text-muted)">${g.member_count} member${g.member_count !== 1 ? "s" : ""}</small>
    </div>
    <div class="profile-body">
      ${g.description ? `<p class="section-label">About</p><p class="profile-bio-text">${escHtml(g.description)}</p><hr class="profile-divider">` : ""}
      <p class="section-label">Members</p>
      <div id="group-members-list" class="group-members-list">
        ${(g.members || []).map((m) => memberRow(m, g.is_admin)).join("")}
      </div>
      ${
        g.is_admin
          ? `
        <hr class="profile-divider">
        <button class="btn-outline-accent" onclick="openGroupAdmin()">
          <i class="bi bi-gear"></i> Group Settings
        </button>`
          : ""
      }
      <hr class="profile-divider">
      <button class="btn btn-outline-danger" onclick="leaveGroup()">
        <i class="bi bi-box-arrow-right"></i> Leave Group
      </button>
    </div>`;
}

function memberRow(m, viewerIsAdmin) {
  return `
    <div class="group-member-row" data-uid="${m.user_id}">
      <div class="avatar-wrap" style="flex-shrink:0">
        <img src="/static/uploads/profile/${m.avatar}" width="32" height="32"
             style="border-radius:50%;object-fit:cover;"
             onerror="this.src='/static/uploads/profile/default-avatar.jpg'" alt="">
        <span class="pip ${m.is_online ? "pip-on" : "pip-off"}" style="width:8px;height:8px"></span>
      </div>
      <div style="min-width:0;flex:1">
        <div style="font-size:.82rem;font-weight:600;color:var(--text-primary)">${escHtml(m.username)}</div>
        ${m.is_admin ? `<small style="color:var(--accent);font-size:.68rem;">Admin</small>` : ""}
      </div>
      ${
        viewerIsAdmin && m.user_id !== currentUserId
          ? `
        <div class="dropdown">
          <button class="btn-icon btn-icon--xs" data-bs-toggle="dropdown">
            <i class="bi bi-three-dots-vertical"></i>
          </button>
          <ul class="dropdown-menu dropdown-menu-end">
            ${
              !m.is_admin
                ? `
              <li><button class="dropdown-item" onclick="promoteMember(${m.user_id})">
                <i class="bi bi-shield-fill-check text-primary"></i> Make Admin
              </button></li>`
                : ""
            }
            <li><button class="dropdown-item text-danger" onclick="removeMember(${m.user_id}, '${escHtml(m.username)}')">
              <i class="bi bi-person-dash-fill"></i> Remove
            </button></li>
          </ul>
        </div>`
          : ""
      }
    </div>`;
}

function openGroupSidebar() {
  if (window.innerWidth > 768 && window.innerWidth <= 1024) {
    if (typeof openProfileSidebar === "function") openProfileSidebar();
  }
}

// ════════════════════════════════════════════════════════
//  INPUT BAR
// ════════════════════════════════════════════════════════
function enableGroupInput(g) {
  const fileInput = el("fileInput");
  const uploadBtn = document.querySelector(".upload-btn");
  const msgInput = el("message-input");
  const sendBtn = el("send-btn");

  fileInput.disabled = false;
  uploadBtn?.classList.remove("disabled");
  msgInput.disabled = false;
  sendBtn.disabled = false;
  msgInput.placeholder = `Message ${escHtml(g.name)}…`;
  msgInput.focus();
}

// ════════════════════════════════════════════════════════
//  RENDER MESSAGES
// ════════════════════════════════════════════════════════
function renderGroupMessages(msgs, callLogs) {
  const box = el("chat-messages");
  box.innerHTML = "";

  const timeline = [];
  (msgs || []).forEach((m) =>
    timeline.push({ _type: "msg", _ts: new Date(m.timestamp), data: m }),
  );
  (callLogs || []).forEach((cl) =>
    timeline.push({ _type: "call", _ts: new Date(cl.started_at), data: cl }),
  );
  timeline.sort((a, b) => a._ts - b._ts);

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
    if (_type === "msg") appendGroupMessage(data);
    else appendGroupCallBubble(data);
  });
  box.scrollTop = box.scrollHeight;
}

function appendGroupCallBubble(cl) {
  const box = el("chat-messages");
  const isVideo = cl.call_type === "video";
  const missed = cl.status === "missed";

  const row = document.createElement("div");
  row.className = "group-call-bubble-row";

  const bubble = document.createElement("div");
  bubble.className = `call-bubble call-bubble--${missed ? "missed" : "completed"} call-bubble--theirs`;
  bubble.innerHTML = `
    <div class="call-bubble-icon">
      <i class="bi ${isVideo ? "bi-camera-video-fill" : "bi-telephone-fill"}"></i>
    </div>
    <div class="call-bubble-body">
      <span class="call-bubble-label">${escHtml(cl.initiator || "Group")} started a ${isVideo ? "Video" : "Audio"} Call</span>
      <span class="call-bubble-dur">${cl.duration ? formatDuration(cl.duration) : "—"}</span>
    </div>
    <span class="call-bubble-time">${formatTime(cl.started_at)}</span>`;
  row.appendChild(bubble);
  box.appendChild(row);
  box.scrollTop = box.scrollHeight;
}

// ════════════════════════════════════════════════════════
//  APPEND GROUP MESSAGE BUBBLE
// ════════════════════════════════════════════════════════
function appendGroupMessage(msg) {
  const box = el("chat-messages");
  const isMine = msg.sender_id === currentUserId;

  const emptyEl = box.querySelector(".empty-chat");
  if (emptyEl) emptyEl.remove();

  const row = document.createElement("div");
  row.className = `msg-row ${isMine ? "mine" : "theirs"} group-msg-row`;
  row.dataset.msgId = msg.id;

  const ts = document.createElement("span");
  ts.className = "msg-time";
  ts.textContent = formatTime(msg.timestamp);

  const bubble = document.createElement("div");
  bubble.className = msg.file_url
    ? "msg-bubble msg-bubble--media"
    : "msg-bubble";

  // Sender name label (only for theirs)
  if (!isMine) {
    const name = document.createElement("div");
    name.className = "group-msg-sender";
    name.textContent = msg.sender;
    bubble.appendChild(name);
  }

  // Reply-to snippet
  if (msg.reply_to) {
    const replyEl = document.createElement("div");
    replyEl.className = "group-reply-snippet";
    replyEl.innerHTML = `
      <span class="group-reply-sender">${escHtml(msg.reply_to.sender)}</span>
      <span class="group-reply-text">${escHtml(msg.reply_to.content)}</span>`;
    bubble.appendChild(replyEl);
  }

  // Content
  if (msg.file_url) {
    const mediaWrap = document.createElement("div");
    if (msg.file_type && msg.file_type.startsWith("image/")) {
      mediaWrap.innerHTML = `
        <a href="${msg.file_url}" target="_blank" rel="noopener">
          <img src="${msg.file_url}" class="chat-media-img" alt="Image" loading="lazy">
        </a>`;
    } else if (msg.file_type && msg.file_type.startsWith("video/")) {
      mediaWrap.innerHTML = `
        <video controls class="chat-media-video" preload="metadata">
          <source src="${msg.file_url}" type="${msg.file_type}">
        </video>`;
    } else {
      mediaWrap.appendChild(
        fileFallback(msg.file_name || "File", msg.file_url),
      );
    }
    bubble.appendChild(mediaWrap);
  } else {
    const textEl = document.createElement("span");
    textEl.textContent = msg.content;
    bubble.appendChild(textEl);
  }

  // Reply button (hover)
  const replyBtn = document.createElement("button");
  replyBtn.className = "group-reply-btn";
  replyBtn.title = "Reply";
  replyBtn.innerHTML = `<i class="bi bi-reply-fill"></i>`;
  replyBtn.onclick = () => setReplyTo(msg);

  row.appendChild(isMine ? ts : replyBtn);
  row.appendChild(isMine ? bubble : bubble);
  if (isMine) {
    row.appendChild(replyBtn);
  } else {
    row.appendChild(ts);
  }

  box.appendChild(row);
  box.scrollTop = box.scrollHeight;
}

// ════════════════════════════════════════════════════════
//  REPLY TO
// ════════════════════════════════════════════════════════
function setReplyTo(msg) {
  replyingTo = {
    id: msg.id,
    sender: msg.sender,
    content: msg.content || "📎 File",
  };

  let banner = el("reply-banner");
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "reply-banner";
    banner.className = "reply-banner";
    const inputBar = document.querySelector(".chat-input-bar");
    inputBar.parentNode.insertBefore(banner, inputBar);
  }
  banner.innerHTML = `
    <div class="reply-banner-inner">
      <i class="bi bi-reply-fill" style="color:var(--accent)"></i>
      <div>
        <div class="reply-banner-sender">${escHtml(replyingTo.sender)}</div>
        <div class="reply-banner-text">${escHtml(replyingTo.content.slice(0, 80))}</div>
      </div>
    </div>
    <button class="reply-banner-close" onclick="clearReplyBanner()">
      <i class="bi bi-x-lg"></i>
    </button>`;
  el("message-input")?.focus();
}

function clearReplyBanner() {
  replyingTo = null;
  el("reply-banner")?.remove();
}

// ════════════════════════════════════════════════════════
//  SEND GROUP MESSAGE
// ════════════════════════════════════════════════════════
function sendGroupMessage() {
  if (!currentGroupId) return;
  const input = el("message-input");
  const content = input.value.trim();
  if (!content) return;

  socket.emit("send_group_message", {
    group_id: currentGroupId,
    content,
    reply_to_id: replyingTo?.id || null,
  });
  input.value = "";
  clearReplyBanner();
  input.focus();
}

// Override sendMessage to route to group or DM
const _origSendMessage =
  typeof sendMessage !== "undefined" ? sendMessage : null;
window.sendMessage = function () {
  if (currentGroupId) {
    sendGroupMessage();
    return;
  }
  if (_origSendMessage) _origSendMessage();
};

// ════════════════════════════════════════════════════════
//  RECEIVE GROUP MESSAGE (socket)
// ════════════════════════════════════════════════════════
socket.on("new_group_message", (msg) => {
  if (msg.group_id !== currentGroupId) return;
  appendGroupMessage(msg);
});

// ════════════════════════════════════════════════════════
//  FILE UPLOAD IN GROUP
// ════════════════════════════════════════════════════════
// Patch the existing sendFile so it also works in group context
const _origSendFile = typeof sendFile !== "undefined" ? sendFile : null;
window.sendFile = async function (file) {
  if (!currentGroupId) {
    if (_origSendFile) await _origSendFile(file);
    return;
  }

  const tempId = `upload-${Date.now()}`;
  appendUploadingBubble(tempId, file);

  const formData = new FormData();
  formData.append("file", file);
  formData.append("group_id", currentGroupId);

  try {
    const res = await fetch("/chat/upload_media", {
      method: "POST",
      body: formData,
    });
    if (!res.ok) throw new Error("Upload failed");
    const data = await res.json();

    removeUploadingBubble(tempId);

    socket.emit("send_group_message", {
      group_id: currentGroupId,
      file_url: data.url,
      file_type: file.type,
      file_name: data.name,
      reply_to_id: replyingTo?.id || null,
    });
    clearReplyBanner();
  } catch {
    removeUploadingBubble(tempId);
    showUploadError("Upload failed. Please try again.");
  }
};

// ════════════════════════════════════════════════════════
//  SOCKET — GROUP EVENTS
// ════════════════════════════════════════════════════════

// ── Live group call history bubble ────────────────────
socket.on("group_call_history", (data) => {
  if (data.group_id !== currentGroupId) return;
  appendGroupCallBubble(data);
});

socket.on("added_to_group", (g) => {
  // If groups tab is active, refresh the list
  if (el("groups-panel")?.style.display !== "none") {
    loadGroupList();
  } else {
    // Just insert the item silently
    renderGroupListItem(g);
  }
});

socket.on("group_updated", (g) => {
  // Always update the group list item avatar/name for everyone in the list
  renderGroupListItem(g);

  if (g.id !== currentGroupId) return;
  currentGroupData = { ...currentGroupData, ...g };
  renderGroupHeader(g);
  renderGroupSidebar(g);
});

socket.on("group_members_updated", (data) => {
  if (data.group_id !== currentGroupId) return;
  currentGroupData.members = data.members;
  currentGroupData.member_count = data.members.length;
  // Re-render member list in sidebar
  const membersList = el("group-members-list");
  if (membersList) {
    membersList.innerHTML = data.members
      .map((m) => memberRow(m, currentGroupData.is_admin))
      .join("");
  }
});

socket.on("removed_from_group", (data) => {
  if (data.group_id === currentGroupId) {
    currentGroupId = null;
    currentGroupData = null;
    el("chat-header").innerHTML = `
      <div class="topbar-placeholder">
        <i class="bi bi-chat-dots"></i> You were removed from this group.
      </div>`;
    el("chat-messages").innerHTML = `
      <div class="empty-chat"><i class="bi bi-people"></i>
        <p>You were removed from this group.</p>
      </div>`;
    el("profile-content").style.display = "none";
    el("profile-empty").style.display = "flex";
  }
  // Remove from group list
  document.querySelector(`.group-item[data-id="${data.group_id}"]`)?.remove();
});

socket.on("group_deleted", (data) => {
  document.querySelector(`.group-item[data-id="${data.group_id}"]`)?.remove();
  if (data.group_id === currentGroupId) {
    currentGroupId = null;
    el("chat-messages").innerHTML =
      `<div class="empty-chat"><i class="bi bi-people"></i><p>This group was deleted.</p></div>`;
    el("profile-content").style.display = "none";
    el("profile-empty").style.display = "flex";
  }
});

// ════════════════════════════════════════════════════════
//  ADMIN ACTIONS
// ════════════════════════════════════════════════════════
async function promoteMember(userId) {
  if (!currentGroupId) return;
  await fetch(`/chat/groups/${currentGroupId}/members/${userId}/promote`, {
    method: "POST",
  });
}

async function removeMember(userId, username) {
  if (!currentGroupId) return;
  if (!confirm(`Remove ${username} from the group?`)) return;
  await fetch(`/chat/groups/${currentGroupId}/members/${userId}`, {
    method: "DELETE",
  });
}

async function leaveGroup() {
  if (!currentGroupId) return;
  if (!confirm("Leave this group?")) return;
  await fetch(`/chat/groups/${currentGroupId}/members/${currentUserId}`, {
    method: "DELETE",
  });
}

// ════════════════════════════════════════════════════════
//  CREATE GROUP MODAL
// ════════════════════════════════════════════════════════
function openCreateGroup() {
  // Build friend checkboxes
  const friends = [...document.querySelectorAll(".friend-item[data-id]")];
  el("create-group-members").innerHTML =
    friends
      .map(
        (f) => `
    <label class="group-member-check">
      <input type="checkbox" value="${f.dataset.id}" class="group-member-checkbox">
      <img src="${f.dataset.avatar || "/static/uploads/profile/default-avatar.jpg"}"
           width="28" height="28" style="border-radius:50%;object-fit:cover;" alt="">
      <span>${escHtml(f.dataset.name)}</span>
    </label>`,
      )
      .join("") ||
    `<p style="color:var(--text-muted);font-size:.82rem">No friends to add yet.</p>`;

  el("create-group-name").value = "";
  el("create-group-desc").value = "";
  el("create-group-avatar-input").value = "";
  el("create-group-avatar-preview").style.display = "none";
  el("create-group-error").textContent = "";

  new bootstrap.Modal(el("createGroupModal")).show();
}

el("create-group-avatar-input")?.addEventListener("change", function () {
  const file = this.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    const prev = el("create-group-avatar-preview");
    prev.src = e.target.result;
    prev.style.display = "block";
  };
  reader.readAsDataURL(file);
});

async function submitCreateGroup() {
  const name = el("create-group-name").value.trim();
  const desc = el("create-group-desc").value.trim();
  const checked = [
    ...document.querySelectorAll(".group-member-checkbox:checked"),
  ].map((cb) => parseInt(cb.value));
  const errEl = el("create-group-error");

  if (!name) {
    errEl.textContent = "Group name is required.";
    return;
  }

  errEl.textContent = "";

  try {
    const res = await fetch("/chat/groups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, description: desc, member_ids: checked }),
    });

    let g;
    try {
      g = await res.json();
    } catch {
      g = {};
    }

    if (!res.ok) {
      errEl.textContent = g.error || `Server error (${res.status})`;
      return;
    }

    // Upload avatar if selected
    const avatarFile = el("create-group-avatar-input")?.files[0];
    if (avatarFile) {
      const fd = new FormData();
      fd.append("avatar", avatarFile);
      await fetch(`/chat/groups/${g.id}/avatar`, { method: "POST", body: fd });
    }

    bootstrap.Modal.getInstance(el("createGroupModal"))?.hide();

    // Switch to groups tab and open the new group
    switchTab("group");
    setTimeout(() => selectGroup(g.id), 300);
  } catch (err) {
    console.error("Create group error:", err);
    errEl.textContent = err.message || "Network error. Please try again.";
  }
}

// ════════════════════════════════════════════════════════
//  GROUP ADMIN MODAL
// ════════════════════════════════════════════════════════
function openGroupAdmin() {
  if (!currentGroupData) return;
  const g = currentGroupData;

  el("admin-group-name").value = g.name;
  el("admin-group-desc").value = g.description || "";
  el("admin-group-avatar-preview").style.display = g.avatar ? "block" : "none";
  if (g.avatar)
    el("admin-group-avatar-preview").src =
      `/static/uploads/profile/${g.avatar}`;
  el("admin-group-error").textContent = "";

  // Friend picker for adding members
  const friends = [...document.querySelectorAll(".friend-item[data-id]")];
  const memberIds = new Set((g.members || []).map((m) => m.user_id));
  const available = friends.filter(
    (f) => !memberIds.has(parseInt(f.dataset.id)),
  );

  el("admin-add-members").innerHTML = available.length
    ? available
        .map(
          (f) => `
        <label class="group-member-check">
          <input type="checkbox" value="${f.dataset.id}" class="admin-member-checkbox">
          <img src="${f.dataset.avatar || "/static/uploads/profile/default-avatar.jpg"}"
               width="28" height="28" style="border-radius:50%;object-fit:cover;" alt="">
          <span>${escHtml(f.dataset.name)}</span>
        </label>`,
        )
        .join("")
    : `<p style="color:var(--text-muted);font-size:.82rem">All friends are already in the group.</p>`;

  new bootstrap.Modal(el("groupAdminModal")).show();
}

el("admin-group-avatar-input")?.addEventListener("change", function () {
  const file = this.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    const prev = el("admin-group-avatar-preview");
    prev.src = e.target.result;
    prev.style.display = "block";
  };
  reader.readAsDataURL(file);
});

async function saveGroupAdmin() {
  if (!currentGroupId) return;
  const errEl = el("admin-group-error");
  errEl.textContent = "";

  const name = el("admin-group-name").value.trim();
  const desc = el("admin-group-desc").value.trim();
  if (!name) {
    errEl.textContent = "Name is required.";
    return;
  }

  try {
    // Update name/desc
    const res = await fetch(`/chat/groups/${currentGroupId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, description: desc }),
    });
    if (!res.ok) {
      errEl.textContent = (await res.json()).error || "Failed.";
      return;
    }

    // Upload avatar if changed
    const avatarFile = el("admin-group-avatar-input").files[0];
    if (avatarFile) {
      const fd = new FormData();
      fd.append("avatar", avatarFile);
      await fetch(`/chat/groups/${currentGroupId}/avatar`, {
        method: "POST",
        body: fd,
      });
    }

    // Add new members
    const toAdd = [
      ...document.querySelectorAll(".admin-member-checkbox:checked"),
    ].map((cb) => parseInt(cb.value));
    if (toAdd.length) {
      await fetch(`/chat/groups/${currentGroupId}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ member_ids: toAdd }),
      });
    }

    bootstrap.Modal.getInstance(el("groupAdminModal")).hide();
  } catch {
    errEl.textContent = "Network error.";
  }
}

async function deleteGroup() {
  if (!currentGroupId) return;
  if (!confirm("Delete this group for everyone? This cannot be undone."))
    return;
  await fetch(`/chat/groups/${currentGroupId}`, { method: "DELETE" });
  bootstrap.Modal.getInstance(el("groupAdminModal"))?.hide();
}
