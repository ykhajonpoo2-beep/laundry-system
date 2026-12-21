import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import clientPromise from "@/lib/mongodb";
import { verifyAdminSession, COOKIE_NAME } from "@/lib/adminAuth";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(COOKIE_NAME)?.value;

    if (!verifyAdminSession(token)) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    const client = await clientPromise;
    const db = client.db("laundry");

    const items = await db.collection("paymentSessions")
      .find(
        {
          startedAt: null,
          manualReview: true,
        },
        {
          projection: {
            _id: 0,
            chargeId: 1,
            machineId: 1,
            machineType: 1,
            programName: 1,
            amount: 1,
            status: 1,
            paidAt: 1,
            manualReview: 1,
            manualReviewReason: 1,
            createdAt: 1,
          },
        }
      )
      .sort({ paidAt: -1, createdAt: -1 })
      .limit(100)
      .toArray();

    return NextResponse.json(
      { items },
      {
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    console.error("Admin payment review API error:", error);

    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}