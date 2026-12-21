import { NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import clientPromise from "@/lib/mongodb";
import { processOmisePayment } from "@/lib/omisePayment";

export const runtime = "nodejs";

function verifyOmiseSignature(
  rawBody: string,
  signatureHeader: string | null,
  timestampHeader: string | null
): boolean {
  const secretBase64 = process.env.OMISE_WEBHOOK_SECRET;

  if (!secretBase64 || !signatureHeader || !timestampHeader) {
    return false;
  }

  if (!/^\d+$/.test(timestampHeader)) {
    return false;
  }

  const timestamp = Number(timestampHeader);

  if (!Number.isSafeInteger(timestamp)) {
    return false;
  }

  // ป้องกัน Replay Attack: อนุญาตความคลาดเคลื่อนไม่เกิน 5 นาที
  const nowSeconds = Math.floor(Date.now() / 1000);

  if (Math.abs(nowSeconds - timestamp) > 300) {
    return false;
  }

  const secret = Buffer.from(secretBase64, "base64");

  if (secret.length === 0) {
    return false;
  }

  const expectedSignature = createHmac("sha256", secret)
    .update(`${timestampHeader}.${rawBody}`, "utf8")
    .digest();

  // รองรับหลาย Signature ในช่วง Secret Rotation
  const signatures = signatureHeader
    .split(",")
    .map((value) => value.trim());

  for (const signature of signatures) {
    if (!/^[a-fA-F0-9]{64}$/.test(signature)) {
      continue;
    }

    const receivedSignature = Buffer.from(signature, "hex");

    if (
      receivedSignature.length === expectedSignature.length &&
      timingSafeEqual(receivedSignature, expectedSignature)
    ) {
      return true;
    }
  }

  return false;
}

export async function POST(req: Request) {
  try {
    // ต้องอ่าน Raw Body ก่อน parse JSON
    const rawBody = await req.text();

    const signature = req.headers.get("Omise-Signature");
    const timestamp = req.headers.get("Omise-Signature-Timestamp");

    if (!verifyOmiseSignature(rawBody, signature, timestamp)) {
      return NextResponse.json(
        { success: false, error: "Invalid webhook signature" },
        { status: 401 }
      );
    }

    let event: any;

    try {
      event = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { success: false, error: "Invalid JSON payload" },
        { status: 400 }
      );
    }

    // สนใจเฉพาะ Event ที่แจ้งว่า Charge สำเร็จ
    if (event?.key !== "charge.complete") {
      return NextResponse.json({
        success: true,
        received: true,
        ignored: true,
      });
    }

    const chargeId = event?.data?.id;

    if (
      typeof chargeId !== "string" ||
      !chargeId.startsWith("chrg_")
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid charge ID" },
        { status: 400 }
      );
    }

    const client = await clientPromise;
    const db = client.db("laundry");

    const events = db.collection<{ _id: string; [key: string]: any }>("omiseWebhookEvents");
    const sessions = db.collection("paymentSessions");

    // บันทึก Event ที่ตรวจลายเซ็นผ่านแล้วก่อนประมวลผล
    // ใช้ chargeId เป็น _id เพื่อป้องกันการบันทึกซ้ำ
    await events.updateOne(
      { _id: chargeId },
      {
        $setOnInsert: {
          chargeId,
          eventId: event.id || null,
          eventKey: event.key,
          eventStatus: event.data?.status || null,
          eventAmount: event.data?.amount ?? null,
          eventCurrency: event.data?.currency || null,
          receivedAt: new Date(),
          processed: false,
        },
      },
      { upsert: true }
    );

    // ตรวจสอบว่ามี Payment Session แล้วหรือยัง
    const session = await sessions.findOne({ chargeId });

    if (!session) {
      // Event ถูกบันทึกไว้แล้ว รอ create-charge จัดการต่อ
      return NextResponse.json({
        success: true,
        received: true,
        stored: true,
        pendingSession: true,
      });
    }

    // มี Session แล้ว ให้ Helper ตรวจ Charge กับ Omise โดยตรง
    const result = await processOmisePayment(chargeId);

    if (result.body.started === true) {
      await events.updateOne(
        { _id: chargeId },
        {
          $set: {
            processed: true,
            processedAt: new Date(),
          },
        }
      );
    }

    // บันทึก Event ไว้แล้ว จึงตอบรับการรับ Webhook
    // แม้การเริ่มเครื่องจะต้องรอตรวจสอบหรือแก้ไขภายหลัง
    return NextResponse.json({
      success: true,
      received: true,
      stored: true,
      processed: result.body.started === true,
      processingResult: result.body,
    });
  } catch (error) {
    console.error("Omise webhook error:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Webhook processing error",
      },
      { status: 500 }
    );
  }
}