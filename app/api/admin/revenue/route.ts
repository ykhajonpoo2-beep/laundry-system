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

    const result = await db.collection("paymentSessions").aggregate([
      {
        $match: {
          status: { $in: ["paid", "started"] },
          paidAt: { $type: "date" },
        },
      },
      {
        $facet: {
          summary: [
            {
              $group: {
                _id: "$machineType",
                amount: { $sum: "$amount" },
                count: { $sum: 1 },
              },
            },
          ],
          daily: [
            {
              $group: {
                _id: {
                  date: {
                    $dateToString: {
                      format: "%Y-%m-%d",
                      date: "$paidAt",
                      timezone: "Asia/Bangkok",
                    },
                  },
                  machineType: "$machineType",
                },
                amount: { $sum: "$amount" },
                count: { $sum: 1 },
              },
            },
            { $sort: { "_id.date": 1 } },
          ],
        },
      },
    ]).toArray();

    const summaryRows = result[0]?.summary ?? [];
    const dailyRows = result[0]?.daily ?? [];

    const summary = {
      washerAmount: 0,
      washerCount: 0,
      dryerAmount: 0,
      dryerCount: 0,
      totalAmount: 0,
      totalCount: 0,
      unclassifiedAmount: 0,
      unclassifiedCount: 0,
    };

    for (const row of summaryRows) {
      const amount = Number(row.amount) || 0;
      const count = Number(row.count) || 0;

      summary.totalAmount += amount;
      summary.totalCount += count;

      if (row._id === "washer") {
        summary.washerAmount += amount;
        summary.washerCount += count;
      } else if (row._id === "dryer") {
        summary.dryerAmount += amount;
        summary.dryerCount += count;
      } else {
        summary.unclassifiedAmount += amount;
        summary.unclassifiedCount += count;
      }
    }

    const dailyMap = new Map<string, {
      date: string;
      washer: number;
      dryer: number;
      total: number;
    }>();

    for (const row of dailyRows) {
      const date = String(row._id.date);
      let item = dailyMap.get(date);

      if (!item) {
        item = { date, washer: 0, dryer: 0, total: 0 };
        dailyMap.set(date, item);
      }

      const amount = Number(row.amount) || 0;
      item.total += amount;

      if (row._id.machineType === "washer") {
        item.washer += amount;
      } else if (row._id.machineType === "dryer") {
        item.dryer += amount;
      }
    }

    return NextResponse.json(
      {
        summary,
        daily: Array.from(dailyMap.values()),
        note: "คำนวณจากรายการชำระสำเร็จ โดยใช้เวลาที่ระบบบันทึก paidAt (เวลาไทย)",
      },
      {
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    console.error("Admin revenue API error:", error);

    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}