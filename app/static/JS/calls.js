"use strict";

// ── Start Call ─────────────────────────────────────────
async function startCall(type) {
  if (!currentFriendId) return;
  callType = type;
  isCallerRole = true;

  try {
    localStream = await getMedia(type === "video");
  } catch (e) {
    const msgs = {
      NotAllowedError:
        "Camera/mic permission denied. Allow access in your browser settings.",
      NotFoundError: "No camera or microphone found.",
      NotReadableError: "Camera/mic is in use by another app.",
    };
    alert(msgs[e.name] || `Media error: ${e.message}`);
    return;
  }

  openCallModal(null, type);
  socket.emit("call_user", { receiver_id: currentFriendId, call_type: type });
}

// ── Incoming Call ──────────────────────────────────────
let autoRejectTimer = null;

socket.on("incoming_call", (data) => {
  callerInfo = data;
  callType = data.call_type;
  isCallerRole = false;

  el("banner-avatar").src =
    `/static/uploads/profile/${data.from_avatar || "default-avatar.jpg"}`;
  el("banner-caller-name").textContent = data.from_username;
  el("banner-call-type").textContent =
    `Incoming ${data.call_type === "video" ? "Video" : "Audio"} Call`;
  el("incoming-call-banner").style.display = "flex";
  // Store call_log_id so accept/reject can update DB
  callerInfo.call_log_id = data.call_log_id || null;

  // Auto-rejecting after 30s if nobody answers
  autoRejectTimer = setTimeout(() => {
    if (callerInfo) rejectCall();
  }, 30_000);
});

// ── Accept Call ────────────────────────────────────────
async function acceptCall() {
  clearTimeout(autoRejectTimer); // cancel the timer
  hideBanner();
  if (!callerInfo) return;

  try {
    localStream = await getMedia(callType === "video");
  } catch (e) {
    alert(`Cannot access camera/mic: ${e.name}`);
    return;
  }

  openCallModal(callerInfo.from_username, callType);
  socket.emit("accept_call", {
    caller_id: callerInfo.from_user_id,
    call_log_id: callerInfo.call_log_id,
  });
  createPeerConnection(callerInfo.from_user_id);
}

// ── Reject Call ────────────────────────────────────────
function rejectCall() {
  clearTimeout(autoRejectTimer); // cancel the timer
  if (callerInfo) {
    socket.emit("reject_call", {
      caller_id: callerInfo.from_user_id,
      call_log_id: callerInfo.call_log_id,
      call_type: callType,
    });
    callerInfo = null;
  }
  hideBanner();
}

// ── Call Accepted → Caller creates offer ──────────────
socket.on("call_accepted", async () => {
  createPeerConnection(currentFriendId);
  try {
    const offer = await peerConnection.createOffer({
      offerToReceiveAudio: true,
      offerToReceiveVideo: callType === "video",
    });
    await peerConnection.setLocalDescription(offer);
    socket.emit("webrtc_offer", {
      offer: peerConnection.localDescription,
      receiver_id: currentFriendId,
    });
  } catch (e) {
    console.error("Offer error:", e);
  }
});

// ── Call Rejected ────────────────────────────────────────
socket.on("call_rejected", (data) => {
  cleanupCall();
  alert(`${data.by_username} declined the call.`);
});

socket.on("call_ended", () => cleanupCall());

function endCall() {
  const remoteId = isCallerRole ? currentFriendId : callerInfo?.from_user_id;
  if (remoteId)
    socket.emit("end_call", {
      receiver_id: remoteId,
      call_log_id: callerInfo?.call_log_id || null,
      duration: callSeconds || 0,
      call_type: callType,
    });
  cleanupCall();
}

// ── Controls ───────────────────────────────────────────
function toggleMute() {
  if (!localStream) return;
  isMuted = !isMuted;
  localStream.getAudioTracks().forEach((t) => (t.enabled = !isMuted));
  const btn = el("muteBtn");
  btn.innerHTML = isMuted
    ? '<i class="bi bi-mic-mute-fill"></i>'
    : '<i class="bi bi-mic-fill"></i>';
  btn.classList.toggle("muted", isMuted);
}

function toggleCamera() {
  if (!localStream) return;
  isCameraOff = !isCameraOff;
  localStream.getVideoTracks().forEach((t) => (t.enabled = !isCameraOff));
  const btn = el("cameraBtn");
  btn.innerHTML = isCameraOff
    ? '<i class="bi bi-camera-video-off-fill"></i>'
    : '<i class="bi bi-camera-video-fill"></i>';
  btn.classList.toggle("cam-off", isCameraOff);
}

// ── Call Timer ─────────────────────────────────────────
function startCallTimer() {
  clearInterval(callTimerInterval);
  callSeconds = 0;
  callTimerInterval = setInterval(() => {
    callSeconds++;
    const m = String(Math.floor(callSeconds / 60)).padStart(2, "0");
    const s = String(callSeconds % 60).padStart(2, "0");
    el("call-timer").textContent = `${m}:${s}`;
  }, 1000);
}

// ── Call Modal Helpers ─────────────────────────────────
function openCallModal(name, type) {
  el("localVideo").srcObject = localStream;
  el("call-with-name").textContent = name || "Calling…";
  el("call-timer").textContent = "Connecting…";
  el("cameraBtn").style.display = type === "video" ? "flex" : "none";
  new bootstrap.Modal(el("callModal")).show();
}

function hideBanner() {
  el("incoming-call-banner").style.display = "none";
}

// ── Cleanup ────────────────────────────────────────────
function cleanupCall() {
  clearTimeout(autoRejectTimer);
  autoRejectTimer = null;
  hideBanner();

  localStream?.getTracks().forEach((t) => t.stop());
  localStream = null;

  peerConnection?.close();
  peerConnection = null;

  clearInterval(callTimerInterval);
  callTimerInterval = null;
  callSeconds = 0;
  pendingCandidates = [];
  isCallerRole = false;
  callerInfo = null;
  isMuted = false;
  isCameraOff = false;

  el("localVideo").srcObject = null;
  el("remoteVideo").srcObject = null;

  // Reset button states
  el("muteBtn").innerHTML = '<i class="bi bi-mic-fill"></i>';
  el("muteBtn").classList.remove("muted");
  el("cameraBtn").innerHTML = '<i class="bi bi-camera-video-fill"></i>';
  el("cameraBtn").classList.remove("cam-off");

  ["callModal", "incomingCallModal"].forEach((id) => {
    const m = bootstrap.Modal.getInstance(el(id));
    m?.hide();
  });
}
