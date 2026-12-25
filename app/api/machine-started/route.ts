import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import {
  getMachines,
  updateMachineForCycle,
} from "@/lib/machineDB";
import { getMachinePaymentReservation } from "@/lib/machinePaymentReservation";

export async function POST(req: Request) {
  try {
    const token = req.headers.get("x-esp32-token");
    const expectedToken = process.env.ESP32_API_TOKEN;

    if (!expectedToken || token !== expectedToken) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => null);

    const machineId = Number(body?.machineId);
    const duration = Number(body?.duration);
    const cycleId =
      typeof body?.cycleId === "string" ? body.cycleId.trim() : "";

    if (!Number.isInteger(machineId) || machineId < 1 || machineId > 12) {
      return NextResponse.json(
        { success: false, error: "Invalid machineId" },
        { status: 400 }
      );
    }

    if (!Number.isFinite(duration) || duration <= 0) {
      return NextResponse.json(
        { success: false, error: "Invalid duration" },
        { status: 400 }
      );
    }

    if (!cycleId || cycleId.length > 200) {
      return NextResponse.json(
        { success: false, error: "Invalid cycleId" },
        { status: 400 }
      );
    }

    const machines = await getMachines();
    const machine = machines.find(
      (item: any) => Number(item.id) === machineId
    );

    if (!machine) {
      return NextResponse.json(
        { success: false, error: "Machine not found" },
        { status: 404 }
      );
    }

    if (machine.cycleId !== cycleId) {
      return NextResponse.json(
        { success: false, error: "cycleId does not match active machine cycle" },
        { status: 409 }
      );
    }

    const endTime = Date.now() + duration * 1000;

    // Admin Test: ต้องเป็น cycle ที่ระบบ Admin สร้างไว้เท่านั้น
    if (cycleId.startsWith("admin_")) {
      if (machine.adminTest !== true) {
        return NextResponse.json(
          { success: false, error: "Admin Test cycle mismatch" },
          { status: 409 }
        );
      }

      if (machine.status === "running") {
        return NextResponse.json({
          success: true,
          machineId,
          cycleId,
          adminTest: true,
          alreadyStarted: true,
        });
      }

      if (machine.status !== "available") {
        return NextResponse.json(
          { success: false, error: "Machine is not available for Admin Test" },
          { status: 409 }
        );
      }

      const updated = await updateMachineForCycle(
        machineId,
        cycleId,
        "available",
        {
          status: "running",
          endTime,
          timeLeft: duration,
          overtime: false,
        }
      );

      if (!updated) {
        return NextResponse.json(
          { success: false, error: "Machine cycle changed before start confirmation" },
          { status: 409 }
        );
      }

      return NextResponse.json({
        success: true,
        machineId,
        cycleId,
        adminTest: true,
        endTime,
        timeLeft: duration,
      });
    }

    // Omise: Redis ถูกตั้งเป็น running โดย processOmisePayment แล้ว
    // รอให้ MongoDB และ Reservation ยืนยัน started ก่อนตอบรับ ESP32
    if (!cycleId.startsWith("omise_")) {
      return NextResponse.json(
        { success: false, error: "Unsupported cycleId" },
        { status: 400 }
      );
    }

    if (machine.status !== "running") {
      return NextResponse.json(
        { success: false, error: "Machine is not running" },
        { status: 409 }
      );
    }

    const client = await clientPromise;
    const sessions = client.db("laundry").collection("paymentSessions");

    const session = await sessions.findOne({
      machineId,
      cycleId,
      status: "started",
      startedAt: { $ne: null },
      paidAt: { $ne: null },
      reservationToken: { $type: "string" },
    });

    if (
      !session ||
      !(session.startedAt instanceof Date) ||
      !(session.paidAt instanceof Date) ||
      !session.reservationToken
    ) {
      return NextResponse.json(
        {
          success: false,
          processing: true,
          error: "Payment session is not fully confirmed yet",
        },
        { status: 409 }
      );
    }

    const reservation =
      await getMachinePaymentReservation(machineId);

    if (
      !reservation ||
      reservation.reservationToken !== session.reservationToken ||
      reservation.status !== "started"
    ) {
      return NextResponse.json(
        { success: false, error: "Payment reservation is not confirmed" },
        { status: 409 }
      );
    }

    return NextResponse.json({
      success: true,
      machineId,
      cycleId,
      endTime: machine.endTime ?? endTime,
      timeLeft: duration,
    });
  } catch (error) {
    console.error("Machine started API error:", error);

    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}