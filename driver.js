// Delivery man dashboard: see open requests, accept them, and see your deliveries.
import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, doc, getDoc, setDoc, updateDoc, onSnapshot, query, where, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = (id) => document.getElementById(id);

const STATUS_TEXT = {
  requested: "Waiting for a delivery man",
  accepted: "Accepted - go to pickup",
  picked_up: "Picked up - on the way",
  delivered: "Delivered"
};

// The next button a delivery man sees for each status.
const NEXT_STEP = {
  accepted: { label: "Mark as picked up", status: "picked_up", timeField: "pickedUpAt" },
  picked_up: { label: "Mark as delivered", status: "delivered", timeField: "deliveredAt" }
};

function formatTime(ts) {
  return ts && ts.toMillis ? new Date(ts.toMillis()).toLocaleString() : "just now";
}

let currentUser = null;
let profile = null;
let started = false;

// Location sharing state
let watchId = null;
let wakeLock = null;
let lastPos = null;
let lastSent = 0;
let activeIds = [];

onAuthStateChanged(auth, async (user) => {
  if (!user || started) return;
  const snap = await getDoc(doc(db, "users", user.uid));
  if (!snap.exists()) return;
  currentUser = user;
  profile = snap.data();
  started = true;

  if (profile.verified !== true) {
    $("pending").classList.remove("hidden");
    return;
  }
  $("work").classList.remove("hidden");
  listenToOpenOrders();
  listenToMyOrders(user.uid);
});

function millis(order) {
  return order.createdAt && order.createdAt.toMillis ? order.createdAt.toMillis() : Date.now();
}

function addLine(parent, label, text) {
  const row = document.createElement("div");
  row.className = "line";
  const strong = document.createElement("strong");
  strong.textContent = label + ": ";
  row.appendChild(strong);
  row.appendChild(document.createTextNode(text));
  parent.appendChild(row);
}

function formatNaira(n) {
  return "₦" + Number(n).toLocaleString("en-NG");
}

function isActive(o) {
  return o.status === "accepted" || o.status === "picked_up";
}

function addMapLink(parent, label, address) {
  const row = document.createElement("div");
  row.className = "line";
  const a = document.createElement("a");
  a.href = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(address);
  a.target = "_blank";
  a.rel = "noopener";
  a.textContent = label;
  row.appendChild(a);
  parent.appendChild(row);
}

function buildCard(o, withAccept) {
  const card = document.createElement("div");
  card.className = "order";

  const badge = document.createElement("span");
  badge.className = "badge " + (o.status || "");
  badge.textContent = STATUS_TEXT[o.status] || o.status;
  card.appendChild(badge);

  const title = document.createElement("h3");
  title.textContent = o.item;
  card.appendChild(title);

  addLine(card, "Pickup", o.pickupAddress);
  addLine(card, "Drop-off", o.dropoffAddress);
  addLine(card, "Receiver", o.receiverName + " (" + o.receiverPhone + ")");
  if (typeof o.price === "number") {
    addLine(card, "Delivery fee", formatNaira(o.price) + " (cash on delivery)");
  }
  if (!withAccept) {
    addLine(card, "Customer", o.customerName + " (" + o.customerPhone + ")");
    if (o.acceptedAt) addLine(card, "Accepted", formatTime(o.acceptedAt));
    if (o.pickedUpAt) addLine(card, "Picked up", formatTime(o.pickedUpAt));
    if (o.deliveredAt) addLine(card, "Delivered", formatTime(o.deliveredAt));
    if (typeof o.rating === "number") {
      addLine(
        card,
        "Rating",
        "★".repeat(o.rating) + "☆".repeat(5 - o.rating) +
          (o.ratingComment ? " - " + o.ratingComment : "")
      );
    }

    if (isActive(o)) {
      addMapLink(card, "Open pickup in Maps", o.pickupAddress);
      addMapLink(card, "Open drop-off in Maps", o.dropoffAddress);
    }

    const next = NEXT_STEP[o.status];
    if (next) {
      const stepBtn = document.createElement("button");
      stepBtn.textContent = next.label;
      stepBtn.addEventListener("click", () => advanceOrder(o.id, next, stepBtn));
      card.appendChild(stepBtn);
    }
  }

  if (withAccept) {
    const btn = document.createElement("button");
    btn.textContent = "Accept delivery";
    btn.addEventListener("click", () => acceptOrder(o.id, btn));
    card.appendChild(btn);
  }
  return card;
}

function renderList(boxId, orders, withAccept, emptyText) {
  const box = $(boxId);
  box.textContent = "";
  if (orders.length === 0) {
    const empty = document.createElement("p");
    empty.className = "sub";
    empty.textContent = emptyText;
    box.appendChild(empty);
    return;
  }
  orders.forEach((o) => box.appendChild(buildCard(o, withAccept)));
}

function listenToOpenOrders() {
  const q = query(collection(db, "orders"), where("status", "==", "requested"));
  onSnapshot(
    q,
    (snap) => {
      $("openMsg").textContent = "";
      const orders = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      orders.sort((a, b) => millis(a) - millis(b)); // oldest first
      renderList("openOrders", orders, true, "No open requests right now.");
    },
    (err) => {
      $("openMsg").textContent = "Could not load requests (" + err.code + ")";
    }
  );
}

function listenToMyOrders(uid) {
  const q = query(collection(db, "orders"), where("driverId", "==", uid));
  onSnapshot(
    q,
    (snap) => {
      $("mineMsg").textContent = "";
      const orders = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      orders.sort((a, b) => millis(b) - millis(a));
      renderList("myOrders", orders, false, "You have no deliveries yet.");
      updateSharing(orders);
      updateRatingSummary(orders);
    },
    (err) => {
      $("mineMsg").textContent = "Could not load your deliveries (" + err.code + ")";
    }
  );
}

// ---------- Ratings ----------
// Average of the ratings customers gave on this delivery man's own orders.
function updateRatingSummary(orders) {
  const el = $("ratingSummary");
  const rated = orders.filter((o) => typeof o.rating === "number");
  if (rated.length === 0) {
    el.textContent = "No ratings yet.";
    return;
  }
  const avg = rated.reduce((sum, o) => sum + o.rating, 0) / rated.length;
  el.textContent = "Your rating: " + avg.toFixed(1) + " / 5 (" + rated.length +
    (rated.length === 1 ? " rating)" : " ratings)");
}

// ---------- Location sharing ----------
// Shares the phone's location while at least one delivery is active.
function showSharing() {
  const msg = $("shareMsg");
  msg.className = "ok";
  msg.textContent = "Sharing your location for " + activeIds.length +
    " active delivery(ies). Keep this page open and your screen on.";
}

function updateSharing(orders) {
  activeIds = orders.filter(isActive).map((o) => o.id);
  const msg = $("shareMsg");

  if (activeIds.length === 0) {
    stopSharing();
    msg.textContent = "";
    return;
  }
  if (!("geolocation" in navigator)) {
    msg.className = "error";
    msg.textContent = "This browser cannot share your location.";
    return;
  }
  if (watchId === null) {
    startSharing();
  } else if (lastPos) {
    showSharing();
    pushLocation(true); // a new delivery just became active
  }
}

function startSharing() {
  watchId = navigator.geolocation.watchPosition(onPosition, onPositionError, {
    enableHighAccuracy: true,
    maximumAge: 5000,
    timeout: 20000
  });
  requestWakeLock();
}

function stopSharing() {
  if (watchId !== null) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }
  releaseWakeLock();
  lastPos = null;
  lastSent = 0;
}

function onPosition(pos) {
  lastPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
  showSharing();
  pushLocation(false);
}

function onPositionError(err) {
  const msg = $("shareMsg");
  msg.className = "error";
  msg.textContent = err.code === 1
    ? "Location is blocked. Allow location for this site in Chrome (tap the icon next to the address, then Permissions), then refresh."
    : "Could not get your location. Check that GPS is on.";
}

async function pushLocation(force) {
  if (!lastPos) return;
  const now = Date.now();
  if (!force && now - lastSent < 8000) return; // send about every 8 seconds
  lastSent = now;
  for (const id of [...activeIds]) {
    if (!activeIds.includes(id)) continue; // delivery finished meanwhile
    try {
      await setDoc(doc(db, "tracking", id), {
        lat: lastPos.lat,
        lng: lastPos.lng,
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      const msg = $("shareMsg");
      msg.className = "error";
      msg.textContent = "Could not send your location (" + (err.code || err.message) + ").";
    }
  }
}

// Asks the phone to keep the screen on, because location sharing pauses when it locks.
async function requestWakeLock() {
  try {
    if ("wakeLock" in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => { wakeLock = null; });
    }
  } catch (e) {
    // Not supported or refused. Sharing still works while the screen stays on.
  }
}

function releaseWakeLock() {
  if (wakeLock) {
    wakeLock.release().catch(() => {});
    wakeLock = null;
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && watchId !== null) requestWakeLock();
});

async function advanceOrder(orderId, step, btn) {
  // Marking delivered cannot be undone, so ask first.
  if (step.status === "delivered" && !confirm("Mark this delivery as delivered?")) return;
  $("mineMsg").textContent = "";
  btn.disabled = true;
  try {
    await updateDoc(doc(db, "orders", orderId), {
      status: step.status,
      [step.timeField]: serverTimestamp()
    });
  } catch (err) {
    btn.disabled = false;
    $("mineMsg").textContent = "Could not update (" + (err.code || err.message) + ").";
  }
}

async function acceptOrder(orderId, btn) {
  $("openMsg").textContent = "";
  btn.disabled = true;
  try {
    await updateDoc(doc(db, "orders", orderId), {
      status: "accepted",
      driverId: currentUser.uid,
      driverName: profile.name,
      driverPhone: profile.phone,
      acceptedAt: serverTimestamp()
    });
  } catch (err) {
    btn.disabled = false;
    $("openMsg").textContent =
      err.code === "permission-denied"
        ? "Could not accept. Someone else may have taken it already."
        : "Could not accept (" + (err.code || err.message) + ").";
  }
}
