import { NextResponse } from "next/server";
import clientPromise from "@/lib/mongodb";
import { processOmisePayment } from "@/lib/omisePayment";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BATCH_LIMIT = 10;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;

  if (!secret) {
    return NextResponse.json(
      { success: false, error: "Recovery is not configured" },
      { status: 503 }
    );
  }

  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json(
      { success: false, error: "Unauthorized" },
      { status: 401 }
    );
  }

  try {
    const client = await clientPromise;
    const sessions = client.db("laundry").collection("paymentSessions");

    const pendingSessions = await sessions
      .find({
        status: "pending",
        cancelled: { $ne: true },
        chargeId: { $type: "string", $ne: "" },
      })
      .sort({ createdAt: 1 })
      .limit(BATCH_LIMIT)
      .toArray();

    const summary = {
      checked: 0,
      started: 0,
      manualReview: 0,
      stillPending: 0,
      errors: 0,
    };

    for (const session of pendingSessions) {
      const chargeId = session.chargeId;

      if (
        typeof chargeId !== "string" ||
        !chargeId.startsWith("chrg_")
      ) {
        summary.errors += 1;
        continue;
      }

      summary.checked += 1;

      try {
        const result = await processOmisePayment(chargeId);

        if (result.body.started === true) {
          summary.started += 1;
        } else if (result.body.manualReview === true) {
          summary.manualReview += 1;
        } else {
          summary.stillPending += 1;
        }
      } catch (error) {
        summary.errors += 1;
        console.error(
          "Omise recovery failed for charge:",
          chargeId,
          error
        );
      }
    }

    return NextResponse.json({
      success: true,
      summary,
      checkedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Omise recovery route failed:", error);

    return NextResponse.json(
      {
        success: false,
        error: "ไม่สามารถตรวจสอบรายการชำระเงินค้างได้",
      },
      { status: 500 }
    );
  }
}