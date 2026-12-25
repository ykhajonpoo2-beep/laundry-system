import { randomUUID } from "crypto";
import clientPromise from "@/lib/mongodb";
import { getMachines, saveMachines } from "@/lib/machineDB";
import { getMachineProgram } from "@/lib/programConfig";
import {
  getMachinePaymentReservation,
  updateMachineReservation,
} from "@/lib/machinePaymentReservation";

const omise = require("omise")({
  secretKey: process.env.OMISE_SECRET_KEY,
  publicKey: process.env.OMISE_PUBLIC_KEY,
});

type PaymentResult = {
  status: number;
  body: Record<string, any>;
};

async function syncMachineReservationStatus(
  session: any,
  nextStatus: "started" | "manual_review",
  reason?: string
): Promise<boolean> {
  try {
    const machineId = Number(session.machineId);
    const reservationToken = session.reservationToken;

    if (
      !Number.isInteger(machineId) ||
      machineId < 1 ||
      typeof reservationToken !== "string" ||
      !reservationToken
    ) {
      console.error(
        "Cannot sync machine reservation: missing machineId or token",
        { machineId, chargeId: session.chargeId, nextStatus }
      );
      return false;
    }

    const reservation =
      await getMachinePaymentReservation(machineId);

    if (
      !reservation ||
      reservation.reservationToken !== reservationToken
    ) {
      console.error(
        "Machine reservation not found or token mismatch",
        { machineId, chargeId: session.chargeId, nextStatus }
      );
      return false;
    }

    if (reservation.status === nextStatus) {
      return true;
    }

    const allowedPreviousStatuses =
      nextStatus === "started"
        ? ["charge_created", "uncertain", "manual_review"]
        : ["charge_created", "uncertain"];

    if (!allowedPreviousStatuses.includes(reservation.status)) {
      console.error(
        "Unexpected machine reservation status",
        {
          machineId,
          chargeId: session.chargeId,
          currentStatus: reservation.status,
          nextStatus,
        }
      );
      return false;
    }

    const updated = await updateMachineReservation(
      machineId,
      reservationToken,
      reservation.status,
      nextStatus,
      reason ? { releaseReason: reason } : undefined
    );

    if (updated) {
      return true;
    }

    // ตรวจซ้ำกรณี Process อื่นเปลี่ยนสถานะไปแล้ว
    const latest =
      await getMachinePaymentReservation(machineId);

    return Boolean(
      latest &&
      latest.reservationToken === reservationToken &&
      latest.status === nextStatus
    );
  } catch (error) {
    console.error(
      "Machine reservation synchronization failed:",
      error
    );
    return false;
  }
}

export async function processOmisePayment(
  chargeId: string
): Promise<PaymentResult> {
  try {
    if (
      typeof chargeId !== "string" ||
      !chargeId.startsWith("chrg_")
    ) {
      return {
        status: 400,
        body: { success: false, error: "chargeId ไม่ถูกต้อง" },
      };
    }

    const client = await clientPromise;
    const sessions = client.db("laundry").collection("paymentSessions");

    const session = await sessions.findOne({ chargeId });

    if (!session) {
      return {
        status: 404,
        body: { success: false, error: "ไม่พบรายการชำระเงิน" },
      };
    }

    if (session.status === "started" && session.startedAt) {

      await syncMachineReservationStatus(session, "started");
      return {
        status: 200,
        body: {
          success: true,
          paid: true,
          started: true,
          status: "successful",
          machineId: session.machineId,
        },
      };
    }

    // ป้องกันรายการที่ส่งให้ Admin ตรวจสอบไม่ให้เริ่มเครื่องอัตโนมัติ
    if (
      session.manualReview === true ||
      session.status === "manual_review"
    ) {
      return {
        status: 409,
        body: {
          success: false,
          paid: true,
          started: false,
          manualReview: true,
          error: session.manualReviewReason ||
            "รายการนี้อยู่ระหว่างตรวจสอบโดย Admin",
        },
      };
    }
    // ตรวจสอบสถานะ Charge จาก Omise โดยตรง
    const charge = await omise.charges.retrieve(chargeId);

    if (charge.status !== "successful") {
      if (
        session.cancelled === true ||
        session.status === "cancelled"
      ) {
        return {
          status: 200,
          body: {
            success: true,
            paid: false,
            started: false,
            status: "cancelled",
          },
        };
      }

      return {
        status: 200,
        body: {
          success: true,
          paid: false,
          started: false,
          status: charge.status,
        },
      };
    }

    // ใช้เวลาชำระเงินจริงจาก Omise ไม่ใช้เวลาที่ระบบตรวจพบ
    const chargePaidAt = charge.paid_at
      ? new Date(charge.paid_at)
      : null;

    if (
      !chargePaidAt ||
      !Number.isFinite(chargePaidAt.getTime())
    ) {
      const detectedAt = new Date();
      const missingTimeReason =
        "Omise ไม่ส่งเวลาชำระเงินจริงที่ตรวจสอบได้ ต้องตรวจสอบด้วยตนเอง";

      const missingTimeUpdate = await sessions.updateOne(
        {
          _id: session._id,
          startedAt: null,
          $or: [
            { startLockUntil: { $exists: false } },
            { startLockUntil: null },
            { startLockUntil: { $lte: detectedAt } },
          ],
        },
        {
          $set: {
            status: "paid",
            paidAt: session.paidAt || detectedAt,
            manualReview: true,
            manualReviewReason: missingTimeReason,
          },
        }
      );

      if (missingTimeUpdate.matchedCount === 1) {
        await syncMachineReservationStatus(
          session,
          "manual_review",
          missingTimeReason
        );
      }

      return {
        status: 409,
        body: {
          success: false,
          paid: true,
          started: false,
          manualReview: true,
          error: missingTimeReason,
        },
      };
    }
    // ตรวจสอบยอดเงินและสกุลเงิน
    const expectedAmount = Number(session.amount) * 100;
    const actualCurrency = String(charge.currency || "").toLowerCase();

    if (
      !Number.isFinite(expectedAmount) ||
      Number(charge.amount) !== expectedAmount ||
      actualCurrency !== "thb"
    ) {
      const mismatchReason =
        "ยอดเงินหรือสกุลเงินไม่ตรงกับรายการ กรุณาตรวจสอบด้วยตนเอง";

      // Omise ยืนยันว่าจ่ายสำเร็จ แต่ข้อมูลไม่ตรง:
      // บันทึกยอดชำระและส่งให้ Admin ตรวจสอบ ห้ามเริ่มเครื่อง
      const mismatchUpdate = await sessions.updateOne(
        {
          _id: session._id,
          startedAt: null,
        },
        {
          $set: {
            status: "paid",
            paidAt: chargePaidAt,
            manualReview: true,
            manualReviewReason: mismatchReason,
          },
        }
      );

      if (mismatchUpdate.matchedCount !== 1) {
        return {
          status: 409,
          body: {
            success: false,
            paid: true,
            started: false,
            manualReview: true,
            processing: true,
            error: mismatchReason,
            message: "ไม่สามารถยืนยันการบันทึกสถานะได้ กรุณาตรวจสอบใน Admin",
          },
        };
      }

      await syncMachineReservationStatus(
        session,
        "manual_review",
        mismatchReason
      );

      return {
        status: 409,
        body: {
          success: false,
          paid: true,
          started: false,
          manualReview: true,
          error: mismatchReason,
        },
      };
    }

    // ตัดสินจากเวลาจ่ายจริงเทียบกับเวลาหมดอายุและเวลายกเลิก
    const cancelledAt = session.cancelledAt
      ? new Date(session.cancelledAt)
      : null;

    const cancelledAtValid =
      cancelledAt &&
      Number.isFinite(cancelledAt.getTime());

    // expiredAt หมายถึงระบบปิด QR เพราะหมดอายุ
    // cancelledAt หมายถึงลูกค้ากดยกเลิกจริง
    const hasCancelledAt =
      session.cancelledAt !== undefined &&
      session.cancelledAt !== null;

    const isSystemExpired =
      session.expiredAt !== undefined &&
      session.expiredAt !== null;

    const wasCancelled =
      hasCancelledAt ||
      (
        (session.cancelled === true ||
          session.status === "cancelled") &&
        !isSystemExpired
      );

    const paidAfterCancellation =
      wasCancelled &&
      (
        !cancelledAtValid ||
        chargePaidAt.getTime() > cancelledAt.getTime()
      );

    const expiresAt = session.expiresAt
      ? new Date(session.expiresAt)
      : null;

    const expiresAtValid =
      expiresAt &&
      Number.isFinite(expiresAt.getTime());

    const paidAfterExpiry =
      expiresAtValid &&
      chargePaidAt.getTime() > expiresAt.getTime();

    const invalidExpiry =
      Boolean(session.expiresAt) && !expiresAtValid;

    if (paidAfterCancellation || paidAfterExpiry || invalidExpiry) {
      const reason = paidAfterCancellation
        ? "ชำระสำเร็จหลังยกเลิกรายการ"
        : paidAfterExpiry
          ? "ชำระสำเร็จหลังรายการหมดอายุ"
          : "เวลาหมดอายุของรายการไม่ถูกต้อง ต้องตรวจสอบด้วยตนเอง";

      const reviewNow = new Date();

      const reviewUpdate = await sessions.updateOne(
        {
          _id: session._id,
          startedAt: null,
          $or: [
            { startLockUntil: { $exists: false } },
            { startLockUntil: null },
            { startLockUntil: { $lte: reviewNow } },
          ],
        },
        {
          $set: {
            status: "paid",
            paidAt: chargePaidAt,
            manualReview: true,
            manualReviewReason: reason,
          },
        }
      );

      if (reviewUpdate.matchedCount !== 1) {
        return {
          status: 200,
          body: {
            success: true,
            paid: true,
            started: false,
            processing: true,
            status: "successful",
            message: "กำลังตรวจสอบรายการที่กำลังประมวลผล",
          },
        };
      }

      await syncMachineReservationStatus(
        session,
        "manual_review",
        reason
      );

      return {
        status: 200,
        body: {
          success: true,
          paid: true,
          started: false,
          manualReview: true,
          status: "successful",
          message: "ชำระเงินสำเร็จ แต่ต้องตรวจสอบรายการก่อนเริ่มเครื่อง",
        },
      };
    }

    // ตรวจว่า QR นี้ยังเป็นรายการล่าสุดของเครื่องหรือไม่
    const reservationBeforeClaim =
      await getMachinePaymentReservation(Number(session.machineId));

    if (
      typeof session.reservationToken !== "string" ||
      !session.reservationToken ||
      !reservationBeforeClaim ||
      reservationBeforeClaim.reservationToken !== session.reservationToken
    ) {
      const replacedReason =
        "QR นี้ถูกแทนที่ด้วยรายการใหม่แล้ว กรุณาติดต่อร้านเพื่อตรวจสอบ";

      const replacedUpdate = await sessions.updateOne(
        {
          _id: session._id,
          startedAt: null,
        },
        {
          $set: {
            status: "paid",
            paidAt: chargePaidAt,
            manualReview: true,
            manualReviewReason: replacedReason,
          },
        }
      );

      if (replacedUpdate.matchedCount !== 1) {
        return {
          status: 200,
          body: {
            success: true,
            paid: true,
            started: false,
            processing: true,
            status: "successful",
            message: "กำลังตรวจสอบรายการชำระเงิน",
          },
        };
      }

      return {
        status: 200,
        body: {
          success: true,
          paid: true,
          started: false,
          manualReview: true,
          status: "successful",
          message: "QR นี้ถูกแทนที่แล้ว กรุณาติดต่อร้านเพื่อตรวจสอบ",
        },
      };
    }
    // Claim Lock: ใช้เวลาจ่ายจริงจาก Omise ตัดสินสิทธิ์เริ่มเครื่อง
    const now = new Date();
    const lockUntil = new Date(Date.now() + 30_000);
    const lockToken = randomUUID();

    const claim = await sessions.findOneAndUpdate(
      {
        _id: session._id,
        startedAt: null,
        $and: [
          {
            // ถ้ามีการยกเลิก ต้องจ่ายก่อนหรือ ณ เวลาที่ยกเลิก
            $or: [
              {
                cancelled: { $ne: true },
                status: { $ne: "cancelled" },
              },
              { cancelledAt: { $gte: chargePaidAt } },
              {
                expiredAt: { $exists: true },
                cancelledAt: { $exists: false },
              },
              {
                expiredAt: { $exists: true },
                cancelledAt: null,
              },
            ],
          },
          {
            // ต้องจ่ายก่อนหรือ ณ เวลาหมดอายุ
            $or: [
              { expiresAt: { $exists: false } },
              { expiresAt: null },
              { expiresAt: { $gte: chargePaidAt } },
            ],
          },
          {
            // ไม่แย่ง Lock ที่ Process อื่นกำลังถืออยู่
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
          status: "paid",
          paidAt: chargePaidAt,
          startLockUntil: lockUntil,
          startLockToken: lockToken,
        },
      },
      { returnDocument: "after" }
    );

    if (!claim) {
      const latest = await sessions.findOne({ _id: session._id });

      if (latest?.startedAt) {
        await syncMachineReservationStatus(latest, "started");
        return {
          status: 200,
          body: {
            success: true,
            paid: true,
            started: true,
            status: "successful",
            machineId: session.machineId,
          },
        };
      }

      // ไม่ตัดสินจากเวลาปัจจุบันซ้ำอีกครั้ง
      // หากข้อมูลเปลี่ยนระหว่าง Process ให้รอบถัดไปตรวจจากข้อมูลล่าสุด
      return {
        status: 200,
        body: {
          success: true,
          paid: true,
          started: false,
          processing: true,
          status: "successful",
          message: "กำลังตรวจสอบสถานะและสิทธิ์เริ่มเครื่อง",
        },
      };
    }
    const machineId = Number(session.machineId);
    const programId = Number(session.programId);
    const cycleId = `omise_${chargeId}`;
    let machinesSaved = false;

    try {
      const machines = await getMachines();

      const machine = machines.find(
        (item: any) => Number(item.id) === machineId
      );

      if (!machine) {
        throw new Error("ไม่พบเครื่องที่ผูกกับรายการชำระเงิน");
      }

      // หาก Redis บันทึกรอบเดียวกันแล้ว ให้ประสานสถานะโดยไม่สั่งซ้ำ
      if (machine.cycleId === cycleId) {
        const reconciled = await sessions.updateOne(
          {
            _id: session._id,
            startedAt: null,
            startLockToken: lockToken,
          },
          {
            $set: {
              status: "started",
              startedAt: new Date(),
              cycleId,
            },
            $unset: {
              startLockUntil: "",
              startLockToken: "",
            },
          }
        );

        if (reconciled.modifiedCount === 1) {

          await syncMachineReservationStatus(session, "started");
          return {
            status: 200,
            body: {
              success: true,
              paid: true,
              started: true,
              status: "successful",
              machineId,
            },
          };
        }

        return {
          status: 200,
          body: {
            success: true,
            paid: true,
            started: false,
            processing: true,
            status: "successful",
            message: "กำลังประสานสถานะรายการ",
          },
        };
      }

      if (
        machine.machineType !== "washer" &&
        machine.machineType !== "dryer"
      ) {
        throw new Error("ประเภทเครื่องไม่ถูกต้อง");
      }

      const capacityKg = Number(machine.capacityKg);

      if (
        session.machineType !== undefined &&
        session.machineType !== machine.machineType
      ) {
        throw new Error("ประเภทเครื่องไม่ตรงกับรายการชำระเงิน");
      }

      if (
        session.capacityKg !== undefined &&
        Number(session.capacityKg) !== capacityKg
      ) {
        throw new Error("ขนาดเครื่องไม่ตรงกับรายการชำระเงิน");
      }

      const selectedProgram = getMachineProgram(
        machine.machineType,
        capacityKg,
        programId
      );

      if (!selectedProgram) {
        throw new Error("ไม่พบโปรแกรมที่รองรับสำหรับเครื่องนี้");
      }

      if (
        !Number.isFinite(Number(session.amount)) ||
        Number(session.amount) !== selectedProgram.price
      ) {
        throw new Error("ราคาโปรแกรมไม่ตรงกับรายการชำระเงิน");
      }

      if (machine.status !== "available") {
        throw new Error("เครื่องไม่พร้อมทำงานหลังชำระเงิน");
      }

      if (machine.lidClosed !== true) {
        throw new Error("ฝาเครื่องยังไม่ปิด");
      }

      const duration = selectedProgram.durationSeconds;

      if (!Number.isFinite(duration) || duration <= 0) {
        throw new Error("ระยะเวลาโปรแกรมไม่ถูกต้อง");
      }

      const updatedMachines = machines.map((item: any) => {
        if (Number(item.id) !== machineId) return item;

        return {
          ...item,
          status: "running",
          command: "start",
          program: programId,
          price: Number(session.amount),
          endTime: Date.now() + duration * 1000,
          isFree: false,
          adminTest: false,
          cycleId,
        };
      });

      // ตรวจสอบว่า Process นี้ยังเป็นเจ้าของ Lock ก่อนเขียน Redis
      const lockOwner = await sessions.findOne({
        _id: session._id,
        startedAt: null,
        startLockToken: lockToken,
        startLockUntil: { $gt: new Date() },
      });

      if (!lockOwner) {
        return {
          status: 200,
          body: {
            success: true,
            paid: true,
            started: false,
            processing: true,
            status: "successful",
            message: "Lock หมดอายุหรือถูกเปลี่ยนเจ้าของ",
          },
        };
      }

      // ตรวจ reservation ซ้ำทันที ก่อนเขียนสถานะเครื่อง
      const reservationBeforeSave =
        await getMachinePaymentReservation(machineId);

      if (
        !reservationBeforeSave ||
        typeof session.reservationToken !== "string" ||
        !session.reservationToken ||
        reservationBeforeSave.reservationToken !== session.reservationToken
      ) {
        const replacedReason =
          "QR นี้ถูกแทนที่ด้วยรายการใหม่แล้ว กรุณาติดต่อร้านเพื่อตรวจสอบ";

        const replacedUpdate = await sessions.updateOne(
          {
            _id: session._id,
            startedAt: null,
            startLockToken: lockToken,
          },
          {
            $set: {
              status: "paid",
              paidAt: chargePaidAt,
              manualReview: true,
              manualReviewReason: replacedReason,
            },
            $unset: {
              startLockUntil: "",
              startLockToken: "",
            },
          }
        );

        if (replacedUpdate.matchedCount === 1) {
          return {
            status: 200,
            body: {
              success: true,
              paid: true,
              started: false,
              manualReview: true,
              status: "successful",
              message: "QR นี้ถูกแทนที่แล้ว กรุณาติดต่อร้านเพื่อตรวจสอบ",
            },
          };
        }

        return {
          status: 200,
          body: {
            success: true,
            paid: true,
            started: false,
            processing: true,
            status: "successful",
            message: "กำลังตรวจสอบรายการชำระเงิน",
          },
        };
      }
      await saveMachines(updatedMachines);
      machinesSaved = true;

      // ยืนยันเจ้าของ Lock อีกครั้งก่อนเปลี่ยน MongoDB เป็น started
      const startedUpdate = await sessions.updateOne(
        {
          _id: session._id,
          startedAt: null,
          startLockToken: lockToken,
          startLockUntil: { $gt: new Date() },
        },
        {
          $set: {
            status: "started",
            startedAt: new Date(),
            cycleId,
            durationSeconds: duration,
          },
          $unset: {
            startLockUntil: "",
            startLockToken: "",
            manualReview: "",
            manualReviewReason: "",
          },
        }
      );

      if (startedUpdate.modifiedCount !== 1) {
        return {
          status: 200,
          body: {
            success: true,
            paid: true,
            started: false,
            processing: true,
            status: "successful",
            message: "บันทึกเครื่องแล้ว กำลังประสานสถานะการชำระเงิน",
          },
        };
      }

      await syncMachineReservationStatus(session, "started");
      return {
        status: 200,
        body: {
          success: true,
          paid: true,
          started: true,
          status: "successful",
          machineId,
          machineType: machine.machineType,
          capacityKg,
          programId,
          programName: selectedProgram.name,
          duration,
          cycleId,
        },
      };
    } catch (machineError) {
      // หาก Redis บันทึกแล้ว ห้ามตั้ง manualReview ทับสถานะ
      // รอบถัดไปจะตรวจ cycleId เพื่อประสานสถานะ
      if (machinesSaved) {
        return {
          status: 200,
          body: {
            success: true,
            paid: true,
            started: false,
            processing: true,
            status: "successful",
            message: "บันทึกเครื่องแล้ว กำลังประสานสถานะรายการ",
          },
        };
      }

      const errorMessage =
        machineError instanceof Error
          ? machineError.message
          : "ไม่สามารถเริ่มเครื่องได้";

      const reviewUpdate = await sessions.updateOne(
        {
          _id: session._id,
          startedAt: null,
          startLockToken: lockToken,
          startLockUntil: { $gt: new Date() },
        },
        {
          $set: {
            status: "paid",
            manualReview: true,
            paidAt: chargePaidAt,
            manualReviewReason: errorMessage,
          },
          $unset: {
            startLockUntil: "",
            startLockToken: "",
          },
        }
      );

      if (reviewUpdate.matchedCount !== 1) {
        return {
          status: 200,
          body: {
            success: true,
            paid: true,
            started: false,
            processing: true,
            status: "successful",
            message: "กำลังตรวจสอบสถานะรายการ",
          },
        };
      }

      await syncMachineReservationStatus(
        session,
        "manual_review",
        errorMessage
      );

      return {
        status: 409,
        body: {
          success: false,
          paid: true,
          started: false,
          manualReview: true,
          error: errorMessage,
        },
      };
    }
  } catch (error) {
    return {
      status: 500,
      body: {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "เกิดข้อผิดพลาดในการตรวจสอบการชำระเงิน",
      },
    };
  }
}
