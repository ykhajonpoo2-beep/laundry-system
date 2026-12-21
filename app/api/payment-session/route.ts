import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);

    const machineId = Number(searchParams.get("machineId"));
    const programParam = searchParams.get("programId");
    const programId =
      programParam === null ? null : Number(programParam);

    if (
      !Number.isInteger(machineId) ||
      machineId < 1 ||
      (programId !== null &&
        (!Number.isInteger(programId) ||
          programId < 1 ||
          programId > 5))
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "หมายเลขเครื่องหรือโปรแกรมไม่ถูกต้อง",
        },
        { status: 400 }
      );
    }

    const client = await clientPromise;
    const sessions = client.db("laundry").collection("paymentSessions");

    // ค้นหารายการ pending ล่าสุดของเครื่อง โดยไม่กรอง programId
    const session = await sessions.findOne(
      {
        machineId,
        ...(programId !== null ? { programId } : {}),
        status: "pending",
        cancelled: { $ne: true },
      },
      {
        sort: { createdAt: -1 },
      }
    );

    if (!session) {
      return NextResponse.json({
        success: true,
        found: false,
      });
    }

    // เวลาหมดบนหน้าจอไม่ใช่หลักฐานว่า Omise ไม่ได้รับเงิน
    // ห้ามเปลี่ยน pending เป็น cancelled จากการค้นหารายการนี้
    const expiryValue = session.uiExpireAt ?? session.expiresAt ?? null;
    const expiryTime = expiryValue
      ? new Date(expiryValue).getTime()
      : NaN;

    const expired =
      !Number.isFinite(expiryTime) || expiryTime <= Date.now();

    const remain = expired
      ? 0
      : Math.max(
          0,
          Math.floor((expiryTime - Date.now()) / 1000)
        );

    // QR หมดเวลาแล้ว ให้หน้าเว็บสร้างรายการใหม่ได้
    // ไม่ยกเลิก Charge เดิมที่ Omise
    if (expired) {
      return NextResponse.json({
        success: true,
        found: false,
        expired: true,
      });
    }

    return NextResponse.json({
      success: true,
      found: true,
      chargeId: session.chargeId ?? null,
      qrCodeUrl: expired ? null : (session.qrCodeUrl ?? null),
      remain,
      expired,
      status: session.status,
      programId: session.programId ?? null,
      programName: session.programName ?? null,
      amount: session.amount ?? null,
      uiExpireAt: Number.isFinite(expiryTime) ? expiryTime : 0,
    });
  } catch (error) {
    console.error("GET /api/payment-session error:", error);

    return NextResponse.json(
      {
        success: false,
        error: "ไม่สามารถตรวจสอบรายการชำระเงินได้",
      },
      { status: 500 }
    );
  }
}