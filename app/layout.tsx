import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Schibsted_Grotesk } from "next/font/google";
import "./globals.css";

const display = Bricolage_Grotesque({
  variable: "--font-display",
  subsets: ["latin"],
});

const ui = Schibsted_Grotesk({
  variable: "--font-ui",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "AliOS", template: "%s · AliOS" },
  description: "Leads, clients and work in one place.",
  robots: { index: false, follow: false },
  // Installed on iOS: full screen with the status bar over the page (the top bar pads for it).
  appleWebApp: { capable: true, title: "AliOS", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  // Draw under the phone's system bars (pages pad by env(safe-area-inset-*)), and
  // let the keyboard shrink the page so it never covers a focused field.
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f3fd" },
    { media: "(prefers-color-scheme: dark)", color: "#0f0e1a" },
  ],
};

// Applies the saved theme (and the phone's status bar colour) and sidebar width before first paint
// (see components/theme-toggle.tsx and lib/hooks/use-sidebar.ts). Plan starts
// with the icon rail on laptop-sized windows (components/plan/compact-sidebar.tsx).
const themeScript = `(function(){try{var h=document.documentElement,t=localStorage.getItem("alios-theme");if(t==="light"||t==="dark"){h.setAttribute("data-theme",t);document.addEventListener("DOMContentLoaded",function(){document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.content=t==="dark"?"#0f0e1a":"#f5f3fd"})})}if(localStorage.getItem("alios-sidebar")==="rail"||(location.pathname.indexOf("/plan")===0&&innerWidth<1536&&localStorage.getItem("alios-sidebar-plan")!=="expanded"))h.setAttribute("data-sidebar","rail")}catch(e){}})()`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${display.variable} ${ui.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
