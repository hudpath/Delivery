// Shared by customer.html and driver.html.
// Protects the page: only logged-in users with the right role can stay.
import { auth, db } from "./firebase-config.js";
import {
  onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const expectedRole = document.body.dataset.role;

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.href = "index.html";
    return;
  }
  const snap = await getDoc(doc(db, "users", user.uid));
  if (!snap.exists()) {
    await signOut(auth);
    window.location.href = "index.html";
    return;
  }
  const profile = snap.data();
  if (profile.role !== expectedRole) {
    window.location.href = profile.role === "driver" ? "driver.html" : "customer.html";
    return;
  }
  document.getElementById("hello").textContent = "Hi, " + profile.name;
  document.getElementById("content").classList.remove("hidden");
});

document.getElementById("logout").addEventListener("click", async () => {
  await signOut(auth);
  window.location.href = "index.html";
});
