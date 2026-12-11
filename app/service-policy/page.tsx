import { getMachinePrograms } from "@/lib/programConfig";

export const metadata = {
  title: "รายละเอียดบริการและราคา | ซักด่วน 20",
  description: "รายละเอียดโปรแกรมซักผ้า อบผ้า ระยะเวลา และราคาของร้านซักด่วน 20",
};

function ProgramTable({
  title,
  machineType,
  capacityKg,
}: {
  title: string;
  machineType: "washer" | "dryer";
  capacityKg: number;
}) {
  const programs = getMachinePrograms(machineType, capacityKg);

  return (
    <section className="mt-7">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="mt-3 overflow-x-auto rounded-xl border">
        <table className="w-full text-left text-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className="p-3">โปรแกรม</th>
              <th className="p-3">รายละเอียด</th>
              <th className="p-3 text-right">เวลาโดยประมาณ</th>
              <th className="p-3 text-right">ราคา</th>
            </tr>
          </thead>
          <tbody>
            {programs.map((program) => (
              <tr key={program.id} className="border-t">
                <td className="p-3">{program.id}</td>
                <td className="p-3">{program.name}</td>
                <td className="p-3 text-right">{Math.round(program.durationSeconds / 60)} นาที</td>
                <td className="p-3 text-right font-semibold">{program.price} บาท</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function ServicePolicyPage() {
  return (
    <main className="min-h-screen bg-gray-100 px-4 py-8 text-gray-800">
      <article className="mx-auto max-w-3xl rounded-2xl bg-white p-6 shadow-sm sm:p-10">
        <a href="/" className="text-sm text-blue-700 hover:underline">← กลับหน้าหลัก</a>
        <h1 className="mt-5 text-2xl font-bold">รายละเอียดบริการและราคา</h1>
        <p className="mt-2 text-sm text-gray-500">ร้านซักด่วน 20</p>
        <p className="mt-6">ร้านให้บริการเครื่องซักผ้าขนาด 9, 15 และ 25 กิโลกรัม และเครื่องอบผ้าขนาด 9 กิโลกรัม โปรแกรมและราคาที่แสดงด้านล่างอ้างอิงจากรายการโปรแกรมในระบบ</p>

        <ProgramTable title="เครื่องซักผ้า 9 กิโลกรัม" machineType="washer" capacityKg={9} />
        <ProgramTable title="เครื่องซักผ้า 15 กิโลกรัม" machineType="washer" capacityKg={15} />
        <ProgramTable title="เครื่องซักผ้า 25 กิโลกรัม" machineType="washer" capacityKg={25} />
        <ProgramTable title="เครื่องอบผ้า 9 กิโลกรัม" machineType="dryer" capacityKg={9} />

        <section className="mt-8 space-y-3">
          <h2 className="text-lg font-semibold">ข้อควรทราบ</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>ระยะเวลาที่แสดงเป็นระยะเวลาของโปรแกรมตามการตั้งค่าในระบบ อาจแตกต่างตามสภาพการใช้งานจริง</li>
            <li>กรุณาตรวจสอบประเภทผ้าและคำแนะนำบนป้ายเสื้อผ้าก่อนเลือกโปรแกรม</li>
            <li>กรุณาตรวจสอบราคาและรายละเอียดโปรแกรมบนหน้าจอเลือกเครื่องก่อนชำระเงินทุกครั้ง</li>
            <li>เงื่อนไขการยกเลิกและการคืนเงินเป็นไปตาม <a className="text-blue-700 underline" href="/business-policy">นโยบายธุรกิจและการคืนเงิน</a></li>
          </ul>
        </section>

        <section className="mt-8 space-y-3">
          <h2 className="text-lg font-semibold">ความรับผิดชอบเกี่ยวกับเสื้อผ้าและทรัพย์สินของลูกค้า</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>ลูกค้าควรตรวจสอบชนิดของผ้า ป้ายแนะนำการดูแล สีของผ้า และสิ่งของในกระเป๋าก่อนนำผ้าเข้าเครื่อง โดยนำเงิน เอกสาร กุญแจ และของมีค่าออกให้เรียบร้อย</li>
            <li>ควรแยกผ้าสี ผ้าขาว ผ้าบอบบาง หรือผ้าที่ต้องดูแลเป็นพิเศษ และเลือกโปรแกรมให้เหมาะสมกับชนิดผ้า</li>
            <li>ความเปลี่ยนแปลงของเนื้อผ้าหรือสีที่เกิดจากคุณสมบัติเฉพาะของผ้า การตกสี การหดตัว หรือข้อจำกัดในการดูแลรักษา ซึ่งไม่สามารถตรวจพบหรือป้องกันได้ตามสมควร อาจเกิดขึ้นได้แม้ใช้โปรแกรมตามปกติ ทั้งนี้จะพิจารณาข้อเท็จจริงเป็นรายกรณี</li>
            <li>ลูกค้าควรตรวจสอบและนำเสื้อผ้าและสิ่งของของตนออกจากเครื่องหลังใช้บริการ</li>
          </ul>
        </section>

        <section className="mt-8 space-y-3">
          <h2 className="text-lg font-semibold">กรณีลูกค้าใช้งานเครื่องด้วยตนเอง</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>เลือกเครื่อง โปรแกรม และปริมาณผ้าให้เหมาะสมกับความจุและคำแนะนำของร้าน</li>
            <li>ไม่ใส่ผ้าเกินความจุ ไม่ฝืนเปิดฝาหรือประตู ไม่ดัดแปลงอุปกรณ์ และไม่ใช้เครื่องผิดวัตถุประสงค์</li>
            <li>ไม่นำวัตถุแข็ง ของมีคม หรือสิ่งของที่อาจทำให้เครื่องเสียหายเข้าเครื่อง</li>
            <li>หากพบเสียงดังผิดปกติ เครื่องสั่นรุนแรง น้ำรั่ว กลิ่นไหม้ หรือความผิดปกติอื่น ควรหยุดใช้งานเมื่อทำได้อย่างปลอดภัยและแจ้งร้าน</li>
          </ul>
        </section>

        <section className="mt-8 space-y-3">
          <h2 className="text-lg font-semibold">กรณีพนักงานช่วยซักหรืออบผ้า</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>ลูกค้าควรแจ้งชนิดผ้า ข้อจำกัดในการซักหรืออบ และความต้องการพิเศษให้พนักงานทราบก่อนเริ่มบริการ</li>
            <li>พนักงานจะดำเนินการตามข้อมูลที่ได้รับและขั้นตอนการให้บริการที่เหมาะสมตามสมควร</li>
            <li>การให้พนักงานช่วยดำเนินการไม่ใช่การรับประกันว่าผ้าทุกชนิดจะไม่เกิดการเปลี่ยนแปลง แต่หากความเสียหายเกิดจากความผิดพลาดหรือความประมาทของร้าน ร้านจะพิจารณาความรับผิดชอบตามข้อเท็จจริงและกฎหมายที่เกี่ยวข้อง</li>
          </ul>
        </section>

        <section className="mt-8 space-y-3">
          <h2 className="text-lg font-semibold">ความเสียหายต่อเครื่องและทรัพย์สินของร้าน</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>ลูกค้าต้องใช้งานเครื่องและอุปกรณ์ตามคำแนะนำ ไม่กระทำการที่อาจทำให้เครื่องหรือทรัพย์สินของร้านเสียหาย</li>
            <li>หากพบความเสียหายที่อาจเกิดจากการใช้งานผิดวิธีหรือการกระทำโดยเจตนาหรือประมาทของลูกค้า ร้านจะตรวจสอบสาเหตุและหลักฐานก่อนพิจารณาความรับผิดชอบ</li>
            <li>การเรียกเก็บค่าเสียหายจะพิจารณาจากความเสียหายจริงและค่าใช้จ่ายที่สมเหตุสมผล โดยแจ้งรายละเอียดและเหตุผลให้ทราบก่อน</li>
            <li>ร้านจะพิจารณาความรับผิดชอบของร้านด้วย หากความเสียหายเกิดจากสภาพเครื่อง อุปกรณ์ หรือการดำเนินงานของร้าน</li>
          </ul>
        </section>

        <section className="mt-8 space-y-3">
          <h2 className="text-lg font-semibold">การแจ้งเหตุและการตรวจสอบ</h2>
          <p>หากพบเสื้อผ้าหรือทรัพย์สินสูญหาย เสียหาย หรือพบความเสียหายต่อเครื่อง กรุณาแจ้งร้านโดยเร็ว พร้อมข้อมูลหมายเลขเครื่อง วันและเวลาใช้บริการ ภาพถ่าย หรือหลักฐานอื่นที่เกี่ยวข้อง ร้านจะตรวจสอบข้อมูลการใช้งาน สภาพเครื่อง และข้อเท็จจริงจากทุกฝ่ายตามที่มีอยู่ เช่น ภาพจากกล้องวงจรปิด (หากมี) ก่อนพิจารณาแนวทางแก้ไขหรือความรับผิดชอบเป็นรายกรณี ทั้งนี้ไม่ตัดสิทธิของลูกค้าหรือร้านตามกฎหมาย</p>
        </section>

        <section className="mt-8 space-y-3">
          <h2 className="text-lg font-semibold">ติดต่อร้านค้า</h2>
          <p>โทรศัพท์ 080-747-4085 หรือ 085-677-1876</p>
          <p>อีเมล: <a href="mailto:Laundry20thb@gmail.com" className="text-blue-600 underline">Laundry20thb@gmail.com</a></p>
          <p>ที่อยู่ ตลาดสวัสดิการมณฑลทหารบกที่ 24 ถนนทหาร อำเภอเมืองอุดรธานี จังหวัดอุดรธานี 41000</p>
        </section>
      </article>
    </main>
  );
}
