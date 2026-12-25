import type { Metadata, Viewport } from "next";
import { Anton, Bebas_Neue, Instrument_Sans, Instrument_Serif, JetBrains_Mono } from "next/font/google";
import { AppShell } from "@/components/shell/AppShell";
import "./globals.css";

const instrument = Instrument_Sans({ variable: "--font-instrument", subsets: ["latin"] });
const instrumentSerif = Instrument_Serif({ variable: "--font-instrument-serif", subsets: ["latin"], weight: "400", style: ["normal", "italic"] });
const jetbrains = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"] });
// Display faces for Thumbnail Studio (SIL Open Font License). Not preloaded: only that page uses them.
const anton = Anton({ variable: "--font-anton", subsets: ["latin"], weight: "400", preload: false });
const bebas = Bebas_Neue({ variable: "--font-bebas", subsets: ["latin"], weight: "400", preload: false });

export const metadata: Metadata = {
  title: { default: "Kiln Studio", template: "%s · Kiln Studio" },
  description: "An all-in-one production studio for YouTube: script, storyboard, generate, edit and publish.",
};

export const viewport: Viewport = {
  themeColor: "#0e0d0c",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${instrument.variable} ${instrumentSerif.variable} ${jetbrains.variable} ${anton.variable} ${bebas.variable} antialiased`}>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
