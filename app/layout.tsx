import "./globals.css";
import type { Metadata, Viewport } from "next";
import { FAVICON } from "@/components/logos";

export const metadata: Metadata = {
  title: "Amel's Conceito · Painel de Vendas",
  description: "Vendas, pagamentos e confirmações por supervisor e vendedor",
  robots: { index: false, follow: false },
  icons: { icon: FAVICON, apple: FAVICON },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b0b5c",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
