import type { Metadata, Viewport } from "next";
import { banglaFont } from "@/lib/font";
import "./globals.css";

const title = "আম্মুর হাত থেকে পালাও 🩴";
const description =
  "তুমি মোবাইল টিপছিলে, আম্মু দেখে ফেলেছে! উড়ে আসা স্যান্ডেল থেকে কতক্ষণ বাঁচতে পারো? খেলো আর বন্ধুদের চ্যালেঞ্জ দাও!";

const siteUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title,
  description,
  openGraph: { title, description, type: "website", locale: "bn_BD" },
  twitter: { card: "summary_large_image", title, description },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#3b2416",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="bn">
      <body className={banglaFont.className}>{children}</body>
    </html>
  );
}
