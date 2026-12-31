import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

function base64UrlToUint8Array(base64Url: string): Uint8Array {
  const padded = base64Url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (base64Url.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64UrlJson(base64Url: string): Record<string, unknown> | null {
  try {
    const bytes = base64UrlToUint8Array(base64Url);
    const jsonStr = new TextDecoder().decode(bytes);
    return JSON.parse(jsonStr) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function getSigningSecret(): string {
  return (
    process.env.ADMIN_SESSION_SECRET ||
    process.env.FIREBASE_ADMIN_PRIVATE_KEY ||
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY ||
    "luno-store-session-key"
  );
}

async function verifySessionCookie(token: string): Promise<boolean> {
  if (!token) return false;

  // Format 1: HMAC-signed stateless admin session cookie ("luno_v1.<payloadB64>.<sigB64>")
  if (token.startsWith("luno_v1.")) {
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const [, payloadB64, sigB64] = parts;

    const payload = decodeBase64UrlJson(payloadB64);
    if (!payload || typeof payload.exp !== "number" || payload.exp <= Date.now()) {
      return false;
    }

    try {
      const enc = new TextEncoder();
      const key = await crypto.subtle.importKey(
        "raw",
        enc.encode(getSigningSecret()),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["verify"]
      );

      const sigBytes = base64UrlToUint8Array(sigB64);
      const valid = await crypto.subtle.verify(
        "HMAC",
        key,
        sigBytes.buffer as ArrayBuffer,
        enc.encode(payloadB64)
      );
      return valid;
    } catch {
      return false;
    }
  }

  // Format 2: Official Firebase Admin Session Cookie JWT ("<header>.<payload>.<sig>")
  const jwtParts = token.split(".");
  if (jwtParts.length === 3) {
    const payload = decodeBase64UrlJson(jwtParts[1]);
    if (!payload || typeof payload.exp !== "number") return false;
    // JWT exp is in seconds
    return payload.exp * 1000 > Date.now();
  }

  return false;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Always allow the login page itself
  if (pathname === "/admin/login" || pathname.startsWith("/admin/login/")) {
    return NextResponse.next();
  }

  const sessionCookie = request.cookies.get("luno-admin-session")?.value;
  const isValid = sessionCookie ? await verifySessionCookie(sessionCookie) : false;

  if (!isValid) {
    const loginUrl = new URL("/admin/login", request.url);
    const response = NextResponse.redirect(loginUrl);
    if (sessionCookie) {
      response.cookies.delete("luno-admin-session");
    }
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*"],
};
