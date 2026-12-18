import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Audit Workbench | ISO/IEC 27005",
  description: "Local IT risk assessment, asset dependencies and control review.",
  icons: { icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cpath fill='%237C5CFF' d='M16 1 29 6v9q0 10-13 16Q3 25 3 15V6Z'/%3E%3Cpath d='m9 15 5 5 9-10' fill='none' stroke='white' stroke-width='3'/%3E%3C/svg%3E" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return <html lang="en"><body>{children}</body></html>;
}
