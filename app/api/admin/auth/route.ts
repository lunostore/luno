import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import crypto from "crypto";
import admin from "firebase-admin";
import { adminAuth } from "@/lib/firebase/admin";

const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const PRIMARY_ADMIN_EMAIL = "lunoegypt@gmail.com";

function getSigningSecret(): string {
  return (
    process.env.ADMIN_SESSION_SECRET ||
    process.env.FIREBASE_ADMIN_PRIVATE_KEY ||
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY ||
    "luno-store-session-key"
  );
}

function createSignedSessionToken(payload: { uid: string; email: string; exp: number }): string {
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(payloadB64)
    .digest("base64url");
  return `luno_v1.${payloadB64}.${sig}`;
}

async function verifyIdTokenViaRest(idToken: string): Promise<{ uid: string; email: string } | null> {
  const apiKey =
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "AIzaSyAtPgi9kUcnFPub9nn2yDY4fL8ngWjCpHg";

  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
      cache: "no-store",
    }
  );

  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as {
    users?: Array<{ localId?: string; email?: string }>;
  } | null;

  const user = data?.users?.[0];
  if (!user?.localId || !user?.email) return null;
  return { uid: user.localId, email: user.email.toLowerCase() };
}

async function verifyIsAdminUser(uid: string, email: string, idToken: string): Promise<boolean> {
  if (email.toLowerCase() === PRIMARY_ADMIN_EMAIL) return true;

  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "luno-629e0";
  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/admins/${encodeURIComponent(uid)}`,
    {
      headers: { Authorization: `Bearer ${idToken}` },
      cache: "no-store",
    }
  );
  return res.ok;
}

export async function POST(request: NextRequest) {
  try {
    const { idToken } = (await request.json()) as { idToken?: string };

    if (!idToken || typeof idToken !== "string") {
      return NextResponse.json({ error: "Missing idToken" }, { status: 400 });
    }

    let cookieValue: string;

    if (admin.apps.length > 0) {
      // Primary path: verify with Firebase Admin SDK & issue official session cookie
      const decoded = await admin.auth().verifyIdToken(idToken);
      const email = (decoded.email || "").toLowerCase();
      const isAuthorized =
        email === PRIMARY_ADMIN_EMAIL ||
        (await admin.firestore().collection("admins").doc(decoded.uid).get()).exists;

      if (!isAuthorized) {
        return NextResponse.json({ error: "Forbidden: Not an admin account" }, { status: 403 });
      }

      cookieValue = await adminAuth.createSessionCookie(idToken, {
        expiresIn: SESSION_DURATION_MS,
      });
    } else {
      // Fallback path: verify token with Firebase Identity Toolkit REST API & issue HMAC-signed session cookie
      const verified = await verifyIdTokenViaRest(idToken);
      if (!verified) {
        return NextResponse.json({ error: "Invalid Firebase ID token" }, { status: 401 });
      }

      const isAuthorized = await verifyIsAdminUser(verified.uid, verified.email, idToken);
      if (!isAuthorized) {
        return NextResponse.json({ error: "Forbidden: Not an admin account" }, { status: 403 });
      }

      cookieValue = createSignedSessionToken({
        uid: verified.uid,
        email: verified.email,
        exp: Date.now() + SESSION_DURATION_MS,
      });
    }

    const response = NextResponse.json({ success: true });
    response.cookies.set("luno-admin-session", cookieValue, {
      maxAge: SESSION_DURATION_MS / 1000,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
    });

    return response;
  } catch (err) {
    console.error("Auth cookie error:", err);
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
}

export async function DELETE() {
  const response = NextResponse.json({ success: true });
  response.cookies.delete("luno-admin-session");
  return response;
}
