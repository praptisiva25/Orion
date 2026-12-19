import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Orion Bank | Officer Portal",
};

export default function OfficerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
