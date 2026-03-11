"use strict";

// ═══════════════════════════════════════════════════════
// WebRTC
// ═══════════════════════════════════════════════════════

function createPeerConnection(remoteUserId) {
  peerConnection = new RTCPeerConnection(ICE_CONFIG);

  // add tracks
  localStream.getTracks().forEach((track) => {
    const sender = peerConnection.addTrack(track, localStream);

    // apply bitrate to video sender
    if (track.kind === "video") {
      const params = sender.getParameters();

      if (!params.encodings || !params.encodings.length) {
        params.encodings = [{}];
      }

      params.encodings[0].maxBitrate = 5000000;
      params.encodings[0].maxFramerate = 60;
      params.degradationPreference = "maintain-resolution";

      sender.setParameters(params).catch(console.error);
    }
  });

  peerConnection.ontrack = (event) => {
    const rv = el("remoteVideo");
    if (!rv.srcObject) {
      rv.srcObject = event.streams[0];
    }
  };

  peerConnection.onicecandidate = ({ candidate }) => {
    if (candidate)
      socket.emit("ice_candidate", {
        candidate,
        from_user_id: currentUserId,
        receiver_id: remoteUserId,
      });
  };

  peerConnection.onconnectionstatechange = () => {
    const state = peerConnection.connectionState;

    if (state === "connected") startCallTimer();

    if (state === "failed") cleanupCall(); // "disconnected" is transient, ignore it
  };
}

async function getMedia(withVideo) {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
    video: withVideo
      ? {
          width: { min: 1280, ideal: 1920, max: 3840 },
          height: { min: 720, ideal: 1080, max: 2160 },
          frameRate: { ideal: 60, max: 60 },
          facingMode: "user",
          resizeMode: "crop-and-scale",
        }
      : false,
  });
}

// ── Receiver: got offer → create answer ───────────────
socket.on("webrtc_offer", async (data) => {
  if (!peerConnection) {
    createPeerConnection(data.from_user_id);
  }
  try {
    await peerConnection.setRemoteDescription(
      new RTCSessionDescription(data.offer),
    );
    await flushPendingCandidates();

    const answer = await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(answer);
    socket.emit("webrtc_answer", {
      answer: peerConnection.localDescription,
      caller_id: data.from_user_id,
    });
  } catch (e) {
    console.error("Answer error:", e);
  }
});

// ── Caller: got answer ─────────────────────────────────
socket.on("webrtc_answer", async (data) => {
  if (!peerConnection) return;
  try {
    await peerConnection.setRemoteDescription(
      new RTCSessionDescription(data.answer),
    );
    await flushPendingCandidates();
  } catch (e) {
    console.error("Answer set error:", e);
  }
});

// ── ICE Candidates ─────────────────────────────────────
socket.on("ice_candidate", async (data) => {
  if (!data.candidate) return;
  if (peerConnection?.remoteDescription) {
    try {
      await peerConnection.addIceCandidate(new RTCIceCandidate(data.candidate));
    } catch (e) {
      console.warn("ICE error:", e);
    }
  } else {
    pendingCandidates.push(data.candidate);
  }
});

async function flushPendingCandidates() {
  for (const c of pendingCandidates) {
    try {
      await peerConnection.addIceCandidate(new RTCIceCandidate(c));
    } catch {}
  }
  pendingCandidates = [];
}
