// Customer dashboard: create delivery requests and see your own requests live.
import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, addDoc, doc, getDoc, updateDoc, onSnapshot, query, where, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = (id) => document.getElementById(id);

const STATUS_TEXT = {
  requested: "Waiting for a delivery man",
  accepted: "Delivery man assigned",
  picked_up: "Picked up - on the way",
  delivered: "Delivered"
};

function formatTime(ts) {
  return ts && ts.toMillis ? new Date(ts.toMillis()).toLocaleString() : "just now";
}

let currentUser = null;
let profile = null;
let unsubscribe = null;

// Live tracking state
const COUNTRY_HINT = "Nigeria"; // added to addresses when placing map pins
let map = null;
let markers = [];       // pickup and drop-off pins
let driverMarker = null;
let trackedId = null;   // order currently shown on the map
let trackUnsub = null;
let trackToken = 0;     // lets old pin lookups stop when the map changes
let lastFix = null;     // time of the delivery man's latest location
let statusTimer = null;

const drafts = {}; // rating forms in progress, so they survive list refreshes

function formatNaira(n) {
  return "₦" + Number(n).toLocaleString("en-NG");
}

function isActive(o) {
  return o.status === "accepted" || o.status === "picked_up";
}

onAuthStateChanged(auth, async (user) => {
  if (!user) return;
  currentUser = user;
  const snap = await getDoc(doc(db, "users", user.uid));
  if (!snap.exists()) return;
  profile = snap.data();
  listenToOrders(user.uid);
});

function millis(order) {
  // Right after creating an order the server time is not set yet.
  return order.createdAt && order.createdAt.toMillis ? order.createdAt.toMillis() : Date.now();
}

function listenToOrders(uid) {
  if (unsubscribe) unsubscribe();
  const q = query(collection(db, "orders"), where("customerId", "==", uid));
  unsubscribe = onSnapshot(
    q,
    (snap) => {
      $("listMsg").textContent = "";
      const orders = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      orders.sort((a, b) => millis(b) - millis(a));
      renderOrders(orders);
      if (trackedId) {
        const t = orders.find((x) => x.id === trackedId);
        if (!t || !isActive(t)) closeTracking(); // delivery finished
      }
    },
    (err) => {
      $("listMsg").textContent = "Could not load requests (" + err.code + ")";
    }
  );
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

function renderOrders(orders) {
  const box = $("orders");
  box.textContent = "";
  if (orders.length === 0) {
    const empty = document.createElement("p");
    empty.className = "sub";
    empty.textContent = "No requests yet.";
    box.appendChild(empty);
    return;
  }
  orders.forEach((o) => {
    const card = document.createElement("div");
    card.className = "order";

    const badge = document.createElement("span");
    badge.className = "badge " + (o.status || "");
    badge.textContent = STATUS_TEXT[o.status] || o.status;
    card.appendChild(badge);

    const title = document.createElement("h3");
    title.textContent = o.item;
    card.appendChild(title);

    addLine(card, "From", o.pickupAddress);
    addLine(card, "To", o.dropoffAddress);
    addLine(card, "Receiver", o.receiverName + " (" + o.receiverPhone + ")");
    if (typeof o.price === "number") {
      addLine(card, "Delivery fee", formatNaira(o.price) + " (cash on delivery)");
    }
    if (o.driverName) {
      addLine(card, "Delivery man", o.driverName + " (" + o.driverPhone + ")");
    }
    addLine(card, "Requested", new Date(millis(o)).toLocaleString());
    if (o.acceptedAt) addLine(card, "Accepted", formatTime(o.acceptedAt));
    if (o.pickedUpAt) addLine(card, "Picked up", formatTime(o.pickedUpAt));
    if (o.deliveredAt) addLine(card, "Delivered", formatTime(o.deliveredAt));

    if (o.status === "delivered") {
      if (typeof o.rating === "number") {
        addLine(
          card,
          "Your rating",
          "★".repeat(o.rating) + "☆".repeat(5 - o.rating) +
            (o.ratingComment ? " - " + o.ratingComment : "")
        );
      } else {
        card.appendChild(buildRatingForm(o));
      }
    }

    if (isActive(o)) {
      const trackBtn = document.createElement("button");
      trackBtn.textContent = "Track delivery";
      trackBtn.addEventListener("click", () => openTracking(o));
      card.appendChild(trackBtn);
    }

    box.appendChild(card);
  });
}

// ---------- Ratings ----------
function buildRatingForm(o) {
  const draft = drafts[o.id] || (drafts[o.id] = { stars: 0, comment: "" });
  const box = document.createElement("div");
  box.className = "rate";

  const label = document.createElement("div");
  label.className = "line";
  label.textContent = "Rate this delivery";
  box.appendChild(label);

  const starRow = document.createElement("div");
  starRow.className = "stars";
  const starBtns = [];
  const paint = () => {
    starBtns.forEach((b, i) => { b.textContent = i < draft.stars ? "★" : "☆"; });
  };
  for (let i = 1; i <= 5; i++) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "star";
    b.setAttribute("aria-label", i + (i === 1 ? " star" : " stars"));
    b.addEventListener("click", () => { draft.stars = i; paint(); });
    starBtns.push(b);
    starRow.appendChild(b);
  }
  paint();
  box.appendChild(starRow);

  const input = document.createElement("input");
  input.placeholder = "Comment (optional)";
  input.maxLength = 300;
  input.value = draft.comment;
  input.addEventListener("input", () => { draft.comment = input.value; });
  box.appendChild(input);

  const msg = document.createElement("div");
  msg.className = "error";

  const submit = document.createElement("button");
  submit.type = "button";
  submit.textContent = "Submit rating";
  submit.addEventListener("click", () => submitRating(o.id, draft, submit, msg));
  box.appendChild(submit);
  box.appendChild(msg);
  return box;
}

async function submitRating(orderId, draft, btn, msg) {
  msg.textContent = "";
  if (draft.stars < 1) {
    msg.textContent = "Tap a star to choose your rating.";
    return;
  }
  btn.disabled = true;
  try {
    await updateDoc(doc(db, "orders", orderId), {
      rating: draft.stars,
      ratingComment: draft.comment.trim(),
      ratedAt: serverTimestamp()
    });
    delete drafts[orderId];
  } catch (err) {
    btn.disabled = false;
    msg.textContent = "Could not save rating (" + (err.code || err.message) + ").";
  }
}

// ---------- Live tracking map ----------
const geoCache = new Map();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Turns a typed address into map coordinates (best effort, may find nothing).
async function geocode(address) {
  const key = address.toLowerCase();
  if (geoCache.has(key)) return geoCache.get(key);
  let result = null;
  try {
    const q = encodeURIComponent(address + ", " + COUNTRY_HINT);
    const res = await fetch(
      "https://nominatim.openstreetmap.org/search?format=json&limit=1&q=" + q
    );
    if (res.ok) {
      const data = await res.json();
      if (data.length) {
        result = { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
      }
    }
  } catch (e) {
    // No pin if the lookup fails. The live tracking still works.
  }
  geoCache.set(key, result);
  return result;
}

function fitMap() {
  const all = driverMarker ? [driverMarker, ...markers] : markers;
  if (all.length === 0) return;
  map.fitBounds(L.featureGroup(all).getBounds().pad(0.3), { maxZoom: 16 });
}

function clearMarkers() {
  markers.forEach((m) => m.remove());
  markers = [];
  if (driverMarker) {
    driverMarker.remove();
    driverMarker = null;
  }
}

async function addAddressPins(order, token) {
  const stops = [
    { label: "Pickup", address: order.pickupAddress, color: "#1a7f3c" },
    { label: "Drop-off", address: order.dropoffAddress, color: "#c0262d" }
  ];
  for (const s of stops) {
    const point = await geocode(s.address);
    if (token !== trackToken) return; // map was closed or changed
    if (point) {
      const pin = L.circleMarker([point.lat, point.lng], {
        radius: 8, color: s.color, fillColor: s.color, fillOpacity: 0.9
      }).addTo(map).bindTooltip(s.label, { permanent: true, direction: "top" });
      markers.push(pin);
      fitMap();
    }
    await sleep(1100); // the free address service allows about 1 request per second
  }
}

function refreshTrackStatus() {
  const el = $("trackStatus");
  if (!lastFix) {
    el.textContent = "Waiting for the delivery man's location...";
    return;
  }
  const secs = Math.round((Date.now() - lastFix) / 1000);
  el.textContent = secs > 60
    ? "Last seen " + new Date(lastFix).toLocaleTimeString() +
      ". The delivery man may have closed the page or lost signal."
    : "Live. Updated " + new Date(lastFix).toLocaleTimeString() + ".";
}

function openTracking(order) {
  closeTracking();
  trackedId = order.id;
  const token = ++trackToken;
  lastFix = null;

  $("trackPanel").classList.remove("hidden");
  $("trackTitle").textContent = "Tracking: " + order.item;
  refreshTrackStatus();

  if (typeof L === "undefined") {
    $("trackStatus").textContent = "The map could not load. Check your internet and refresh.";
    return;
  }

  if (!map) {
    map = L.map("map").setView([9.082, 8.6753], 6); // centre of Nigeria until we have a location
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors"
    }).addTo(map);
  }
  map.invalidateSize();

  addAddressPins(order, token);

  trackUnsub = onSnapshot(
    doc(db, "tracking", order.id),
    (snap) => {
      if (!snap.exists()) {
        refreshTrackStatus();
        return;
      }
      const d = snap.data();
      if (typeof d.lat !== "number" || typeof d.lng !== "number") return;
      const ll = [d.lat, d.lng];
      if (!driverMarker) {
        driverMarker = L.circleMarker(ll, {
          radius: 10, color: "#0b6bcb", fillColor: "#0b6bcb", fillOpacity: 0.9
        }).addTo(map).bindTooltip("Delivery man", { permanent: true, direction: "top" });
        fitMap();
      } else {
        driverMarker.setLatLng(ll);
        if (!map.getBounds().contains(ll)) map.panTo(ll);
      }
      lastFix = d.updatedAt && d.updatedAt.toMillis ? d.updatedAt.toMillis() : Date.now();
      refreshTrackStatus();
    },
    (err) => {
      $("trackStatus").textContent = "Could not load location (" + err.code + ").";
    }
  );

  statusTimer = setInterval(refreshTrackStatus, 15000);
  $("trackPanel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function closeTracking() {
  if (trackUnsub) { trackUnsub(); trackUnsub = null; }
  if (statusTimer) { clearInterval(statusTimer); statusTimer = null; }
  trackToken++;
  trackedId = null;
  lastFix = null;
  if (map) clearMarkers();
  $("trackPanel").classList.add("hidden");
}

$("closeTrack").addEventListener("click", closeTracking);

$("orderForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("formMsg");
  msg.className = "error";
  msg.textContent = "";

  if (!currentUser || !profile) {
    msg.textContent = "Still loading your profile. Try again in a moment.";
    return;
  }

  const data = {
    customerId: currentUser.uid,
    customerName: profile.name,
    customerPhone: profile.phone,
    pickupAddress: $("pickup").value.trim(),
    dropoffAddress: $("dropoff").value.trim(),
    item: $("item").value.trim(),
    receiverName: $("receiverName").value.trim(),
    receiverPhone: $("receiverPhone").value.trim(),
    price: Math.round(Number($("price").value)),
    paymentMethod: "cash",
    status: "requested",
    driverId: null,
    createdAt: serverTimestamp()
  };

  if (!data.pickupAddress || !data.dropoffAddress || !data.item ||
      !data.receiverName || !data.receiverPhone) {
    msg.textContent = "Please fill in every field.";
    return;
  }
  if (!Number.isFinite(data.price) || data.price < 100 || data.price > 1000000) {
    msg.textContent = "Enter a delivery fee between ₦100 and ₦1,000,000.";
    return;
  }

  const btn = $("sendBtn");
  btn.disabled = true;
  try {
    await addDoc(collection(db, "orders"), data);
    $("orderForm").reset();
    msg.className = "ok";
    msg.textContent = "Request sent. A delivery man will pick it up soon.";
  } catch (err) {
    msg.textContent = "Could not send request (" + (err.code || err.message) + ").";
  } finally {
    btn.disabled = false;
  }
});
map);
  }
  map.invalidateSize();

  addAddressPins(order, token);

  trackUnsub = onSnapshot(
    doc(db, "tracking", order.id),
    (snap) => {
      if (!snap.exists()) {
        refreshTrackStatus();
        return;
      }
      const d = snap.data();
      if (typeof d.lat !== "number" || typeof d.lng !== "number") return;
      const ll = [d.lat, d.lng];
      if (!driverMarker) {
        driverMarker = L.circleMarker(ll, {
          radius: 10, color: "#0b6bcb", fillColor: "#0b6bcb", fillOpacity: 0.9
        }).addTo(map).bindTooltip("Delivery man", { permanent: true, direction: "top" });
        fitMap();
      } else {
        driverMarker.setLatLng(ll);
        if (!map.getBounds().contains(ll)) map.panTo(ll);
      }
      lastFix = d.updatedAt && d.updatedAt.toMillis ? d.updatedAt.toMillis() : Date.now();
      refreshTrackStatus();
    },
    (err) => {
      $("trackStatus").textContent = "Could not load location (" + err.code + ").";
    }
  );

  statusTimer = setInterval(refreshTrackStatus, 15000);
  $("trackPanel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function closeTracking() {
  if (trackUnsub) { trackUnsub(); trackUnsub = null; }
  if (statusTimer) { clearInterval(statusTimer); statusTimer = null; }
  trackToken++;
  trackedId = null;
  lastFix = null;
  if (map) clearMarkers();
  $("trackPanel").classList.add("hidden");
}

$("closeTrack").addEventListener("click", closeTracking);

$("orderForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("formMsg");
  msg.className = "error";
  msg.textContent = "";

  if (!currentUser || !profile) {
    msg.textContent = "Still loading your profile. Try again in a moment.";
    return;
  }

  const data = {
    customerId: currentUser.uid,
    customerName: profile.name,
    customerPhone: profile.phone,
    pickupAddress: $("pickup").value.trim(),
    dropoffAddress: $("dropoff").value.trim(),
    item: $("item").value.trim(),
    receiverName: $("receiverName").value.trim(),
    receiverPhone: $("receiverPhone").value.trim(),
    price: Math.round(Number($("price").value)),
    paymentMethod: "cash",
    status: "requested",
    driverId: null,
    createdAt: serverTimestamp()
  };

  if (!data.pickupAddress || !data.dropoffAddress || !data.item ||
      !data.receiverName || !data.receiverPhone) {
    msg.textContent = "Please fill in every field.";
    return;
  }
  if (!Number.isFinite(data.price) || data.price < 100 || data.price > 1000000) {
    msg.textContent = "Enter a delivery fee between ₦100 and ₦1,000,000.";
    return;
  }

  const btn = $("sendBtn");
  btn.disabled = true;
  try {
    await addDoc(collection(db, "orders"), data);
    $("orderForm").reset();
    msg.className = "ok";
    msg.textContent = "Request sent. A delivery man will pick it up soon.";
  } catch (err) {
    msg.textContent = "Could not send request (" + (err.code || err.message) + ").";
  } finally {
    btn.disabled = false;
  }
});
