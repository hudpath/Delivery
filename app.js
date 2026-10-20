import { auth, db } from "./firebase-config.js";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  doc, setDoc, getDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
let signupMode = false;
let busy = false;

function goToDashboard(role) {
  window.location.href = role === "driver" ? "driver.html" : "customer.html";
}

function friendlyError(err) {
  const map = {
    "auth/email-already-in-use": "That email is already registered. Try logging in.",
    "auth/invalid-credential": "Wrong email or password.",
    "auth/weak-password": "Password must be at least 6 characters.",
    "auth/invalid-email": "Please enter a valid email."
  };
  return map[err.code] || ("Something went wrong (" + (err.code || err.message) + "). Please try again.");
}

$("toggle").addEventListener("click", () => {
  signupMode = !signupMode;
  $("signupFields").classList.toggle("hidden", !signupMode);
  $("title").textContent = signupMode ? "Create account" : "Welcome back";
  $("sub").textContent = signupMode
    ? "Join as a customer or a delivery man."
    : "Log in to send or deliver packages.";
  $("submitBtn").textContent = signupMode ? "Sign up" : "Log in";
  $("toggle").textContent = signupMode
    ? "Already have an account? Log in"
    : "New here? Create an account";
  $("error").textContent = "";
});

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("error").textContent = "";
  busy = true;
  try {
    const email = $("email").value.trim();
    const password = $("password").value;

    if (signupMode) {
      const name = $("name").value.trim();
      const phone = $("phone").value.trim();
      const role = $("role").value;
      if (!name || !phone) {
        $("error").textContent = "Please enter your name and phone number.";
        busy = false;
        return;
      }
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await setDoc(doc(db, "users", cred.user.uid), {
        name, phone, email, role,
        verified: role === "customer", // drivers must be verified later
        createdAt: serverTimestamp()
      });
      goToDashboard(role);
    } else {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      const snap = await getDoc(doc(db, "users", cred.user.uid));
      goToDashboard(snap.exists() ? snap.data().role : "customer");
    }
  } catch (err) {
    $("error").textContent = friendlyError(err);
  } finally {
    busy = false;
  }
});

// Already logged in? Skip the login page.
onAuthStateChanged(auth, async (user) => {
  if (!user || busy) return;
  const snap = await getDoc(doc(db, "users", user.uid));
  if (snap.exists()) goToDashboard(snap.data().role);
});
