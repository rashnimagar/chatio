"use strict";

// ── Constants & State ──────────────────────────────────
const socket = io();
const currentUserId = parseInt(
  document.getElementById("app-data").dataset.userId,
  10,
);

let currentFriendId = null;
let peerConnection = null;
let localStream = null;
let callType = "audio";
let callerInfo = null;
let callTimerInterval = null;
let callSeconds = 0;
let isMuted = false;
let isCameraOff = false;
let pendingCandidates = [];
let isCallerRole = false;

const ICE_CONFIG = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    {
      urls: [
        "turn:openrelay.metered.ca:80",
        "turn:openrelay.metered.ca:443",
        "turn:openrelay.metered.ca:443?transport=tcp",
      ],
      username: "openrelayproject",
      credential: "openrelayproject",
    },
  ],
};

// ── Load dependencies in order ─────────────────────────
(function loadScripts() {
  const base = document.currentScript.src.replace(/dashboard\.js.*$/, "");
  const files = [
    "utils.js",
    "webrtc.js",
    "calls.js",
    "chat.js",
    "group.js",
    "group_calls.js",
  ];

  files.reduce((chain, file) => {
    return chain.then(
      () =>
        new Promise((resolve, reject) => {
          const s = document.createElement("script");
          s.src = base + file;
          s.onload = resolve;
          s.onerror = () => reject(new Error(`Failed to load ${file}`));
          document.head.appendChild(s);
        }),
    );
  }, Promise.resolve());
})();
