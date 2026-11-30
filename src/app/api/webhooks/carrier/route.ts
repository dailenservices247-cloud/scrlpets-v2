import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_REPLAY_AGE_SECONDS = 300;

function parseCarrierSignature(header: string | null): { ts: number; v1: string } | null {
  if (!header) return null;
  let ts: number | null = null;
  let v1: string | null = null;
  for (const part of header.split(",")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key === "t") {
      const n = Number(val);
      if (Number.isInteger(n) && n > 0) ts = n;
    } else if (key === "v1" && /^[0-9a-f]{64}$/i.test(val)) {
      v1 = val.toLowerCase();
    }
  }
  return ts && v1 ? { ts, v1 } : null;
}

export async function POST(request: Request) {
  const secret = process.env.CARRIER_WEBHOOK_SECRET?.trim();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!secret || !url || !serviceKey) {
    return NextResponse.json({ error: "carrier_webhook_unconfigured" }, { status: 503 });
  }

  const rawBody = await request.text();
  const parsedSig = parseCarrierSignature(
    request.headers.get("x-scrlpets-carrier-signature"),
  );
  if (!parsedSig) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - parsedSig.ts) > MAX_REPLAY_AGE_SECONDS) {
    return NextResponse.json({ error: "signature_expired" }, { status: 401 });
  }

  const expectedHex = createHmac("sha256", secret)
    .update(`${parsedSig.ts}.${rawBody}`)
    .digest("hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  const receivedBuf = Buffer.from(parsedSig.v1, "hex");
  if (
    expectedBuf.length !== receivedBuf.length ||
    !timingSafeEqual(expectedBuf, receivedBuf)
  ) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  }

  let body: {
    orderId?: string;
    status?: string;
    carrier?: string;
    trackingNumber?: string;
    note?: string;
  };
  try {
    body = JSON.parse(rawBody) as typeof body;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  if (!body.orderId || !UUID_REGEX.test(body.orderId)) {
    return NextResponse.json({ error: "invalid_order_id" }, { status: 400 });
  }

  if (body.status === "delivered") {
    const admin = createClient(url, serviceKey);
    const note =
      body.note?.trim() ||
      `Carrier webhook confirmed delivery (${[body.carrier, body.trackingNumber].filter(Boolean).join(" ") || "tracking verified"})`;
    const { error } = await admin.rpc("confirm_shipment_delivered", {
      target_order: body.orderId,
      delivery_note: note,
    });
    if (error && !error.message.includes("not_dispatched")) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
  }

  return NextResponse.json({ ok: true });
}
