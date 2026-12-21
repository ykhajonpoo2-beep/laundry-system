import { NextResponse } from "next/server";
import { processOmisePayment } from "@/lib/omisePayment";

export async function POST(req: Request) {
  try {
    const { chargeId } = await req.json();

    const result = await processOmisePayment(chargeId);

    return NextResponse.json(result.body, {
      status: result.status,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "เกิดข้อผิดพลาดในการตรวจสอบการชำระเงิน",
      },
      { status: 500 }
    );
  }
}