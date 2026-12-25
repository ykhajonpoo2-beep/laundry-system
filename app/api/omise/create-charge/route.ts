
import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { getMachines } from "@/lib/machineDB";
import {
  getMachinePrograms,
  getMachineProgram,
} from "@/lib/programConfig";
import { processOmisePayment } from "@/lib/omisePayment";
import {
  reserveMachinePayment,
  updateMachineReservation,
} from "@/lib/machinePaymentReservation";

const omise = require("omise")({
  secretKey: process.env.OMISE_SECRET_KEY,
  publicKey: process.env.OMISE_PUBLIC_KEY,
});

export async function POST(req: Request) {
  try {
    const body = await req.json();

    const machineId = Number(body.machineId);

    if (
      !Number.isInteger(machineId) ||
      machineId < 1 ||
      machineId > 12
    ) {
      return NextResponse.json(
        { success: false, error: "หมายเลขเครื่องไม่ถูกต้อง" },
        { status: 400 }
      );
    }

    // ค้นหาเครื่อง
    const machines = await getMachines();

    const machine = machines.find(
      (item: any) => Number(item.id) === machineId
    );

    if (!machine) {
      return NextResponse.json(
        { success: false, error: "ไม่พบเครื่องนี้" },
        { status: 404 }
      );
    }

    if (
      machine.machineType !== "washer" &&
      machine.machineType !== "dryer"
    ) {
      return NextResponse.json(
        { success: false, error: "ประเภทเครื่องไม่ถูกต้อง" },
        { status: 400 }
      );
    }

    const capacityKg = Number(machine.capacityKg);

    // อ่านโปรแกรมจาก config กลาง
    const programs = getMachinePrograms(
      machine.machineType,
      capacityKg
    );

    if (programs.length === 0) {
      return NextResponse.json(
        { success: false, error: "ไม่พบโปรแกรมของเครื่องนี้" },
        { status: 400 }
      );
    }

    // รูปแบบใหม่ใช้ programId
    let programId: number;

    if (body.programId !== undefined) {
      programId = Number(body.programId);
    } else {
      // รองรับหน้าเดิมที่ส่งราคาใน field program
      const legacyValue = Number(body.program);

      const matchedByPrice = programs.find(
        (item) => item.price === legacyValue
      );

      programId = matchedByPrice
        ? matchedByPrice.id
        : legacyValue;
    }

    if (!Number.isInteger(programId)) {
      return NextResponse.json(
        { success: false, error: "หมายเลขโปรแกรมไม่ถูกต้อง" },
        { status: 400 }
      );
    }

    const selectedProgram = getMachineProgram(
      machine.machineType,
      capacityKg,
      programId
    );

    if (!selectedProgram) {
      return NextResponse.json(
        { success: false, error: "โปรแกรมนี้ไม่รองรับเครื่องที่เลือก" },
        { status: 400 }
      );
    }

    // ตรวจสอบสถานะเครื่อง
    if (machine.status !== "available") {
      return NextResponse.json(
        {
          success: false,
          error: "เครื่องนี้ไม่ว่าง กรุณาเลือกเครื่องอื่น",
        },
        { status: 409 }
      );
    }

    // ตรวจสอบฝาทุกประเภทเครื่อง ทั้งเครื่องซักและเครื่องอบ
if (machine.lidClosed !== true) {
  return NextResponse.json(
    {
      success: false,
      error: "กรุณาปิดฝาเครื่องก่อนชำระเงิน",
    },
    { status: 409 }
  );
}

    const amount = selectedProgram.price;

    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json(
        { success: false, error: "ราคาโปรแกรมไม่ถูกต้อง" },
        { status: 400 }
      );
    }

    // เชื่อมต่อ MongoDB
    const client = await clientPromise;
    const db = client.db("laundry");
    const sessions = db.collection("paymentSessions");

    // ป้องกัน QR ซ้ำและป้องกันรายการที่ชำระแล้วแต่ยังไม่จบ
    const existing = await sessions.findOne({
      machineId,
      $or: [
        {
          status: "pending",
          programId,
          cancelled: { $ne: true },
          expiresAt: { $gt: new Date() },
        },
        {
          status: "paid",
          chargeId: { $not: /^chrg_test_/ },
          startedAt: null,
        },
        {
          manualReview: true,
          chargeId: { $not: /^chrg_test_/ },
          startedAt: null,
        },
      ],
    });

    if (existing) {
      return NextResponse.json(
        {
          success: false,
          existingSession: true,
          existingStatus: existing.status ?? null,
          manualReview:
            existing.manualReview === true ||
            existing.status === "manual_review",
          error:
            "เครื่องนี้มีรายการชำระเงินเดิม กรุณาตรวจสอบรายการเดิมก่อน",
          chargeId: existing.chargeId ?? null,
        },
        { status: 409 }
      );
    }

    // จองเครื่องแบบ Atomic ก่อนสร้าง Omise Charge
    const reservationResult = await reserveMachinePayment(machineId, {
      programId,
      amount,
    });

    if (!reservationResult.acquired) {
      return NextResponse.json(
        {
          success: false,
          error:
            "เครื่องนี้มีรายการจองหรือชำระเงินที่ยังไม่เสร็จ กรุณาตรวจสอบรายการเดิมก่อน",
          reservationStatus: reservationResult.existing?.status ?? "unknown",
          chargeId: reservationResult.existing?.chargeId ?? null,
        },
        { status: 409 }
      );
    }

    const reservationToken =
      reservationResult.reservation.reservationToken;

    // สร้าง PromptPay QR ด้วยราคาจากเซิร์ฟเวอร์
    // หากคำขอมีผลลัพธ์ไม่แน่นอน ให้คง Reservation ไว้
    let charge: any;

    try {
      charge = await omise.charges.create({
        amount: amount * 100,
        currency: "thb",
        source: {
          type: "promptpay",
        },
        metadata: {
          machineId: String(machineId),
          machineType: machine.machineType,
          capacityKg: String(capacityKg),
          programId: String(programId),
          programName: selectedProgram.name,
          price: String(amount),
          reservationToken,
        },
      });
    } catch (omiseError) {
      try {
        await updateMachineReservation(
          machineId,
          reservationToken,
          "creating",
          "uncertain"
        );
      } catch (reservationError) {
        console.error(
          "Failed to mark uncertain machine reservation:",
          reservationError
        );
      }

      throw omiseError;
    }

    // บันทึก Charge ID ลง Reservation ก่อนสร้าง Payment Session
    const reservationUpdated = await updateMachineReservation(
      machineId,
      reservationToken,
      "creating",
      "charge_created",
      { chargeId: charge.id }
    );

    if (!reservationUpdated) {
      // Charge ถูกสร้างแล้ว แต่ Reservation อัปเดตไม่สำเร็จ
      // ห้ามปล่อยเครื่องหรือสร้าง Charge ใหม่โดยอัตโนมัติ
      console.error(
        "Omise Charge created but reservation update failed:",
        {
          machineId,
          chargeId: charge.id,
          reservationToken,
        }
      );

      throw new Error(
        "สร้างรายการชำระเงินแล้ว แต่บันทึกการจองเครื่องไม่สำเร็จ กรุณาตรวจสอบรายการกับผู้ดูแล"
      );
    }

    const qrCodeUrl =
      charge.source?.scannable_code?.image?.download_uri;

    if (!qrCodeUrl) {
      throw new Error("ไม่พบ QR Code จาก Omise");
    }

    const now = new Date();
    const uiExpireAt = new Date(now.getTime() + 5 * 60 * 1000);

    // บันทึก Payment Session
    await sessions.insertOne({
      chargeId: charge.id,
      reservationToken,
      machineId,
      machineType: machine.machineType,
      capacityKg,
      programId,
      programName: selectedProgram.name,
      durationMinutes: selectedProgram.durationSeconds / 60,
      durationSeconds: selectedProgram.durationSeconds,
      amount,
      qrCodeUrl,
      status: "pending",
      cancelled: false,
      createdAt: now,
      expiresAt: uiExpireAt,
      uiExpireAt,
      paidAt: null,
      startedAt: null,
    });

    // ตรวจสอบ Webhook ที่อาจมาถึงก่อนบันทึก Payment Session
    const events = db.collection<{ _id: string; [key: string]: any }>(
      "omiseWebhookEvents"
    );

    const earlyEvent = await events.findOne({
      _id: charge.id,
    });

    if (earlyEvent) {
      // Event ถูกบันทึกไว้แล้ว จึงสามารถประมวลผลต่อได้
      try {
        const paymentResult = await processOmisePayment(charge.id);

        if (paymentResult.body.started === true) {
          await events.updateOne(
            { _id: charge.id },
            {
              $set: {
                processed: true,
                processedAt: new Date(),
              },
            }
          );
        }
      } catch (paymentError) {
        // ไม่ทำให้การสร้าง QR ที่บันทึกสำเร็จแล้วกลายเป็นข้อผิดพลาด
        console.error(
          "Early Omise webhook processing error:",
          paymentError
        );
      }
    }
    return NextResponse.json({
      success: true,
      chargeId: charge.id,
      reservationToken,
      machineId,
      machineType: machine.machineType,
      capacityKg,
      programId,
      programName: selectedProgram.name,
      amount,
      durationSeconds: selectedProgram.durationSeconds,
      qrCodeUrl,
      uiExpireAt: uiExpireAt.getTime(),
    });
  } catch (err: any) {
    console.error("create-charge error:", err);

    return NextResponse.json(
      {
        success: false,
        error: err?.message || "สร้าง QR ไม่สำเร็จ",
      },
      { status: 500 }
    );
  }
}
