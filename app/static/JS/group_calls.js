"use strict";

// ════════════════════════════════════════════════════════
//  GROUP CALLS  —  mesh WebRTC (up to 4 participants)
//
//  State kept here:
//    groupCallActive  – bool
//    groupCallType    – "audio" | "video"
//    groupCallGroupId – current group id
//    groupPeers       – Map<userId, { pc, stream, username, avatar }>
//    groupCallMembers – Set<userId> currently in the call (including self)
//    incomingGroupCallData – payload from incoming_group_call while banner shown
// ════════════════════════════════════════════════════════

let groupCallActive = false;
let groupCallType = "audio";
let groupCallGroupId = null;
let groupPeers = new Map(); // userId → { pc, username, avatar }
let groupCallMembers = new Set(); // userIds in the call right now
let incomingGroupCallData = null;
let groupCallTimerInterval = null;
let groupCallSeconds = 0;

// ── Helpers ────────────────────────────────────────────
function gcEl(id) {
  return document.getElementById(id);
}

function showGroupView(show) {
  gcEl("call-1to1-view").style.display = show ? "none" : "block";
  gcEl("call-group-view").style.display = show ? "block" : "none";
}

function addVideoTile(userId, stream, username) {
  const grid = gcEl("group-video-grid");
  if (grid.querySelector(`[data-uid="${userId}"]`)) return; // already exists

  const tile = document.createElement("div");
  tile.className = "group-video-tile";
  tile.dataset.uid = userId;
  tile.innerHTML = `
    <video autoplay playsinline></video>
    <span class="group-tile-name">${escHtml(username)}</span>`;
  tile.querySelector("video").srcObject = stream;
  grid.appendChild(tile);
  updateGridLayout();
}

function removeVideoTile(userId) {
  const tile = gcEl("group-video-grid").querySelector(`[data-uid="${userId}"]`);
  if (tile) tile.remove();
  updateGridLayout();
}

function updateGridLayout() {
  const grid = gcEl("group-video-grid");
  const count = grid.querySelectorAll(".group-video-tile").length;
  grid.dataset.count = count;
}

function startGroupCallTimer() {
  clearInterval(groupCallTimerInterval);
  groupCallSeconds = 0;
  groupCallTimerInterval = setInterval(() => {
    groupCallSeconds++;
    const m = String(Math.floor(groupCallSeconds / 60)).padStart(2, "0");
    const s = String(groupCallSeconds % 60).padStart(2, "0");
    gcEl("call-timer").textContent = `${m}:${s}`;
  }, 1000);
}

// ── Create a peer connection for one remote member ─────
function createGroupPeerConnection(remoteUserId, username, avatar) {
  if (groupPeers.has(remoteUserId)) return groupPeers.get(remoteUserId).pc;

  const pc = new RTCPeerConnection(ICE_CONFIG);

  // Add all local tracks to this peer
  localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));

  // When we receive remote tracks, create/update their tile
  pc.ontrack = (event) => {
    const stream = event.streams[0];
    if (!groupPeers.has(remoteUserId)) return;
    groupPeers.get(remoteUserId).stream = stream;
    addVideoTile(remoteUserId, stream, username);
    if (!groupCallTimerInterval) startGroupCallTimer();
  };

  pc.onicecandidate = ({ candidate }) => {
    if (candidate) {
      socket.emit("ice_candidate", {
        candidate,
        from_user_id: currentUserId,
        receiver_id: remoteUserId,
      });
    }
  };

  pc.onconnectionstatechange = () => {
    if (
      pc.connectionState === "failed" ||
      pc.connectionState === "disconnected"
    ) {
      removePeer(remoteUserId);
    }
  };

  groupPeers.set(remoteUserId, { pc, stream: null, username, avatar });
  groupCallMembers.add(remoteUserId);
  return pc;
}

function removePeer(userId) {
  const peer = groupPeers.get(userId);
  if (peer) {
    peer.pc.close();
    groupPeers.delete(userId);
    groupCallMembers.delete(userId);
    removeVideoTile(userId);
  }
}

// ── Start group call (caller side) ────────────────────
async function startGroupCall(type) {
  if (!currentGroupId) return;
  if (groupCallActive) return; // already in a call

  groupCallType = type;
  groupCallGroupId = currentGroupId;
  groupCallActive = true;

  try {
    localStream = await getMedia(type === "video");
  } catch (e) {
    groupCallActive = false;
    const msgs = {
      NotAllowedError: "Camera/mic permission denied.",
      NotFoundError: "No camera or microphone found.",
      NotReadableError: "Camera/mic is in use by another app.",
    };
    alert(msgs[e.name] || `Media error: ${e.message}`);
    return;
  }

  openGroupCallModal(currentGroupData?.name || "Group Call", type);

  // Tell all members we're calling
  socket.emit("group_call_start", {
    group_id: groupCallGroupId,
    call_type: type,
  });

  // Add self to members set
  groupCallMembers.add(currentUserId);
  gcEl("call-timer").textContent = "Waiting for others…";
}

// ── Incoming group call banner ─────────────────────────
socket.on("incoming_group_call", (data) => {
  if (groupCallActive) return; // already in a group call, ignore

  incomingGroupCallData = data;

  const src = data.group_avatar
    ? `/static/uploads/profile/${data.group_avatar}`
    : `/static/uploads/profile/default-avatar.jpg`;

  gcEl("group-banner-avatar").src = src;
  gcEl("group-banner-name").textContent = data.group_name;
  gcEl("group-banner-sub").textContent =
    `${data.from_username} started a ${data.call_type === "video" ? "Video" : "Audio"} Call`;
  gcEl("incoming-group-call-banner").style.display = "flex";
});

// ── Join group call (callee side) ──────────────────────
async function joinGroupCall() {
  if (!incomingGroupCallData) return;
  const data = incomingGroupCallData;

  gcEl("incoming-group-call-banner").style.display = "none";
  incomingGroupCallData = null;

  groupCallType = data.call_type;
  groupCallGroupId = data.group_id;
  groupCallActive = true;

  try {
    localStream = await getMedia(data.call_type === "video");
  } catch (e) {
    groupCallActive = false;
    alert(`Cannot access camera/mic: ${e.name}`);
    return;
  }

  openGroupCallModal(data.group_name, data.call_type);
  groupCallMembers.add(currentUserId);

  // Tell existing members we've joined so they can send us WebRTC offers.
  // groupCallMembers only contains currentUserId at this point (callee just joined),
  // so we explicitly send the caller's id from the invite payload.
  const existingIds = data.from_user_id ? [data.from_user_id] : [];
  socket.emit("group_call_joined", {
    group_id: groupCallGroupId,
    existing_ids: existingIds,
  });
}

// ── Decline group call ─────────────────────────────────
function declineGroupCall() {
  if (!incomingGroupCallData) return;
  socket.emit("group_call_declined", {
    caller_id: incomingGroupCallData.from_user_id,
    group_id: incomingGroupCallData.group_id,
  });
  incomingGroupCallData = null;
  gcEl("incoming-group-call-banner").style.display = "none";
}

// ── New peer joined → existing member creates offer ───
socket.on("group_peer_joined", async (data) => {
  if (!groupCallActive || data.group_id !== groupCallGroupId) return;

  const { new_user_id, new_username, new_avatar } = data;
  const pc = createGroupPeerConnection(new_user_id, new_username, new_avatar);

  try {
    const offer = await pc.createOffer({
      offerToReceiveAudio: true,
      offerToReceiveVideo: groupCallType === "video",
    });
    await pc.setLocalDescription(offer);
    socket.emit("webrtc_offer", {
      offer: pc.localDescription,
      receiver_id: new_user_id,
    });
  } catch (e) {
    console.error("Group offer error:", e);
  }
});

// ── A peer left the group call ─────────────────────────
socket.on("group_peer_left", (data) => {
  if (!groupCallActive || data.group_id !== groupCallGroupId) return;
  removePeer(data.user_id);
  if (groupPeers.size === 0) {
    // everyone else left
    cleanupGroupCall();
  }
});

// ── Override webrtc_offer / webrtc_answer / ice_candidate
//    to fan out to the right peer connection in a group call
// ──────────────────────────────────────────────────────
//    NOTE: these shadow the 1-to-1 handlers in webrtc.js ONLY when
//    groupCallActive is true. Otherwise they fall through to the
//    original behaviour (peerConnection).

const _orig_offer = socket.listeners("webrtc_offer")?.[0];
const _orig_answer = socket.listeners("webrtc_answer")?.[0];
const _orig_ice = socket.listeners("ice_candidate")?.[0];

// Replace listeners with group-aware versions
socket.off("webrtc_offer");
socket.on("webrtc_offer", async (data) => {
  if (!groupCallActive) {
    // 1-to-1 path
    if (_orig_offer) _orig_offer(data);
    return;
  }
  const fromId = data.from_user_id;
  // find or create peer
  let peer = groupPeers.get(fromId);
  let pc;
  if (!peer) {
    pc = createGroupPeerConnection(
      fromId,
      `User ${fromId}`,
      "default-avatar.jpg",
    );
  } else {
    pc = peer.pc;
  }
  try {
    await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    socket.emit("webrtc_answer", {
      answer: pc.localDescription,
      caller_id: fromId,
    });
  } catch (e) {
    console.error("Group answer error:", e);
  }
});

socket.off("webrtc_answer");
socket.on("webrtc_answer", async (data) => {
  if (!groupCallActive) {
    if (_orig_answer) _orig_answer(data);
    return;
  }
  const fromId = data.from_user_id;
  const peer = groupPeers.get(fromId);
  if (!peer) return;
  try {
    await peer.pc.setRemoteDescription(new RTCSessionDescription(data.answer));
  } catch (e) {
    console.error("Group answer set error:", e);
  }
});

socket.off("ice_candidate");
socket.on("ice_candidate", async (data) => {
  if (!groupCallActive) {
    if (_orig_ice) _orig_ice(data);
    return;
  }
  const fromId = data.from_user_id;
  const peer = groupPeers.get(fromId);
  if (!peer || !data.candidate) return;
  try {
    if (peer.pc.remoteDescription) {
      await peer.pc.addIceCandidate(new RTCIceCandidate(data.candidate));
    }
  } catch (e) {
    console.warn("Group ICE error:", e);
  }
});

// ── Modal helpers ──────────────────────────────────────
function openGroupCallModal(name, type) {
  showGroupView(true);
  gcEl("localVideoGroup").srcObject = localStream;
  gcEl("call-with-name").textContent = name;
  gcEl("call-timer").textContent = "Connecting…";
  gcEl("cameraBtn").style.display = type === "video" ? "flex" : "none";
  new bootstrap.Modal(gcEl("callModal")).show();
}

// ── End call (override the 1-to-1 endCall for group) ──
const _orig_endCall = window.endCall;
window.endCall = function () {
  if (!groupCallActive) {
    _orig_endCall();
    return;
  }
  // Notify everyone else in the call
  socket.emit("group_call_left", {
    group_id: groupCallGroupId,
    notify_ids: Array.from(groupCallMembers).filter(
      (id) => id !== currentUserId,
    ),
  });
  cleanupGroupCall();
};

// ── Cleanup ────────────────────────────────────────────
function cleanupGroupCall() {
  clearInterval(groupCallTimerInterval);
  groupCallTimerInterval = null;
  groupCallSeconds = 0;

  groupPeers.forEach((peer) => peer.pc.close());
  groupPeers.clear();
  groupCallMembers.clear();

  localStream?.getTracks().forEach((t) => t.stop());
  localStream = null;

  gcEl("localVideoGroup").srcObject = null;
  gcEl("group-video-grid").innerHTML = "";
  showGroupView(false);

  groupCallActive = false;
  groupCallGroupId = null;
  groupCallType = "audio";
  isMuted = false;
  isCameraOff = false;

  gcEl("muteBtn").innerHTML = '<i class="bi bi-mic-fill"></i>';
  gcEl("muteBtn").classList.remove("muted");
  gcEl("cameraBtn").innerHTML = '<i class="bi bi-camera-video-fill"></i>';
  gcEl("cameraBtn").classList.remove("cam-off");

  const m = bootstrap.Modal.getInstance(gcEl("callModal"));
  m?.hide();
}

// ── toggleMute / toggleCamera work on localStream ─────
//    (already defined in calls.js and operate on localStream — no change needed)
