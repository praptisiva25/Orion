import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Orion Bank | Customer Portal",
  description: "Your finances. Your future. A smarter banking experience.",
  icons: {
    icon: "/favicon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
