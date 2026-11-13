import "./globals.css";
import type { Metadata, Viewport } from "next";
import { FAVICON } from "@/components/logos";

export const metadata: Metadata = {
  title: "Amel's - Painel de Vendas",
  description: "Vendas, pagamentos e confirmações por supervisor e vendedor",
  robots: { index: false, follow: false },
  icons: { icon: FAVICON, apple: FAVICON },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b0b5c",
};

// aplica o tema salvo (claro/escuro) antes de desenhar, para não piscar; sem escolha, segue o sistema
const SCRIPT_TEMA = `try{var t=localStorage.getItem("tema");if(t==="claro"||t==="escuro")document.documentElement.setAttribute("data-tema",t)}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_TEMA }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
