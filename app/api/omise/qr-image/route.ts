import { NextResponse } from "next/server";
import sharp from "sharp";
import clientPromise from "@/lib/mongodb";

export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const machineId = Number(searchParams.get("machineId"));
    const chargeId = searchParams.get("chargeId") || "";

    if (
      !Number.isInteger(machineId) ||
      machineId < 1 ||
      machineId > 12 ||
      !/^chrg_[A-Za-z0-9_]+$/.test(chargeId)
    ) {
      return NextResponse.json(
        { success: false, error: "ข้อมูลรายการชำระเงินไม่ถูกต้อง" },
        { status: 400 }
      );
    }

    const client = await clientPromise;
    const sessions = client.db("laundry").collection("paymentSessions");

    const session = await sessions.findOne({
      machineId,
      chargeId,
      status: "pending",
      cancelled: { $ne: true },
    });

    if (!session || typeof session.qrCodeUrl !== "string") {
      return NextResponse.json(
        { success: false, error: "ไม่พบ QR ของรายการที่กำลังรอชำระเงิน" },
        { status: 404 }
      );
    }

    const downloadUrl = new URL(session.qrCodeUrl);
    const pathMatch = downloadUrl.pathname.match(
      /^\/charges\/([^/]+)\/documents\/([^/]+)\/downloads\/([^/]+)$/
    );

    if (
      downloadUrl.protocol !== "https:" ||
      downloadUrl.hostname !== "api.omise.co" ||
      downloadUrl.port !== "" ||
      downloadUrl.username !== "" ||
      downloadUrl.password !== "" ||
      !pathMatch ||
      pathMatch[1] !== chargeId
    ) {
      return NextResponse.json(
        { success: false, error: "URL QR จาก Omise ไม่ถูกต้อง" },
        { status: 400 }
      );
    }

    const secretKey = process.env.OMISE_SECRET_KEY;
    if (!secretKey) {
      console.error("OMISE_SECRET_KEY is not configured");
      return NextResponse.json(
        { success: false, error: "ระบบดาวน์โหลด QR ยังไม่พร้อมใช้งาน" },
        { status: 500 }
      );
    }

    const authorization =
      "Basic " + Buffer.from(`${secretKey}:`).toString("base64");

    const upstream = await fetch(downloadUrl.toString(), {
      method: "GET",
      headers: {
        Authorization: authorization,
        Accept: "image/svg+xml, image/png, image/jpeg",
      },
      cache: "no-store",
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
    });

    if (!upstream.ok) {
      console.error("Omise QR download failed:", upstream.status);
      return NextResponse.json(
        { success: false, error: "Omise ไม่สามารถส่งภาพ QR กลับมาได้" },
        { status: 502 }
      );
    }

    const contentType = (
      upstream.headers.get("content-type") || ""
    ).split(";")[0].trim().toLowerCase();

    if (
      !["image/svg+xml", "image/png", "image/jpeg"].includes(contentType)
    ) {
      console.error("Unexpected Omise QR content type:", contentType);
      return NextResponse.json(
        { success: false, error: "รูปแบบไฟล์ QR จาก Omise ไม่รองรับ" },
        { status: 502 }
      );
    }

    const sourceImage = Buffer.from(await upstream.arrayBuffer());

    if (sourceImage.length === 0 || sourceImage.length > 2_000_000) {
      return NextResponse.json(
        { success: false, error: "ขนาดไฟล์ QR ไม่ถูกต้อง" },
        { status: 502 }
      );
    }

    // แปลง SVG/PNG/JPEG เป็น PNG จริง
    const png = await sharp(sourceImage, {
      limitInputPixels: 16_000_000,
    })
      .png()
      .toBuffer();

    if (png.length === 0 || png.length > 5_000_000) {
      return NextResponse.json(
        { success: false, error: "ขนาด PNG ไม่ถูกต้อง" },
        { status: 502 }
      );
    }

    return new Response(new Uint8Array(png), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Content-Length": String(png.length),
        "Content-Disposition": `attachment; filename="qr-machine-${machineId}.png"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("GET /api/omise/qr-image error:", error);
    return NextResponse.json(
      { success: false, error: "เกิดข้อผิดพลาดในการดาวน์โหลด QR" },
      { status: 500 }
    );
  }
}
