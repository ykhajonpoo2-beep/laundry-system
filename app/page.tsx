"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";


type Machine = {
  id: number;
  machineType: "washer" | "dryer";
  capacityKg: number;
  status: "available" | "running" | "paused";
  endTime: number | null;
  remainingTime?: number;

  waitingPayment?: boolean;
  paymentRemain?: number;
  paymentExpireAt?: number | null;
  paymentProgram?: number;
  esp32Online?: boolean;
  esp32LastSeenAt?: number | null;
};


export default function HomePage() {
  const router = useRouter();
  const [machines, setMachines] = useState<Machine[]>([]);
  const [clockNow, setClockNow] = useState(Date.now());
const [isAdmin, setIsAdmin] = useState(false);
  const fetchMachines = async () => {
    try {
      const res = await fetch("/api/machines", { cache: "no-store" });
      const data = await res.json();
      setMachines(data);
    } catch (err) {
      console.error(err);
    }
  };
useEffect(() => {
  const checkAdmin = async () => {
    try {
      const res = await fetch("/api/admin/check", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });

      setIsAdmin(res.ok);
    } catch (error) {
      console.error("Admin check error:", error);
      setIsAdmin(false);
    }
  };

  checkAdmin();
}, []);
const handleAdminLogout = async () => {
  try {
    await fetch("/api/admin/logout", {
      method: "POST",
      credentials: "same-origin",
    });

    window.location.href = "/admin/login";
  } catch (error) {
    console.error("Logout error:", error);
  }
};
  useEffect(() => {
    const timer = setInterval(() => {
      setClockNow(Date.now());
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    fetchMachines();
    const i = setInterval(fetchMachines, 15000);
    return () => clearInterval(i);
  }, []);

  const getTime = (m: Machine) => {
    if (m.status === "running" && m.endTime) {
      return Math.max(0, Math.floor((m.endTime - clockNow) / 1000));
    }

    if (m.status === "paused" && m.remainingTime) {
      return Math.floor(m.remainingTime / 1000);
    }

    return 0;
  };

  const getPaymentTime = (m: Machine) => {
    if (m.paymentExpireAt != null) {
      return Math.max(
        0,
        Math.floor((m.paymentExpireAt - clockNow) / 1000)
      );
    }

    return m.paymentRemain ?? 0;
  };
  const isWasher = (m: Machine) => m.machineType === "washer";
const getSizeLabel = (m: Machine) => {
  if (m.machineType === "dryer") return "Dryer S";

  if (m.capacityKg === 9) return "Washer S";
  if (m.capacityKg === 15) return "Washer M";
  if (m.capacityKg === 24) return "Washer L";

  return "Washer";
};

  const [loadingId, setLoadingId] = useState<number | null>(null);
  return (
    <main className="min-h-screen bg-gray-200 p-4">
      <div className="flex items-center justify-between">
  <div className="flex items-center gap-2">
    <h1>ร้านซักด่วน 20</h1>

    {isAdmin && (
      <span className="text-xs font-bold text-orange-600 border border-orange-300 rounded px-2 py-1">
        TEST MODE
      </span>
    )}
  </div>

  {isAdmin && (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={() => router.push("/admin")}
        className="text-sm text-blue-700 font-semibold"
      >
        ← Admin Dashboard
      </button>
      <button
        type="button"
        onClick={handleAdminLogout}
        className="text-sm text-red-600 font-semibold"
      >
        Logout
      </button>
    </div>
  )}
</div>

      <div className="grid grid-cols-2 gap-4">
        {machines.map((m) => {
          const running = m.status === "running";
          const paused = m.status === "paused";
          const washer = isWasher(m);
const waiting = m.waitingPayment;
          return (
            <div
              key={m.id}
onClick={() => {
  if (isAdmin) {
    router.push(`/machine/${m.id}`);
    return;
  }

  router.push(
    m.waitingPayment
      ? `/machine/${m.id}/payment`
      : `/machine/${m.id}`
  );
}}

             className={`  relative   // 👈 เพิ่มตรงนี้
  rounded-2xl p-4 cursor-pointer transition-all
  flex flex-col items-center text-center
  ${
    running
      ? "bg-white"
      : paused
      ? "bg-yellow-200"
      : "bg-gray-400 text-white"
  }
`}
            >  {/* 🔷 TOP */}
  <div className="mb-2">
  <span
    className={`
      text-xs px-3 py-1 rounded-full inline-block mb-1
      ${washer ? "bg-blue-500 text-white" : "bg-orange-500 text-white"}
    `}
  >
    {washer ? "ซักผ้า" : "อบผ้า"}
  </span>

 <div className="text-sm font-semibold">
  เครื่อง{washer ? "ซักผ้า" : "อบผ้า"} No.
  {String(m.id).padStart(2, "0")}
</div>

 <div className="mt-1 flex items-center justify-center gap-1.5 text-[11px]">
   <span
     className={`h-2 w-2 rounded-full ${
       m.esp32Online ? "bg-green-500" : "bg-red-500"
     }`}
   />
   <span className={m.esp32Online ? "text-green-700" : "text-red-600"}>
     {m.esp32Online ? "ONLINE" : "OFFLINE"}
   </span>
 </div>

<div className="text-sm font-medium text-gray-500">
  {getSizeLabel(m)}
</div>

<div className="text-xs mt-1">
  {m.capacityKg} กก.
</div>
</div>
              {/* 🔥 รูปเครื่อง */}
              <div className="w-20 h-20 relative flex items-center justify-center my-2">

                {/* เครื่องเต็ม */}
                <img
                  src="/lg-full.png"
                  className="absolute w-full h-full object-contain"
                  
                />

                {/* ถัง */}
<div className="absolute w-[100%] h-[100%]"

     style={{
       top: "48%",
       left: "50%",
       transform: "translate(-50%, -50%)"
     }}>
     
  <img
  src="/lg-drum.png"
  className={`
    absolute object-contain
    ${running ? "animate-drum" : ""}
  `}
  style={{
    width: "100px",
    height: "100px",
    top: "-7.8px",
    left: "-0.3px",
    transformOrigin: "50% 46%", // 👈 สำคัญมาก
  }}
/>
</div>

 {/* 💧 ฟอง (ซักผ้า) */}
{running && washer && (
  <>
    <div className="bubble w-1.5 h-1.5 left-[20%]" />
    <div className="bubble w-2 h-2 left-[35%] animation-delay-500" />
    <div className="bubble w-1 h-1 left-[50%] animation-delay-1000" />
    <div className="bubble w-2.5 h-2.5 left-[65%] animation-delay-700" />
    <div className="bubble w-1.5 h-1.5 left-[80%] animation-delay-1200" />
  </>
)}
{/* ☁️ ไอน้ำ (อบผ้า) */}
{running && !washer && (
  <>
    <div className="steam w-3 h-3 left-[35%]" />
    <div className="steam w-4 h-4 left-[50%] animation-delay-500" />
    <div className="steam w-2 h-2 left-[65%] animation-delay-500" />
    <div className="steam w-4 h-4 left-[70%] animation-delay-500" />
    <div className="steam w-2 h-2 left-[85%] animation-delay-1000" />
  </>
)}
              </div>

              {/* 🔥 ข้อมูล */}
              <div className="flex-1 flex flex-col justify-between">

 

              {(running || paused || waiting) && (
  <div className="text-sm mt-2 text-black">
    

🕒
{Math.floor(
  (waiting
    ? getPaymentTime(m)
    : getTime(m)
  ) / 60
)
  .toString()
  .padStart(2, "0")}
:
{(
  (waiting
    ? getPaymentTime(m)
    : getTime(m)
  ) % 60
)
  .toString()
  .padStart(2, "0")}{" "}
    เหลือ
  </div>
)}

<div className="mt-3">

{running ? (
  <span className="text-xs px-3 py-1 rounded-full bg-blue-100 text-blue-600">
    กำลังทำงาน
  </span>
) : waiting ? (
  <span className="text-xs px-3 py-1 rounded-full bg-yellow-300 text-black">
    ⏳ รอการชำระ
  </span>
) : paused ? (
  <span className="text-xs px-3 py-1 rounded-full bg-yellow-400 text-black">
    หยุดชั่วคราว
  </span>
) : (
  <span className="bg-gray-500 text-white text-xs px-3 py-1 rounded-full">
    พร้อมใช้งาน
  </span>
)}

</div>
{loadingId === m.id && (
  <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-2xl">
    
    {/* spinner */}
    <div className="w-10 h-10 border-4 border-white border-t-transparent rounded-full animate-spin" />

  </div>
)}
</div>
            </div>
          );
        })}
      </div>
      <footer className="mt-8 border-t border-gray-300 pt-5 pb-4 text-sm text-gray-600">
        <div className="text-center space-y-2">
          <p className="font-bold text-gray-800">ซักด่วน 20</p>
          <p>ตลาดสวัสดิการมณฑลทหารบกที่ 24 ถนนทหาร</p>
          <p>อำเภอเมืองอุดรธานี จังหวัดอุดรธานี 41000</p>
          <p>
            ติดต่อ:
            <a href="tel:0807474085" className="text-blue-600 underline ml-1">080-747-4085</a>
            <span className="mx-1">/</span>
            <a href="tel:0856771876" className="text-blue-600 underline">085-677-1876</a>
          </p>
          <p className="pt-1">อีเมล: <a href="mailto:Laundry20thb@gmail.com" className="text-blue-600 underline">Laundry20thb@gmail.com</a></p>
          <nav className="flex flex-wrap justify-center gap-x-4 gap-y-2 pt-2">
            <a href="/business-policy" className="text-blue-600 underline">นโยบายร้านค้า</a>
            <a href="/service-policy" className="text-blue-600 underline">รายละเอียดบริการและราคา</a>
            <a href="/privacy-policy" className="text-blue-600 underline">นโยบายความเป็นส่วนตัว</a>
            <a href="/terms" className="text-blue-600 underline">ข้อกำหนดการใช้บริการ</a>
          </nav>
        </div>
      </footer>
    </main>
  );
}
