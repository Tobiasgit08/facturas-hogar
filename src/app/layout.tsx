import type { Metadata, Viewport } from "next";
import { SwRegister } from "@/components/pwa/SwRegister";
import "./globals.css";

export const metadata: Metadata = {
  title: "Facturas Hogar",
  description:
    "Control mensual automático de facturas de servicios del hogar desde Gmail.",
  applicationName: "Facturas Hogar",
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#0f766e",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es-AR">
      <body className="min-h-dvh bg-slate-50 text-slate-900 antialiased">
        <SwRegister />
        <div className="mx-auto min-h-dvh w-full max-w-md bg-slate-50">
          {children}
        </div>
      </body>
    </html>
  );
}
