import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Orion Bank | Sign In",
};

export default function LoginLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
