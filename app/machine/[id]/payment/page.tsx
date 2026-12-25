"use client";

import { useEffect, useRef, useState } from "react";
import { getMachineProgram } from "@/lib/programConfig";
import {
  useParams,
  useRouter,
  useSearchParams,
} from "next/navigation";



export default function PaymentPage() {
  const { id } = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();

  const programId = searchParams.get("program") || "1";
  const [sessionProgramName, setSessionProgramName] = useState<string | null>(null);
  const [sessionAmount, setSessionAmount] = useState<number | null>(null);

  const [timeLeft, setTimeLeft] = useState(60);
const [paid, setPaid] = useState(false);
const [lidClosed, setLidClosed] = useState(false);
const [machineType, setMachineType] = useState("");
const [capacityKg, setCapacityKg] = useState(0);
const [machineStatusLoaded, setMachineStatusLoaded] = useState(false);
const [qrCodeUrl, setQrCodeUrl] =
  useState<string | null>(null);

const [chargeId, setChargeId] =
  useState<string | null>(null);
  const [uiExpireAt, setUiExpireAt] =
  useState<number>(0);
const [phone, setPhone] = useState("");
const redemptionIdRef = useRef<string | null>(null);
const [canRedeem, setCanRedeem] = useState(false);
const [waitingPayment, setWaitingPayment] = useState(true);
const [paymentMessage, setPaymentMessage] = useState("");
const [manualReview, setManualReview] = useState(false);
// ✅ เพิ่มตรงนี้
const [showPhonePopup, setShowPhonePopup] = useState(false);
const [isSavingQR, setIsSavingQR] = useState(false);
const isProgram1 = programId === "1";

const machineLoaded =
  machineStatusLoaded &&
  (machineType === "washer" || machineType === "dryer");

const program =
  machineType === "washer" || machineType === "dryer"
    ? getMachineProgram(
        machineType,
        capacityKg,
        Number(programId)
      )
    : undefined;

const requiresLidClosed = machineLoaded;
const canShowQR = machineLoaded && lidClosed;
  // ----------------------
  // TIMER
  // ----------------------
  const saveQR = async () => {
    if (isSavingQR) return;

    if (!chargeId) {
      alert("ไม่พบหมายเลขรายการชำระเงิน");
      return;
    }

    setIsSavingQR(true);

    let sourceUrl = "";

    try {
      const params = new URLSearchParams({
        machineId: String(id),
        chargeId,
      });

      const response = await fetch(
        `/api/omise/qr-image?${params.toString()}`,
        { cache: "no-store" }
      );

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || "ไม่สามารถดาวน์โหลด QR ได้");
      }

      const sourceBlob = await response.blob();
      const contentType = (
        response.headers.get("content-type") || ""
      ).split(";")[0].trim().toLowerCase();

      if (!["image/svg+xml", "image/png", "image/jpeg"].includes(contentType)) {
        throw new Error("รูปแบบไฟล์ QR ไม่รองรับ");
      }

      sourceUrl = URL.createObjectURL(sourceBlob);

      const pngBlob = await new Promise<Blob>((resolve, reject) => {
        const image = new Image();

        image.onload = () => {
          try {
            if (
              !image.naturalWidth ||
              !image.naturalHeight ||
              image.naturalWidth * image.naturalHeight > 16000000
            ) {
              reject(new Error("ขนาดภาพ QR ไม่ถูกต้อง"));
              return;
            }

            const canvas = document.createElement("canvas");
            const targetSize = 1200;
            const scale = targetSize / Math.max(
              image.naturalWidth,
              image.naturalHeight
            );

            canvas.width = Math.round(image.naturalWidth * scale);
            canvas.height = Math.round(image.naturalHeight * scale);

            const context = canvas.getContext("2d");
            if (!context) {
              reject(new Error("ไม่สามารถแปลงภาพ QR ได้"));
              return;
            }

            context.imageSmoothingEnabled = false;
            context.fillStyle = "#FFFFFF";
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(image, 0, 0, canvas.width, canvas.height);

            canvas.toBlob((blob) => {
              if (blob) {
                resolve(blob);
              } else {
                reject(new Error("สร้างไฟล์ PNG ไม่สำเร็จ"));
              }
            }, "image/png");
          } catch (error) {
            reject(error);
          }
        };

        image.onerror = () => reject(new Error("ไม่สามารถเปิดภาพ QR ต้นฉบับได้"));
        image.src = sourceUrl;
      });

      const pngUrl = URL.createObjectURL(pngBlob);
      const link = document.createElement("a");
      link.href = pngUrl;
      link.download = `qr-machine-${id}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();

      window.setTimeout(() => URL.revokeObjectURL(pngUrl), 3000);
    } catch (error) {
      console.error("Save QR error:", error);
      alert(error instanceof Error ? error.message : "บันทึก QR ไม่สำเร็จ");
    } finally {
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
      setIsSavingQR(false);
    }
  };
  // ----------------------
  // CHECK LID
  // ----------------------
  

useEffect(() => {
  let mounted = true;

  // เริ่มต้นให้ถือว่ายังตรวจสอบเครื่องไม่เสร็จ
  setMachineStatusLoaded(false);
  setLidClosed(false);
  setMachineType("");
  setCapacityKg(0);

  const fetchStatus = async () => {
    try {
      const res = await fetch("/api/machines", {
        cache: "no-store",
      });

      if (!res.ok) {
        throw new Error("ไม่สามารถตรวจสอบสถานะเครื่องได้");
      }

      const machines = await res.json();

      const m = machines.find(
        (item: any) => Number(item.id) === Number(id)
      );

      if (!mounted) return;

      if (
        !m ||
        (m.machineType !== "washer" &&
          m.machineType !== "dryer")
      ) {
        setMachineStatusLoaded(false);
        setLidClosed(false);
        setMachineType("");
        setCapacityKg(0);
        return;
      }

      setMachineType(m.machineType);
      setCapacityKg(Number(m.capacityKg ?? 0));
      setLidClosed(m.lidClosed === true);
      setMachineStatusLoaded(true);

    } catch (error) {
      console.error("Fetch machine status error:", error);

      if (mounted) {
        setMachineStatusLoaded(false);
        setLidClosed(false);
      }
    }
  };

  void fetchStatus();

  const interval = setInterval(fetchStatus, 1000);

  return () => {
    mounted = false;
    clearInterval(interval);
  };
}, [id]);

  // ----------------------
  // CHECK POINTS
  // ----------------------
  const checkPoints = async () => {
    if (!phone) return;

    const res = await fetch(`/api/points?phone=${phone}`);
    const data = await res.json();

    setCanRedeem(data.canRedeem);
  };

  // ----------------------
  // PAYMENT
  // ----------------------


  // ----------------------
  // REDEEM
  // ----------------------

const redeem = async () => {
  try {
    if (!/^\d{10}$/.test(phone)) {
      alert("กรุณากรอกเบอร์โทรศัพท์ 10 หลัก");
      return;
    }

    if (!redemptionIdRef.current) {
      redemptionIdRef.current = crypto.randomUUID();
    }

    const res = await fetch("/api/redeem", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        phone,
        machineId: Number(id),
        programId: 1,
        redemptionId: redemptionIdRef.current,
      }),
    });

    const data = await res.json();

    if (!res.ok || !data.success) {
      throw new Error(
        data.error || "ไม่สามารถใช้สิทธิซักฟรีได้"
      );
    }

    alert("ใช้สิทธิซักฟรีสำเร็จ 🎉");
    router.push(`/machine/${id}`);
  } catch (error) {
    alert(
      error instanceof Error
        ? error.message
        : "ใช้สิทธิไม่สำเร็จ กรุณาลองอีกครั้ง"
    );
  }
};


  const submitPhone = async () => {
  if (phone) {
    await fetch("/api/points", {
      method: "POST",
      body: JSON.stringify({ phone }),
      headers: { "Content-Type": "application/json" },
    });
  }

  setShowPhonePopup(false);
  router.push(`/machine/${id}`);
};
useEffect(() => {
  if (!paid) return;

  const i = setInterval(async () => {
    const res = await fetch(`/api/machines`);
    const data = await res.json();

    const m = data.find((m: any) => m.id == id);

    if (m.status === "running") {
      router.push(`/machine/${id}`); // 🔥 สำคัญ
      clearInterval(i);
    }
  }, 2000);

  return () => clearInterval(i);
}, [paid, id]);
useEffect(() => {
  const saved = localStorage.getItem("phone");
  if (saved) {
    setPhone(saved);

    fetch(`/api/points?phone=${saved}`)
      .then(res => res.json())
      .then(data => setCanRedeem(data.canRedeem));
  }
}, []);




useEffect(() => {
  // ต้องตรวจสอบเครื่องเสร็จและฝาปิดสนิทก่อน
  if (!machineLoaded || !lidClosed) return;

  let cancelled = false;

  const loadSession = async () => {
    try {
      // ค้นหารายการ QR เดิมก่อน
      const res = await fetch(
        `/api/payment-session?machineId=${id}&programId=${programId}`
      );

      const data = await res.json();

      if (cancelled) return;

      if (!res.ok || data.success === false) {
        throw new Error(
          data.error || "ไม่สามารถตรวจสอบรายการชำระเงินเดิมได้"
        );
      }

      if (data.found) {
        setQrCodeUrl(data.qrCodeUrl);
        setChargeId(data.chargeId);
        setSessionProgramName(
          typeof data.programName === "string" ? data.programName : null
        );
        setSessionAmount(
          data.amount != null && Number.isFinite(Number(data.amount))
            ? Number(data.amount)
            : null
        );
        if (data.expired) {
          setPaymentMessage("QR หมดอายุแล้ว กำลังตรวจสอบสถานะการชำระเงินกับระบบ กรุณารอสักครู่");
        }

        const expireAt = new Date(data.uiExpireAt).getTime();

        setUiExpireAt(expireAt);
        setTimeLeft(
          Math.max(
            0,
            Math.floor((expireAt - Date.now()) / 1000)
          )
        );

        return;
      }

      // ตรวจสอบอีกครั้งก่อนสร้าง QR
      if (cancelled) return;

      const createRes = await fetch(
        "/api/omise/create-charge",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            machineId: Number(id),
            programId: Number(programId),
          }),
        }
      );

      const charge = await createRes.json();

      if (cancelled) return;

      if (!createRes.ok || !charge.success) {
        if (
          createRes.status === 409 &&
          charge.existingSession === true &&
          typeof charge.chargeId === "string" &&
          charge.chargeId
        ) {
          if (
            charge.manualReview === true ||
            charge.existingStatus === "manual_review"
          ) {
            setManualReview(true);
            setWaitingPayment(false);
            setPaymentMessage(
              "รายการชำระเงินเดิมอยู่ระหว่างตรวจสอบ กรุณาติดต่อร้าน"
            );
          } else {
            setChargeId(charge.chargeId);
            setWaitingPayment(true);
            setPaymentMessage(
              "พบรายการชำระเงินเดิม กำลังตรวจสอบสถานะ กรุณารอสักครู่"
            );
          }
          return;
        }

        throw new Error(
          charge.error || "ไม่สามารถสร้าง QR ได้"
        );
      }

      setQrCodeUrl(charge.qrCodeUrl);
      setChargeId(charge.chargeId);

      const expireAt = Number(charge.uiExpireAt);

      setUiExpireAt(expireAt);
      setTimeLeft(
        Math.max(
          0,
          Math.floor((expireAt - Date.now()) / 1000)
        )
      );

    } catch (error) {
      if (!cancelled) {
        console.error("Load payment session error:", error);
        setWaitingPayment(false);
        setPaymentMessage(
          error instanceof Error
            ? error.message
            : "ไม่สามารถดำเนินการชำระเงินได้ กรุณาติดต่อร้าน"
        );
      }
    }
  };

  void loadSession();

  return () => {
    cancelled = true;
  };

}, [id, programId, machineLoaded, lidClosed]);
useEffect(() => {

  if (!uiExpireAt) return;

  let expiryHandled = false;

  const timer = setInterval(async () => {

    const remain = Math.floor(
      (uiExpireAt - Date.now()) / 1000
    );

    if (remain <= 0) {
      clearInterval(timer);
      setTimeLeft(0);

      if (expiryHandled) return;
      expiryHandled = true;

      setQrCodeUrl(null);
      setPaymentMessage("QR หมดอายุแล้ว กำลังปลด Reservation...");

      try {
        const response = await fetch("/api/payment-session/cancel", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            machineId: Number(id),
            chargeId,
            reason: "expired",
          }),
        });

        if (response.ok) {
          router.replace(`/machine/${id}`);
          return;
        }

        setPaymentMessage(
          "QR หมดอายุแล้ว ระบบกำลังตรวจสอบสถานะการชำระเงิน กรุณารอสักครู่"
        );
      } catch {
        setPaymentMessage(
          "ไม่สามารถปลด Reservation ได้ กรุณารอสักครู่เพื่อตรวจสอบสถานะ"
        );
      }

      return;
    }

    setTimeLeft(remain);

  }, 1000);

  return () => clearInterval(timer);

}, [uiExpireAt, id, router, chargeId]);

useEffect(() => {
  if (!chargeId || paid || manualReview) return;

  let active = true;
  let checking = false;

  const checkPayment = async () => {
    if (checking || !active) return;

    checking = true;

    try {
      const res = await fetch("/api/omise/check-charge", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ chargeId }),
        cache: "no-store",
      });

      const data = await res.json();

      if (!active) return;

      if (data.manualReview) {
        setManualReview(true);
        setWaitingPayment(false);
        setPaymentMessage(
          data.message ||
            "ชำระเงินแล้ว แต่ต้องให้เจ้าของร้านตรวจสอบก่อนเริ่มเครื่อง"
        );
        return;
      }

      if (data.started === true) {
        setPaid(true);
        setWaitingPayment(false);
        setPaymentMessage("ชำระเงินสำเร็จ กำลังเปิดหน้าเครื่อง...");
        router.replace(`/machine/${id}`);
        return;
      }

      if (data.status === "cancelled") {
        setWaitingPayment(false);
        setPaymentMessage("รายการชำระเงินนี้ถูกยกเลิกแล้ว");
      }
    } catch (error) {
      console.error("ตรวจสอบการชำระเงินไม่สำเร็จ:", error);
    } finally {
      checking = false;
    }
  };

  void checkPayment();

  const interval = setInterval(() => {
    void checkPayment();
  }, 5000);

  return () => {
    active = false;
    clearInterval(interval);
  };
}, [chargeId, paid, manualReview, id, router]);
if (machineLoaded && !program) {
  return (
    <main className="min-h-screen p-4">
      <p className="text-red-600">
        ไม่พบโปรแกรมนี้ กรุณากลับไปเลือกโปรแกรมใหม่
      </p>
      <button
        onClick={() => router.replace(`/machine/${id}`)}
        className="mt-3 rounded-lg bg-black px-4 py-2 text-white"
      >
        กลับไปเลือกโปรแกรม
      </button>
    </main>
  );
}
  return (
    <main className="min-h-screen bg-[#f3f6fb] px-4 py-6 sm:py-8 laundry-customer-font">
      <div className="max-w-md mx-auto bg-white p-5 sm:p-6 rounded-2xl shadow-sm border border-[#e5eaf2]">

<button
  onClick={async () => {
    try {
      if (!chargeId) {
        router.push(`/machine/${id}`);
        return;
      }

      const res = await fetch("/api/payment-session/cancel", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          machineId: Number(id),
          chargeId,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success || !data.cancelled) {
          alert(data.error || "ยกเลิกรายการไม่สำเร็จ");
        return;
      }

      router.replace(`/machine/${id}`);
    } catch (error) {
      console.error("Cancel payment error:", error);
      alert("ไม่สามารถยกเลิกรายการได้ กรุณาลองอีกครั้ง");
    }
  }}
  className="mb-5 text-sm font-medium text-slate-500 hover:text-blue-700"
>
  ← กลับไปหน้าเลือกโปรแกรม
</button>

        <h1 className="mb-4 text-2xl font-extrabold tracking-tight text-[#172b4d]">
          เครื่องซักผ้า เบอร์ {id}
        </h1>

        {requiresLidClosed && !lidClosed && (
          <p className="text-red-500 mb-2 font-bold">
            ❗ กรุณาปิดฝาเครื่อง
          </p>
        )}



        {!machineLoaded && (
  <p className="text-center text-gray-500 mb-4">
    กำลังตรวจสอบสถานะเครื่อง...
  </p>
)}

{canShowQR && (
  <>
    <div className="mb-5 flex items-end justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-semibold tracking-wide text-slate-400">
          โปรแกรมที่เลือก
        </p>
        <p className="mt-1 text-lg font-bold text-[#26364d]">
          {sessionProgramName || program.name}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-xs font-semibold text-slate-400">ยอดชำระ</p>
        <p className="mt-1 text-2xl font-extrabold text-blue-600">
          {sessionAmount ?? program.price}
          <span className="ml-1 text-sm font-semibold">บาท</span>
        </p>
      </div>
    </div>


    <div
      id="qr-area"
      className="mb-4 overflow-hidden rounded-2xl border-2 border-dashed border-blue-200 bg-white p-3"
    >
      <div className="mb-3 flex items-center justify-between rounded-xl bg-blue-600 px-4 py-3 text-white">
        <span className="text-sm font-extrabold tracking-widest">QR PAYMENT</span>
        <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-blue-700">
          PromptPay
        </span>
      </div>

      <div className="flex h-[285px] items-center justify-center overflow-hidden rounded-xl bg-white p-2">
        {qrCodeUrl ? (
          <img
            src={qrCodeUrl}
            alt="PromptPay QR"
            className="h-full w-full max-w-[270px] object-contain"
          />
        ) : (
          <p className="text-sm font-medium text-slate-400">กำลังสร้าง QR...</p>
        )}
      </div>
    </div>

    {qrCodeUrl && (
      <>
        <button
          onClick={saveQR}
          disabled={isSavingQR}
          className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 disabled:cursor-wait text-white font-bold py-3.5 rounded-xl mb-3 shadow-sm transition-colors flex items-center justify-center gap-2"
        >
          {isSavingQR ? (
            <>
              <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              <span>กำลังบันทึก QR...</span>
            </>
          ) : (
            <>💾 บันทึก QR</>
          )}
        </button>

        <p className="text-xs text-gray-500 text-center mb-2">
          📥 กดบันทึก QR เพื่อใช้ชำระภายหลัง
        </p>
      </>
    )}

    {machineType === "washer" &&
      capacityKg === 9 &&
      isProgram1 &&
      canRedeem && (
        <button
          onClick={redeem}
          className="w-full bg-green-500 text-white py-3 rounded-xl mb-3"
        >
          🎁 ใช้สิทธิซักฟรี
        </button>
      )}

    <p className="text-center mb-4 text-base font-semibold text-slate-600">
      ชำระภายใน {timeLeft} วินาที
    </p>

    {waitingPayment && !paid && !manualReview && (
      <p className="rounded-xl border border-amber-200 bg-amber-50 py-3 text-center font-semibold text-amber-700">
        ⏳ รอการชำระเงิน...
      </p>
    )}

    {paymentMessage && (
      <p className="mt-3 text-center text-sm text-amber-700">
        {paymentMessage}
      </p>
    )}

<div className="mb-2 rounded-2xl border border-amber-200 bg-[#fff9e9] p-4 text-sm leading-relaxed text-slate-700">
      <p className="font-semibold">
        ข้อมูลสำคัญก่อนชำระเงิน
      </p>
      <p className="mt-1">
        หากชำระเงินแล้วเครื่องไม่เริ่มทำงาน หรือไม่สามารถให้บริการได้
        กรุณาติดต่อร้านพร้อมแจ้งหมายเลขเครื่อง วันและเวลา จำนวนเงิน
        และหลักฐานการชำระเงิน
      </p>
      <p className="mt-1">
        ร้านจะตรวจสอบรายการชำระเงินและสถานะเครื่องเป็นรายกรณี
        หากไม่สามารถให้บริการได้ ร้านจะแจ้งแนวทางแก้ไข
        หรือพิจารณาการคืนเงินตามข้อเท็จจริงและเงื่อนไขที่เกี่ยวข้อง
        ทั้งนี้ไม่มีการรับประกันว่าจะได้รับเงินคืนโดยอัตโนมัติ
      </p>
      <p className="mt-2">
        ติดต่อร้าน: 080-747-4085 หรือ 085-677-1876
      </p>
      <a
        href="/service-policy"
        className="mt-2 inline-block text-blue-700 underline"
      >
        อ่านโยบายความรับผิดชอบเกี่ยวกับเสื้อผ้าและการใช้เครื่อง
      </a>
      <a
        href="/business-policy"
        className="mt-2 ml-3 inline-block text-blue-700 underline"
      >
        อ่านเงื่อนไขการยกเลิกและการคืนเงิน
      </a>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
        <a href="/privacy-policy" className="text-blue-700 underline">
          นโยบายความเป็นส่วนตัว
        </a>
        <a href="/terms" className="text-blue-700 underline">
          ข้อกำหนดการใช้บริการ
        </a>
      </div>
    </div>
  </>
)}

      </div>
    </main>
  );
}
