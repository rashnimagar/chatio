"use strict";

const escHtml = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

// formatTime — uses the visitor's local timezone automatically.
// Do NOT pass a locale string so the browser picks the system locale
// (e.g. Nepal = "01:36 AM", USA = "1:36 AM", Europe = "13:36").
const formatTime = (date) =>
  new Date(date).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

const formatDateSep = (date) => {
  const d = new Date(date);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
};

const el = (id) => document.getElementById(id);

// ── Sidebar tab switcher (Chats / Calls) ──────────────
window.switchSidebarTab = function (tab) {
  document.querySelectorAll(".sidebar-tab").forEach(function (btn) {
    btn.classList.toggle("active", btn.id === "tab-" + tab);
  });

  var friendsSearch = el("friends-search-wrap");
  var friendsList = el("friends-list");
  var callsList = el("calls-list");

  if (tab === "chats") {
    if (friendsSearch) friendsSearch.style.display = "";
    if (friendsList) friendsList.style.display = "";
    if (callsList) callsList.style.display = "none";
  } else {
    if (friendsSearch) friendsSearch.style.display = "none";
    if (friendsList) friendsList.style.display = "none";
    if (callsList) callsList.style.display = "flex";
    // Lazy-load on first open
    if (callsList && !callsList.dataset.loaded) {
      callsList.dataset.loaded = "1";
      if (typeof loadCallHistory === "function") loadCallHistory();
    }
  }
};

// ── Mobile panel navigation ────────────────────────────
(function () {
  var BP = 768,
    t;

  function isDashboard() {
    return document.body.classList.contains("lumi-dashboard-page");
  }

  function isMobile() {
    return window.innerWidth <= BP;
  }

  function applyLayout() {
    if (!isDashboard()) return;
    if (isMobile()) {
      // Only set default view if none is set yet
      if (!document.body.getAttribute("data-view")) {
        document.body.setAttribute("data-view", "friends");
        var nb = document.getElementById("nav-friends");
        if (nb) nb.classList.add("active");
      }
    } else {
      // Desktop — remove mobile view attribute so CSS shows all 3 columns
      document.body.removeAttribute("data-view");
    }
  }

  window.mobileView = function (view) {
    if (!isDashboard() || !isMobile()) return;
    document.body.setAttribute("data-view", view);

    // Update bottom nav tab highlights
    ["friends", "chat", "calls"].forEach(function (v) {
      var b = document.getElementById("nav-" + v);
      if (b) b.classList.toggle("active", v === view);
    });

    // Profile slides over chat — keep Chat tab highlighted
    if (view === "profile") {
      var cb = document.getElementById("nav-chat");
      if (cb) cb.classList.add("active");
      var fb = document.getElementById("nav-friends");
      if (fb) fb.classList.remove("active");
    }

    // Calls — lives inside sidebar-left, highlight Calls nav + lazy-load
    if (view === "calls") {
      switchSidebarTab("calls");
    }
  };

  document.addEventListener("DOMContentLoaded", applyLayout);
  window.addEventListener("resize", function () {
    clearTimeout(t);
    t = setTimeout(applyLayout, 30);
  });
})();
