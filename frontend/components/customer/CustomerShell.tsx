"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { bankingApi, ApiError } from "@/lib/api";
import type { AuthUser } from "@/types/banking";

const navigation = [
  { label: "Overview", href: "/", icon: "◫" },
  { label: "My Profile", href: "/profile", icon: "○" },
  { label: "Banking Products", href: "/products", icon: "▤" },
  { label: "Applications", href: "/applications", icon: "▣" },
  { label: "KYC Documents", href: "/kyc", icon: "◇" },
  { label: "Support", href: "/support", icon: "?" },
  { label: "Notifications", href: "/notifications", icon: "♧" },
];

export default function CustomerShell({
  children,
  title,
  subtitle,
}: {
  children: React.ReactNode;
  title: string;
  subtitle: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function initialize() {
      if (!sessionStorage.getItem("token")) {
        router.replace("/login/customer");
        return;
      }

      try {
        const currentUser = await bankingApi.getCurrentUser();
        const roles = currentUser.roles.map((role) => role.toLowerCase());

        if (!roles.includes("customer")) {
          router.replace(
            roles.includes("admin")
              ? "/admin"
              : roles.includes("officer")
                ? "/officer"
                : "/login",
          );
          return;
        }

        setUser(currentUser);
        const unreadData = await bankingApi.getUnreadCount();
        setUnread(unreadData.unreadCount);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          sessionStorage.removeItem("token");
          sessionStorage.removeItem("user");
          router.replace("/login/customer");
        }
      } finally {
        setLoading(false);
      }
    }

    void initialize();
  }, [router]);

  useEffect(() => {
    async function refreshUnreadCount() {
      try {
        const unreadData = await bankingApi.getUnreadCount();
        setUnread(unreadData.unreadCount);
      } catch {
        // Keep the last known badge count if a refresh is temporarily unavailable.
      }
    }

    window.addEventListener("orion:notifications-updated", refreshUnreadCount);
    return () =>
      window.removeEventListener(
        "orion:notifications-updated",
        refreshUnreadCount,
      );
  }, []);

  function logout() {
    sessionStorage.removeItem("token");
    sessionStorage.removeItem("user");
    router.replace("/login/customer");
  }

  if (loading || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F6F7F5]">
        <p className="text-sm text-[#64748B]">Loading your account...</p>
      </main>
    );
  }

  return (
    <div className="orion-customer min-h-screen bg-[#F5F7FB] md:flex">
      <aside className="flex w-full flex-col bg-[#172C46] text-white md:fixed md:inset-y-0 md:w-56">
        <div className="border-b border-white/10 px-4 py-5">
          <Link
            href="/"
            aria-label="Orion Bank home"
            className="block w-fit"
          >
            <Image
              src="/orion-logo.png"
              alt="Orion Bank"
              width={1920}
              height={768}
              priority
              className="block h-auto w-full max-w-[190px] object-contain mix-blend-screen"
            />
          </Link>
          <p className="mt-3 text-[9px] tracking-[0.2em] text-slate-300">
            BANKING, REIMAGINED.
          </p>
        </div>

        <nav
          aria-label="Customer navigation"
          className="flex gap-1 overflow-x-auto px-2.5 py-3 md:flex-1 md:flex-col"
        >
          {navigation.map((item) => {
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex shrink-0 items-center gap-2.5 rounded-md px-3 py-2 text-[12px] font-normal tracking-[0.005em] transition ${
                  active
                    ? "bg-white font-semibold text-[#172C46]"
                    : "text-slate-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                <span aria-hidden="true">{item.icon}</span>
                <span>{item.label}</span>
                {item.href === "/notifications" && unread > 0 && (
                  <span className="ml-auto rounded-full bg-[#DCE7F4] px-2 py-0.5 text-xs text-[#172C46]">
                    {unread}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="hidden border-t border-white/10 p-4 md:block">
          <p className="truncate text-[13px] font-medium">{user.fullName}</p>
          <p className="mt-1 truncate text-[11px] text-slate-400">
            {user.email}
          </p>
          <button
            type="button"
            onClick={logout}
            className="mt-4 text-xs text-slate-300 hover:text-white"
          >
            Sign out →
          </button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 md:ml-56">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-5 md:px-9">
          <div>
            <h1 className="text-[23px] font-medium tracking-tight text-[#172C46]">
              {title}
            </h1>
            <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
          </div>
          <div className="flex items-center gap-3">
            <div
              aria-hidden="true"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#EAF1F8] font-semibold text-[#294C73]"
            >
              {user.fullName.charAt(0).toUpperCase()}
            </div>
            <div className="hidden sm:block">
              <p className="text-sm font-medium text-[#172C46]">
                {user.fullName}
              </p>
              <p className="text-xs text-slate-500">Customer account</p>
            </div>
            <button
              type="button"
              onClick={logout}
              className="ml-2 text-sm text-slate-500 hover:text-[#172C46] md:hidden"
            >
              Sign out
            </button>
          </div>
        </header>

        <div className="mx-auto max-w-[1600px] p-5 md:px-9 md:py-7">
          {children}
        </div>
      </main>
    </div>
  );
}
