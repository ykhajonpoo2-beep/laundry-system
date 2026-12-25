import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import {
  getMachines,
  updateMachineForCycle,
} from "@/lib/machineDB";
import {
  getMachinePaymentReservation,
  releaseMachinePaymentReservation,
} from "@/lib/machinePaymentReservation";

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
    const cycleId =
      typeof body?.cycleId === "string" ? body.cycleId.trim() : "";

    if (!Number.isInteger(machineId) || machineId < 1 || machineId > 12) {
      return NextResponse.json(
        { success: false, error: "Invalid machineId" },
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

    // ต้องตรงกับ cycle ปัจจุบันเท่านั้น ป้องกัน event เก่ากระทบรอบใหม่
    if (machine.cycleId !== cycleId) {
      return NextResponse.json(
        { success: false, error: "cycleId does not match active machine cycle" },
        { status: 409 }
      );
    }

    // Admin Test ไม่เกี่ยวข้องกับ Omise Reservation
    if (cycleId.startsWith("admin_")) {
      if (machine.adminTest !== true) {
        return NextResponse.json(
          { success: false, error: "Admin Test cycle mismatch" },
          { status: 409 }
        );
      }

      if (machine.status === "available") {
        return NextResponse.json({
          success: true,
          machineId,
          cycleId,
          adminTest: true,
          alreadyCompleted: true,
        });
      }

      if (machine.status !== "running") {
        return NextResponse.json(
          { success: false, error: "Admin Test machine is not running" },
          { status: 409 }
        );
      }

      const updated = await updateMachineForCycle(
        machineId,
        cycleId,
        "running",
        {
          status: "available",
          command: "none",
          endTime: null,
          remainingTime: 0,
          timeLeft: 0,
          program: null,
          isFree: false,
          overtime: false,
        }
      );

      if (!updated) {
        return NextResponse.json(
          { success: false, error: "Machine cycle changed before completion" },
          { status: 409 }
        );
      }

      return NextResponse.json({
        success: true,
        machineId,
        cycleId,
        status: "available",
        adminTest: true,
      });
    }

    // Omise cycle ต้องมี prefix ที่ถูกต้อง
    if (!cycleId.startsWith("omise_")) {
      return NextResponse.json(
        { success: false, error: "Unsupported cycleId" },
        { status: 400 }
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
      typeof session.chargeId !== "string" ||
      cycleId !== `omise_${session.chargeId}` ||
      !(session.startedAt instanceof Date) ||
      !(session.paidAt instanceof Date) ||
      typeof session.reservationToken !== "string" ||
      !session.reservationToken.trim()
    ) {
      return NextResponse.json(
        { success: false, error: "Confirmed paid and started session not found" },
        { status: 409 }
      );
    }

    const reservation =
      await getMachinePaymentReservation(machineId);

    if (
      !reservation ||
      reservation.reservationToken !== session.reservationToken ||
      !["started", "released"].includes(reservation.status)
    ) {
      return NextResponse.json(
        { success: false, error: "Payment reservation does not match session" },
        { status: 409 }
      );
    }

    // เปลี่ยนสถานะเครื่องได้เฉพาะ cycle เดิมที่ยัง running
    if (machine.status === "running") {
      const updated = await updateMachineForCycle(
        machineId,
        cycleId,
        "running",
        {
          status: "available",
          command: "none",
          endTime: null,
          remainingTime: 0,
          timeLeft: 0,
          program: null,
          isFree: false,
          overtime: false,
        }
      );

      if (!updated) {
        return NextResponse.json(
          { success: false, error: "Machine cycle changed before completion" },
          { status: 409 }
        );
      }
    } else if (machine.status !== "available") {
      return NextResponse.json(
        { success: false, error: "Machine is not in a completable state" },
        { status: 409 }
      );
    }

    // ถ้า released แล้วและ token ตรงกัน ถือว่าเป็นการแจ้งจบซ้ำของรอบเดิม
    if (reservation.status === "started") {
      const released = await releaseMachinePaymentReservation(
        machineId,
        session.reservationToken,
        "started",
        true,
        "cycle_completed"
      );

      if (!released) {
        const latestReservation =
          await getMachinePaymentReservation(machineId);

        if (
          !latestReservation ||
          latestReservation.reservationToken !== session.reservationToken ||
          latestReservation.status !== "released"
        ) {
          return NextResponse.json(
            { success: false, error: "Reservation release was not confirmed" },
            { status: 409 }
          );
        }
      }
    }

    return NextResponse.json({
      success: true,
      machineId,
      cycleId,
      status: "available",
      reservationStatus: "released",
    });
  } catch (error) {
    console.error("Machine done error:", error);

    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 }
    );
  }
}