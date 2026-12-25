"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { getMachinePrograms, type ProgramConfig } from "@/lib/programConfig";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

type Machine = {
  id: number;
  status: "available" | "running" | "paused";
  program: number;
  endTime: number | null;
  machineType: "washer" | "dryer";
  capacityKg: number;
  lidClosed: boolean;
  command?: string;
  adminTest?: boolean;
};
type RevenueSummary = {
  washerAmount: number;
  washerCount: number;
  dryerAmount: number;
  dryerCount: number;
  totalAmount: number;
  totalCount: number;
  unclassifiedAmount: number;
  unclassifiedCount: number;
};

type RevenueResponse = {
  summary: RevenueSummary;
  daily: {
    date: string;
    washer: number;
    dryer: number;
    total: number;
  }[];
  note?: string;
};

type PaymentReviewItem = {
  chargeId: string;
  machineId: number;
  machineType?: "washer" | "dryer";
  programName?: string;
  amount: number;
  status: string;
  paidAt?: string | null;
  manualReview?: boolean;
  manualReviewReason?: string;
  createdAt?: string;
};
function getAdminPrograms(machine: Machine): ProgramConfig[] {
  const programs = getMachinePrograms(
    machine.machineType,
    machine.capacityKg
  );

  // เพิ่มโปรแกรมพิเศษเฉพาะเครื่องซัก 9 กก. ใน Admin Test
  if (machine.machineType === "washer" && machine.capacityKg === 9) {
    return [
      ...programs,
      {
        id: 6,
        name: "ล้าง / ปั่นหมาด",
        price: 0,
        durationSeconds: 15 * 60,
      },
      {
        id: 7,
        name: "ล้างเครื่อง",
        price: 0,
        durationSeconds: 120 * 60,
      },
    ];
  }

  return programs;
}
export default function AdminPage() {
  const router = useRouter();

  const [machines, setMachines] = useState<Machine[]>([]);
  const commandInFlightRef = useRef<Set<number>>(new Set());
  const [commandLoading, setCommandLoading] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
const [authorized, setAuthorized] = useState(false);
const [authChecking, setAuthChecking] = useState(true);
  const [revenueData, setRevenueData] = useState<RevenueResponse | null>(null);
  const [paymentReviews, setPaymentReviews] = useState<PaymentReviewItem[]>([]);
  const [revenueLoading, setRevenueLoading] = useState(true);
  const [reviewLoading, setReviewLoading] = useState(true);
  // 🔐 logout
  const logout = async () => {
    await fetch("/api/admin/logout", {
      method: "POST",
    });

    router.push("/admin/login");
  };

  // 🔄 โหลดเครื่อง
  const fetchMachines = async () => {
    try {
      const res = await fetch("/api/machines", {
        cache: "no-store",
      });
      const data = await res.json();
      setMachines(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  // โหลดรายได้จากรายการชำระเงินจริง
  const fetchRevenue = async () => {
    try {
      const res = await fetch("/api/admin/revenue", {
        cache: "no-store",
        credentials: "same-origin",
      });

      if (!res.ok) {
        throw new Error("โหลดรายได้ไม่สำเร็จ");
      }

      const data: RevenueResponse = await res.json();
      setRevenueData(data);
    } catch (err) {
      console.error("Admin revenue error:", err);
    } finally {
      setRevenueLoading(false);
    }
  };

  // โหลดรายการชำระเงินที่ต้องตรวจสอบ
  const fetchPaymentReviews = async () => {
    try {
      const res = await fetch("/api/admin/payment-review", {
        cache: "no-store",
        credentials: "same-origin",
      });

      if (!res.ok) {
        throw new Error("โหลดรายการตรวจสอบไม่สำเร็จ");
      }

      const data = await res.json();
      setPaymentReviews(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      console.error("Admin payment review error:", err);
    } finally {
      setReviewLoading(false);
    }
  };
useEffect(() => {
  let active = true;

  const checkAuth = async () => {
    try {
      const res = await fetch("/api/admin/check", {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
      });

      if (!res.ok) {
        router.replace("/admin/login");
        return;
      }

      const data = await res.json();

      if (data.ok && active) {
        setAuthorized(true);
      } else {
        router.replace("/admin/login");
      }
    } catch (error) {
      console.error("Admin auth error:", error);
      router.replace("/admin/login");
    } finally {
      if (active) {
        setAuthChecking(false);
      }
    }
  };

  checkAuth();

  return () => {
    active = false;
  };
}, [router]);
  useEffect(() => {
    if (!authorized) return;

    fetchMachines();
    fetchRevenue();
    fetchPaymentReviews();

    const machineTimer = setInterval(fetchMachines, 5000);
    const reportTimer = setInterval(() => {
      fetchRevenue();
      fetchPaymentReviews();
    }, 30000);

    return () => {
      clearInterval(machineTimer);
      clearInterval(reportTimer);
    };
  }, [authorized]);

  // 📊 summary
  const total = machines.length;
  const running = machines.filter(m => m.status === "running").length;
  const available = machines.filter(m => m.status === "available").length;
  const paused = machines.filter(m => m.status === "paused").length;

  const sendCommand = async (
    id: number,
    command: string,
    program?: number
  ) => {
    if (commandInFlightRef.current.has(id)) return;

    const actionKey =
      program !== undefined ? `program-${program}` : command;

    commandInFlightRef.current.add(id);
    setCommandLoading((prev) => ({
      ...prev,
      [id]: actionKey,
    }));

    try {
      const res = await fetch("/api/machine-command", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          machineId: id,
          command,
          ...(program !== undefined ? { programId: program } : {}),
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        alert(data.error || "ไม่สามารถส่งคำสั่งได้");
        return;
      }

      await fetchMachines();
    } catch (error) {
      console.error("Machine command error:", error);
      alert("เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ");
    } finally {
      commandInFlightRef.current.delete(id);
      setCommandLoading((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };
if (authChecking) {
  return <p className="p-4">🔐 กำลังตรวจสอบสิทธิ์...</p>;
}

if (!authorized) return null;
  if (loading) return <p className="p-4">⏳ Loading...</p>;

  return (
    <main className="min-h-screen bg-gray-100 p-3 md:p-5">
      <div className="max-w-5xl mx-auto">

        {/* 🔷 HEADER */}
        <div className="flex justify-between items-center mb-5">
          <h1 className="text-xl md:text-3xl font-bold">
            🧑‍💼 Admin Dashboard
          </h1>

          <button
            onClick={logout}
            className="bg-red-500 text-white px-3 py-2 rounded"
          >
            Logout
          </button>
        </div>

        {/* 📊 SUMMARY */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
          <button
  type="button"
  onClick={() => router.push("/")}
  className="w-full bg-white p-4 rounded-xl shadow text-left hover:shadow-md transition cursor-pointer"
  aria-label={`เข้าสู่โหมดทดสอบ เลือกเครื่องทั้งหมด ${total} เครื่อง`}
>
  <p>ทั้งหมด</p>
  <p className="text-xl md:text-2xl font-bold">{total}</p>
  <p className="text-xs text-blue-600 mt-1">
    กดเพื่อเลือกเครื่องใน TEST MODE
  </p>
</button>

          <div className="bg-green-100 p-4 rounded-xl">
            <p>ว่าง</p>
            <p className="text-lg font-bold">{available}</p>
          </div>

          <div className="bg-orange-100 p-4 rounded-xl">
            <p>ทำงาน</p>
            <p className="text-lg font-bold">{running}</p>
          </div>

          <div className="bg-gray-200 p-4 rounded-xl">
            <p>หยุด</p>
            <p className="text-lg font-bold">{paused}</p>
          </div>
        </div>

        {/* 💰 REVENUE SUMMARY */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-6">
          <div className="bg-white p-4 rounded-xl shadow">
            <p className="text-sm text-gray-500">รายได้เครื่องซัก</p>
            <p className="text-xl md:text-2xl font-bold text-blue-600">
              {revenueLoading
                ? "กำลังโหลด..."
                : `${(revenueData?.summary.washerAmount ?? 0).toLocaleString("th-TH")} บาท`}
            </p>
            <p className="text-xs text-gray-500 mt-1">
              {revenueData?.summary.washerCount ?? 0} รายการชำระ
            </p>
          </div>

          <div className="bg-white p-4 rounded-xl shadow">
            <p className="text-sm text-gray-500">รายได้เครื่องอบ</p>
            <p className="text-xl md:text-2xl font-bold text-orange-600">
              {revenueLoading
                ? "กำลังโหลด..."
                : `${(revenueData?.summary.dryerAmount ?? 0).toLocaleString("th-TH")} บาท`}
            </p>
            <p className="text-xs text-gray-500 mt-1">
              {revenueData?.summary.dryerCount ?? 0} รายการชำระ
            </p>
          </div>

          <div className="bg-green-50 p-4 rounded-xl shadow">
            <p className="text-sm text-gray-500">รายได้รวมทั้งหมด</p>
            <p className="text-xl md:text-2xl font-bold text-green-700">
              {revenueLoading
                ? "กำลังโหลด..."
                : `${(revenueData?.summary.totalAmount ?? 0).toLocaleString("th-TH")} บาท`}
            </p>
            <p className="text-xs text-gray-500 mt-1">
              {revenueData?.summary.totalCount ?? 0} รายการชำระ
            </p>
          </div>
        </div>

        {(revenueData?.summary.unclassifiedCount ?? 0) > 0 && (
          <div className="bg-yellow-50 border border-yellow-200 p-3 rounded-xl mb-6 text-sm">
            มีรายการที่ยังไม่สามารถจำแนกประเภทเครื่องได้{" "}
            {revenueData?.summary.unclassifiedCount} รายการ
            รวม {(revenueData?.summary.unclassifiedAmount ?? 0).toLocaleString("th-TH")} บาท
          </div>
        )}

        {/* 📊 DAILY REVENUE GRAPH */}
        <div className="bg-white p-4 rounded-xl shadow mb-6">
          <h2 className="mb-3 font-semibold">
            📊 รายได้รายวัน
          </h2>

          <ResponsiveContainer width="100%" height={250}>
            <LineChart data={revenueData?.daily ?? []}>
              <XAxis dataKey="date" />
              <YAxis />
              <Tooltip
                formatter={(value) =>
                  `${Number(value ?? 0).toLocaleString("th-TH")} บาท`
                }
              />
              <Line
                type="monotone"
                dataKey="washer"
                name="เครื่องซัก"
                stroke="#2563eb"
                strokeWidth={2}
              />
              <Line
                type="monotone"
                dataKey="dryer"
                name="เครื่องอบ"
                stroke="#ea580c"
                strokeWidth={2}
              />
              <Line
                type="monotone"
                dataKey="total"
                name="รวม"
                stroke="#16a34a"
                strokeWidth={3}
              />
            </LineChart>
          </ResponsiveContainer>

          <p className="text-xs text-gray-500 mt-2">
            คำนวณจากรายการชำระสำเร็จ โดยใช้เวลาที่ระบบบันทึก paidAt
          </p>
        </div>

        {/* ⚠️ PAYMENT REVIEW LIST */}
        <div className="bg-white p-4 rounded-xl shadow mb-6">
          <div className="flex justify-between items-center mb-3">
            <h2 className="font-semibold text-lg">
              ⚠️ รายการชำระเงินที่ต้องตรวจสอบ
            </h2>
            <span className="bg-red-100 text-red-700 text-sm px-3 py-1 rounded-full">
              {paymentReviews.length} รายการ
            </span>
          </div>

          {reviewLoading ? (
            <p className="text-sm text-gray-500">กำลังโหลดรายการ...</p>
          ) : paymentReviews.length === 0 ? (
            <p className="text-sm text-green-600">
              ไม่พบรายการที่รอตรวจสอบ
            </p>
          ) : (
            <div className="space-y-3">
              {paymentReviews.map((item) => (
                <div
                  key={item.chargeId}
                  className="border border-orange-200 bg-orange-50 p-3 rounded-lg"
                >
                  <div className="flex flex-wrap justify-between gap-2">
                    <p className="font-semibold">
                      เครื่อง #{item.machineId}
                      {item.machineType === "washer" && " · เครื่องซัก"}
                      {item.machineType === "dryer" && " · เครื่องอบ"}
                    </p>
                    <span className="text-sm font-semibold text-red-600">
                      {item.manualReview
                        ? "รอ Admin ตรวจสอบ"
                        : "ชำระแล้ว / เครื่องยังไม่เริ่ม"}
                    </span>
                  </div>

                  <p className="text-sm mt-1">
                    โปรแกรม: {item.programName || "-"}
                  </p>

                  <p className="text-sm">
                    ยอดชำระ:{" "}
                    <strong>
                      {(Number(item.amount) || 0).toLocaleString("th-TH")} บาท
                    </strong>
                  </p>

                  {item.paidAt && (
                    <p className="text-xs text-gray-500 mt-1">
                      เวลาที่ระบบบันทึกชำระ:{" "}
                      {new Date(item.paidAt).toLocaleString("th-TH")}
                    </p>
                  )}

                  {item.manualReviewReason && (
                    <p className="text-sm text-red-700 mt-2">
                      เหตุผล: {item.manualReviewReason}
                    </p>
                  )}

                  <p className="text-xs text-gray-400 mt-1 break-all">
                    Charge ID: {item.chargeId}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
        {/* 🧺 MACHINE LIST */}
        <div className="bg-white rounded-xl shadow p-4">
          <h2 className="text-lg md:text-xl font-semibold mb-3">
            รายการเครื่อง
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {machines.map((m) => (
              <div key={m.id} className="border p-4 rounded-xl">
                <p className="font-bold text-lg">
                  เครื่อง #{m.id}
                </p>

                <p>
                  {m.status === "available" && "🟢 ว่าง"}
                  {m.status === "running" && "🟠 ทำงาน"}
                  {m.status === "paused" && "⏸️ หยุด"}
                </p>

                {m.status === "running" && (
                  <p className="text-sm text-gray-500">
                    เหลือ{" "}
                    {Math.max(
                      0,
                      Math.floor((m.endTime - Date.now()) / 60000)
                    )} นาที
                  </p>
                )}

                {/* ADMIN TEST CONTROLS */}
<div className="mt-4 space-y-3 border-t pt-3">

  <div className="text-sm font-semibold text-gray-700">
    ADMIN TEST MODE
  </div>

  <div className="text-sm">
    สถานะฝาเครื่อง:{" "}
    {m.lidClosed ? (
      <span className="text-green-600 font-semibold">
        ปิดฝาแล้ว
      </span>
    ) : (
      <span className="text-red-600 font-semibold">
        เปิดฝาอยู่
      </span>
    )}
  </div>

  {/* POWER */}
  <button
    type="button"
    disabled={Boolean(commandLoading[m.id])}
    onClick={() => sendCommand(m.id, "power")}
    className="bg-gray-800 text-white px-4 py-2 rounded-lg w-full disabled:opacity-60 disabled:cursor-not-allowed"
  >
    {commandLoading[m.id] === "power" ? (
      <span className="inline-flex items-center justify-center gap-2">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
        กำลังส่งคำสั่ง...
      </span>
    ) : (
      "POWER"
    )}
  </button>

  {/* START: AVAILABLE = START BUTTON, RUNNING = PAUSE, PAUSED = RESUME */}
  <button
    type="button"
    disabled={Boolean(commandLoading[m.id])}
    onClick={() =>
      sendCommand(
        m.id,
        m.status === "available"
          ? "start-button"
          : m.status === "running"
            ? "pause"
            : "resume"
      )
    }
    className="bg-blue-600 text-white px-4 py-2 rounded-lg w-full disabled:bg-gray-300 disabled:text-gray-500 disabled:cursor-not-allowed"
  >
    {commandLoading[m.id] === "start-button" ||
    commandLoading[m.id] === "pause" ||
    commandLoading[m.id] === "resume" ? (
      <span className="inline-flex items-center justify-center gap-2">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
        กำลังส่งคำสั่ง...
      </span>
    ) : (
      "START"
    )}
  </button>

  {/* PROGRAM BUTTONS */}
  <div>
    <p className="block text-sm mb-2 font-medium">
      โปรแกรมทดสอบ
    </p>

    <div className="grid grid-cols-2 gap-2">
      {getAdminPrograms(m).map((program) => (
        <button
          key={program.id}
          type="button"
          disabled={
            m.status !== "available" ||
            !m.lidClosed ||
            Boolean(commandLoading[m.id])
          }
          onClick={() => sendCommand(m.id, "start", program.id)}
          className="bg-green-600 text-white px-3 py-2 rounded-lg text-sm disabled:bg-gray-300 disabled:text-gray-500 disabled:cursor-not-allowed"
        >
          {commandLoading[m.id] === `program-${program.id}` ? (
            <span className="inline-flex items-center justify-center gap-2">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
              กำลังเลือก...
            </span>
          ) : (
            `${program.id}. ${program.name}`
          )}
        </button>
      ))}
    </div>
  </div>
</div>
              </div>
            ))}
          </div>
        </div>

      </div>
    </main>
  );
}