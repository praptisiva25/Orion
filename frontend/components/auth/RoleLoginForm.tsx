"use client";

import { useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { login } from "@/lib/auth";

type PortalRole = "Customer" | "Admin" | "Officer";

type PortalDetails = {
  title: string;
  description: string;
  destination: string;
  eyebrow: string;
};

const portalDetails: Record<PortalRole, PortalDetails> = {
  Customer: {
    eyebrow: "Customer portal",
    title: "Customer sign in",
    description: "Access your accounts, applications and banking services.",
    destination: "/",
  },
  Admin: {
    eyebrow: "Administrator access",
    title: "Admin sign in",
    description: "Manage customers, officers, products and bank operations.",
    destination: "/admin",
  },
  Officer: {
    eyebrow: "Banking operations",
    title: "Officer sign in",
    description: "Review assigned applications, KYC documents and customer support requests.",
    destination: "/officer",
  },
};

const fieldClassName =
  "h-[54px] w-full rounded-lg border border-[#DCE3ED] bg-white px-4 text-sm text-[#172C46] outline-none transition placeholder:text-[#9AA6B5] hover:border-[#B8C5D5] focus:border-[#55749F] focus:ring-4 focus:ring-[#55749F]/10";

const labelClassName =
  "mb-2 block text-sm font-semibold text-[#263750]";

export default function RoleLoginForm({ role }: { role: PortalRole }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const portal = portalDetails[role];
  const isCustomer = role === "Customer";

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      const result = await login(email.trim(), password);
      const roles = result.user.roles.map((item) => item.toLowerCase());

      if (!roles.includes(role.toLowerCase())) {
        const actualRole = result.user.roles[0];
        const actualRoleLabel = actualRole
          ? actualRole.toLowerCase() === "admin"
            ? "Admin"
            : actualRole.toLowerCase() === "officer"
              ? "Officer"
              : actualRole.toLowerCase() === "customer"
                ? "Customer"
                : actualRole
          : "";

        throw new Error(
          actualRole
            ? `This account belongs to the ${actualRoleLabel} portal. Please use the correct sign-in page.`
            : "Your account does not have an assigned role. Please contact support.",
        );
      }

      if (new Date(result.expiresAt).getTime() <= Date.now()) {
        throw new Error("The server returned an expired login token.");
      }

      sessionStorage.setItem("token", result.token);
      sessionStorage.setItem("user", JSON.stringify(result.user));

      // A full document navigation ensures protected dashboard requests see the saved token.
      window.location.replace(portal.destination);
    } catch (loginError) {
      setError(
        loginError instanceof Error
          ? loginError.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#F5F7FB] lg:grid lg:grid-cols-2">
      {/* Brand panel: customer and staff portals have distinct visual identities. */}
      {isCustomer ? (
        <section
          aria-label="Orion Bank customer welcome"
          className="relative isolate flex min-h-[520px] flex-col justify-between overflow-hidden bg-[#06132D] px-7 py-9 text-white sm:px-12 sm:py-12 lg:min-h-screen lg:px-16 lg:py-14"
        >
          <Image
            src="/Customer%20Landing%20Page.png"
            alt=""
            fill
            priority
            sizes="(max-width: 1023px) 100vw, 50vw"
            className="z-[-2] object-cover object-center"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-[#06132D]/10"
          />

          <Link
            href="/"
            aria-label="Orion Bank home"
            className="relative z-10 mt-5 inline-flex w-fit items-center sm:mt-7 lg:mt-9"
          >
            <Image
              src="/orion-logo.png"
              alt="Orion Bank"
              width={520}
              height={220}
              priority
              className="h-auto w-56 object-contain sm:w-64 lg:w-72"
            />
          </Link>

          <div className="relative z-10 max-w-xl pb-5 pt-16 lg:pb-14">
            <p className="mb-5 text-xs font-semibold uppercase tracking-[0.32em] text-[#C5D6F4]">
              Your banking, your way
            </p>

            <h1 className="max-w-[620px] text-4xl font-semibold leading-[1.12] tracking-tight sm:text-5xl lg:text-[56px]">
              Secure Today.
              <br />
              Confident Tomorrow.
            </h1>

            <p className="mt-6 max-w-lg text-sm leading-7 text-slate-200 sm:text-base">
              Manage your accounts, explore products and stay on top of your
              financial goals.
            </p>

            <div className="mt-10 flex items-center gap-3 text-[10px] font-semibold tracking-[0.28em] text-slate-300">
              <span aria-hidden="true" className="h-px w-10 bg-[#C5D6F4]" />
              ORION BANK · SECURE ACCESS
            </div>
          </div>

          <p className="relative z-10 hidden text-xs text-white/80 lg:block">
            © 2026 Orion Bank. All rights reserved.
          </p>
        </section>
      ) : (
        <section
          aria-label="Orion Bank staff welcome"
          className="relative isolate hidden min-h-screen flex-col justify-between overflow-hidden bg-[#101F35] px-12 py-12 text-white lg:flex xl:px-16 xl:py-14"
        >
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_15%_15%,rgba(65,104,135,0.42),transparent_42%),linear-gradient(145deg,#142B46_0%,#0C192D_58%,#101F35_100%)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-36 top-1/4 h-[520px] w-[520px] rounded-full border border-white/10"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-20 top-[32%] h-[360px] w-[360px] rounded-full border border-[#9CC3B0]/20"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 h-1/3 w-full bg-gradient-to-t from-[#080F1C]/50 to-transparent"
          />

          <Link
            href="/"
            aria-label="Orion Bank home"
            className="relative z-10 inline-flex w-fit items-center"
          >
            <Image
              src="/orion-logo.png"
              alt="Orion Bank"
              width={520}
              height={220}
              priority
              className="h-auto w-56 object-contain xl:w-64"
            />
          </Link>

          <div className="relative z-10 max-w-xl pb-10">
            <p className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-[#A9C9B8]">
              {role === "Admin" ? "Administration workspace" : "Officer workspace"}
            </p>

            <h1 className="text-4xl font-semibold leading-[1.12] tracking-tight sm:text-5xl xl:text-[58px]">
              {role === "Admin" ? (
                <>
                  Lead with
                  <br />
                  clarity.
                  <br />
                  <span className="text-[#A9C9B8]">Operate with confidence.</span>
                </>
              ) : (
                <>
                  Every review
                  <br />
                  matters.
                  <br />
                  <span className="text-[#A9C9B8]">Every customer counts.</span>
                </>
              )}
            </h1>

            <p className="mt-6 max-w-md text-sm leading-7 text-slate-300 sm:text-base">
              {role === "Admin"
                ? "A secure workspace for overseeing banking operations, teams and customer services."
                : "A focused workspace for application reviews, KYC verification and customer support."}
            </p>

            <div className="mt-10 flex items-center gap-3 text-[10px] font-semibold tracking-[0.28em] text-slate-300">
              <span aria-hidden="true" className="h-px w-10 bg-[#A9C9B8]" />
              ORION BANK · STAFF ACCESS
            </div>
          </div>

          <p className="relative z-10 text-xs text-slate-400">
            © 2026 Orion Bank. All rights reserved.
          </p>
        </section>
      )}

      {/* Shared authentication panel: consistent typography and field dimensions for every role. */}
      <section className="flex min-h-[calc(100vh-520px)] items-center justify-center px-6 py-12 sm:px-10 lg:min-h-screen lg:px-14 xl:px-16">
        <div className="w-full max-w-[430px]">
          {/* Mobile staff branding */}
          {!isCustomer && (
            <Link
              href="/login"
              aria-label="Orion Bank home"
              className="mb-10 inline-flex w-fit items-center lg:hidden"
            >
              <Image
                src="/orion-logo.png"
                alt="Orion Bank"
                width={440}
                height={180}
                priority
                className="h-auto w-52 object-contain"
              />
            </Link>
          )}

          <header className="mb-10 lg:mb-12">
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[#55749F]">
              {portal.eyebrow}
            </p>

            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-[#10213B] sm:text-[38px]">
              {portal.title}
            </h2>

            <p className="mt-3 text-sm leading-6 text-[#718096]">
              {portal.description}
            </p>
          </header>

          <form className="space-y-6" onSubmit={handleLogin}>
            <div>
              <label htmlFor="email" className={labelClassName}>
                Email address
              </label>
              <input
                id="email"
                name="email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                required
                autoComplete="username"
                className={fieldClassName}
              />
            </div>

            <div>
              <label htmlFor="password" className={labelClassName}>
                Password
              </label>

              <div className="relative">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Enter your password"
                  required
                  autoComplete="current-password"
                  className={`${fieldClassName} pr-20`}
                />

                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#55749F] transition hover:text-[#10213B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#55749F] focus-visible:ring-offset-2"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            {error && (
              <p
                id="login-error"
                role="alert"
                aria-live="polite"
                className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              aria-busy={loading}
              className="flex h-[54px] w-full items-center justify-center rounded-lg bg-[#0B1B38] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#17345E] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#55749F]/25 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? "Signing in..." : "Sign in"}
              {!loading && <span aria-hidden="true" className="ml-2">→</span>}
            </button>
          </form>

          {isCustomer ? (
            <p className="mt-8 text-center text-sm text-[#718096]">
              Don&apos;t have an account?{" "}
              <Link
                href="/register"
                className="font-semibold text-[#315B91] hover:underline"
              >
                Create a customer account
              </Link>
            </p>
          ) : (
            <p className="mt-8 text-center text-sm text-[#718096]">
              {role === "Officer"
                ? "Officer accounts are created by an administrator."
                : "Admin access is provisioned by the bank."}
            </p>
          )}

          <p className="mt-7 text-center text-sm text-[#536574]">
            <Link href="/login" className="transition hover:text-[#315B91]">
              ← Back to portal selection
            </Link>
          </p>

          <p className="mt-10 text-center text-[11px] text-[#8A96A6]">
            Secure banking experience · Orion Bank
          </p>
        </div>
      </section>
    </main>
  );
}
