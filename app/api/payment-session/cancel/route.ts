import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import {
  releaseMachinePaymentReservation,
} from "@/lib/machinePaymentReservation";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const machineId = Number(body.machineId);
    const chargeId = String(body.chargeId || "").trim();
    const reason = String(body.reason || "back").trim();

    if (
      !Number.isInteger(machineId) ||
      machineId < 1 ||
      !chargeId ||
      !["back", "expired"].includes(reason)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "ข้อมูลรายการชำระเงินไม่ถูกต้อง",
        },
        { status: 400 }
      );
    }

    const client = await clientPromise;
    const db = client.db("laundry");
    const sessions = db.collection("paymentSessions");

    const session = await sessions.findOne({
      machineId,
      chargeId,
    });

    if (!session) {
      return NextResponse.json(
        {
          success: false,
          error: "ไม่พบรายการชำระเงินนี้",
        },
        { status: 404 }
      );
    }

    if (
      session.startedAt != null ||
      session.status === "started" ||
      session.status === "paid" ||
      session.status === "manual_review" ||
      session.manualReview === true
    ) {
      return NextResponse.json(
        {
          success: false,
          cancelled: false,
          error: "รายการนี้อาจชำระเงินแล้วหรือกำลังเริ่มเครื่อง กรุณารอตรวจสอบสถานะ",
        },
        { status: 409 }
      );
    }

    const reservationToken = String(
      session.reservationToken || ""
    ).trim();

    if (!reservationToken) {
      return NextResponse.json(
        {
          success: false,
          cancelled: false,
          error: "ไม่พบ Reservation Token ของรายการนี้ กรุณาตรวจสอบรายการ",
        },
        { status: 409 }
      );
    }

    const now = new Date();

    // ทำเครื่องหมาย QR เดิมว่า superseded เฉพาะเมื่อไม่มี Claim Lock ทำงานอยู่
    if (!session.supersededAt) {
      const update = await sessions.updateOne(
        {
          _id: session._id,
          machineId,
          chargeId,
          reservationToken,
          status: "pending",
          startedAt: null,
          supersededAt: { $exists: false },
          $and: [
            {
              $or: [
                { startLockUntil: { $exists: false } },
                { startLockUntil: null },
                { startLockUntil: { $lte: now } },
              ],
            },
          ],
        },
        {
          $set: {
            status: "superseded",
            supersededAt: now,
            supersededReason: reason,
            ...(reason === "back"
              ? {
                  cancelled: true,
                  cancelledAt: now,
                }
              : {
                  expiredAt: now,
                }),
          },
        }
      );

      if (update.modifiedCount !== 1) {
        return NextResponse.json(
          {
            success: false,
            cancelled: false,
            error: "รายการกำลังถูกตรวจสอบหรือเริ่มเครื่องอยู่ กรุณารอสักครู่",
          },
          { status: 409 }
        );
      }
    }

    // ปลด Reservation ของ QR เดิมเป็น released
    const released = await releaseMachinePaymentReservation(
      machineId,
      reservationToken,
      "charge_created",
      true,
      reason === "back"
        ? "User returned to program selection"
        : "QR UI expired"
    );

    if (!released) {
      return NextResponse.json(
        {
          success: false,
          cancelled: false,
          error: "ไม่สามารถปลด Reservation ได้ กรุณาตรวจสอบรายการ",
        },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      cancelled: true,
      superseded: true,
      reason,
    });
  } catch (error) {
    console.error("Supersede payment session error:", error);

    return NextResponse.json(
      {
        success: false,
        error: "ไม่สามารถดำเนินการกับรายการชำระเงินได้",
      },
      { status: 500 }
    );
  }
}