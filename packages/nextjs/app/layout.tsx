import "~~//styles/globals.css";
import "@rainbow-me/rainbowkit/styles.css";
import { Metadata } from "next";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "Settlement Protocol",
  description: "Adversarial-Resilient Settlement Protocol Demo",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-theme="dark">
      <body className="min-h-screen bg-base-100">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
