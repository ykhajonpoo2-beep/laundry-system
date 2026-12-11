import "./globals.css";

export const metadata = {
  title: "ซักด่วน 20 | ร้านซักผ้าหยอดเหรียญ",
  description: "บริการซักและอบผ้า ตลาดสวัสดิการมณฑลทหารบกที่ 24 จังหวัดอุดรธานี",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="th">
      <head>
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, maximum-scale=1"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}