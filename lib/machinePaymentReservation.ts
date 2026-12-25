import { randomUUID } from "node:crypto";
import clientPromise from "@/lib/mongodb";

export type MachineReservationStatus =
  | "creating"
  | "charge_created"
  | "uncertain"
  | "manual_review"
  | "started"
  | "released";

export type MachinePaymentReservation = {
  _id: number;
  machineId: number;
  reservationToken: string;
  status: MachineReservationStatus;
  chargeId?: string | null;
  paymentSessionId?: string | null;
  programId?: number;
  amount?: number;
  createdAt: Date;
  updatedAt: Date;
  releasedAt?: Date | null;
  releaseReason?: string | null;
};

const COLLECTION = "machinePaymentReservations";

async function getCollection() {
  const client = await clientPromise;
  return client.db("laundry").collection<MachinePaymentReservation>(
    COLLECTION
  );
}

export async function reserveMachinePayment(
  machineId: number,
  details?: {
    programId?: number;
    amount?: number;
  }
) {
  if (!Number.isInteger(machineId) || machineId < 1) {
    throw new Error("รหัสเครื่องสำหรับจองไม่ถูกต้อง");
  }

  const now = new Date();
  const reservationToken = randomUUID();

  const reservation: MachinePaymentReservation = {
    _id: machineId,
    machineId,
    reservationToken,
    status: "creating",
    programId: details?.programId,
    amount: details?.amount,
    createdAt: now,
    updatedAt: now,
    releasedAt: null,
    releaseReason: null,
  };

  const collection = await getCollection();

  try {
    await collection.insertOne(reservation);
    return {
      acquired: true as const,
      reservation,
    };
  } catch (error) {
    const mongoError = error as { code?: number };

    if (mongoError?.code !== 11000) {
      throw error;
    }
  }

  // อนุญาตให้จองใหม่ได้เฉพาะเมื่อรายการก่อนหน้าถูกปล่อยแล้ว
  // การเปลี่ยนสถานะนี้เป็น Atomic ด้วยเงื่อนไข status = released
  const result = await collection.updateOne(
    {
      _id: machineId,
      status: "released",
    },
    {
      $set: {
        reservationToken,
        status: "creating",
        programId: details?.programId,
        amount: details?.amount,
        createdAt: now,
        updatedAt: now,
        releasedAt: null,
        releaseReason: null,
        chargeId: null,
        paymentSessionId: null,
      },
    }
  );

  if (result.modifiedCount === 1) {
    return {
      acquired: true as const,
      reservation,
    };
  }

  const existing = await collection.findOne({ _id: machineId });

  return {
    acquired: false as const,
    existing,
  };
}

export async function updateMachineReservation(
  machineId: number,
  reservationToken: string,
  expectedStatus: MachineReservationStatus,
  nextStatus: MachineReservationStatus,
  details?: {
    chargeId?: string | null;
    paymentSessionId?: string | null;
    releaseReason?: string | null;
  }
) {
  if (!Number.isInteger(machineId) || machineId < 1) {
    throw new Error("รหัสเครื่องไม่ถูกต้อง");
  }

  if (!reservationToken) {
    throw new Error("ไม่พบ Reservation Token");
  }


  // จำกัดการเปลี่ยนสถานะ Reservation ให้เป็นไปตามลำดับที่อนุญาต
  const allowedTransitions: Record<
    MachineReservationStatus,
    MachineReservationStatus[]
  > = {
    creating: ["charge_created", "uncertain"],
    charge_created: ["uncertain", "manual_review", "started"],
    uncertain: ["charge_created", "manual_review", "started"],
    manual_review: ["started"],
    started: ["released"],
    released: [],
  };

  if (!allowedTransitions[expectedStatus].includes(nextStatus)) {
    throw new Error(
      `ไม่อนุญาตให้เปลี่ยน Reservation จาก ${expectedStatus} เป็น ${nextStatus}`
    );
  }

  const now = new Date();
  const setFields: Record<string, unknown> = {
    status: nextStatus,
    updatedAt: now,
  };

  if (details?.chargeId !== undefined) {
    setFields.chargeId = details.chargeId;
  }

  if (details?.paymentSessionId !== undefined) {
    setFields.paymentSessionId = details.paymentSessionId;
  }

  if (details?.releaseReason !== undefined) {
    setFields.releaseReason = details.releaseReason;
  }

  if (nextStatus === "released") {
    setFields.releasedAt = now;
  }

  const collection = await getCollection();

  const result = await collection.updateOne(
    {
      _id: machineId,
      reservationToken,
      status: expectedStatus,
    },
    {
      $set: setFields,
    }
  );

  return result.modifiedCount === 1;
}

export async function releaseMachinePaymentReservation(
  machineId: number,
  reservationToken: string,
  expectedStatus: MachineReservationStatus,
  confirmedSafeToRelease: boolean,
  reason: string
) {
  if (!Number.isInteger(machineId) || machineId < 1) {
    throw new Error("Invalid machineId");
  }

  if (!reservationToken) {
    throw new Error("Missing reservationToken");
  }

  if (confirmedSafeToRelease !== true) {
    throw new Error("Reservation release safety was not confirmed");
  }

  if (
    expectedStatus !== "started" &&
    expectedStatus !== "charge_created"
  ) {
    throw new Error("Reservation status cannot be released");
  }

  if (!reason.trim()) {
    throw new Error("Release reason is required");
  }

  const collection = await getCollection();

  const result = await collection.updateOne(
    {
      _id: machineId,
      reservationToken,
      status: expectedStatus,
    },
    {
      $set: {
        status: "released",
      },
    }
  );

  return result.modifiedCount === 1;
}
export async function getMachinePaymentReservation(
  machineId: number
) {
  if (!Number.isInteger(machineId) || machineId < 1) {
    throw new Error("รหัสเครื่องไม่ถูกต้อง");
  }

  const collection = await getCollection();
  return collection.findOne({ _id: machineId });
}