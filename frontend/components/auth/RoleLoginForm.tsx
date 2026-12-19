"use client";

import { useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { login } from "@/lib/auth";

type PortalRole = "Customer" | "Admin" | "Officer";

type PortalDetails = {
  eyebrow: string;
  title: string;
  description: string;
  destination: string;
};

const portalDetails: Record<PortalRole, PortalDetails> = {
  Customer: {
    eyebrow: "Customer portal",
    title: "Customer sign in",
    description: "Access your accounts, applications and banking services.",
    destination: "/",
  },
  Admin: {
    eyebrow: "Admin portal",
    title: "Admin sign in",
    description: "Manage customers, officers, products and bank operations.",
    destination: "/admin",
  },
  Officer: {
    eyebrow: "Officer portal",
    title: "Officer sign in",
    description: "Access assigned applications, KYC reviews and support tickets.",
    destination: "/officer",
  },
};

const inputClassName =
  "h-[54px] w-full rounded-xl border border-[#E2E7E3] bg-[#FAFBFA] px-4 text-sm text-[#172C46] outline-none transition placeholder:text-slate-400 focus:border-[#78917E] focus:ring-2 focus:ring-[#78917E]/10";

const labelClassName =
  "mb-2 block text-sm font-medium text-[#34465A]";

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

      // Reload the document after storing the token so protected page requests
      // cannot run before the new session is available.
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
    <main className="min-h-screen bg-white lg:grid lg:grid-cols-2">
      {/* Customer brand panel */}
      {isCustomer ? (
        <section
          aria-label="Orion Bank customer welcome"
          className="relative flex min-h-[300px] flex-col justify-between overflow-hidden bg-[#06132D] bg-cover bg-center bg-blend-multiply bg-[url('/Customer%20Landing%20Page.png')] px-7 py-8 text-white sm:px-12 sm:py-10 lg:min-h-screen lg:px-16 lg:py-12"
        >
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
              className="h-auto w-56 object-contain mix-blend-screen sm:w-64 lg:w-72"
            />
          </Link>

          <div className="relative z-10 max-w-xl pb-4 pt-14 lg:pb-16">
            <p className="mb-5 text-xs font-semibold uppercase tracking-[0.32em] text-[#C5D6F4]">
              Your banking, your way
            </p>

            <h1 className="max-w-[620px] text-4xl font-semibold leading-[1.12] tracking-tight sm:text-5xl lg:text-6xl">
              Secure Today.
              <br />
              Confident Tomorrow.
            </h1>

            <p className="mt-6 max-w-md text-sm leading-7 text-slate-200 sm:text-base">
              Manage your accounts, explore products and stay on top of your
              financial goals.
            </p>

            <div className="mt-10 flex items-center gap-3 text-[10px] font-medium tracking-[0.28em] text-slate-300">
              <span
                aria-hidden="true"
                className="h-px w-10 bg-[#C5D6F4]"
              />
              ORION BANK · SECURE ACCESS
            </div>
          </div>

          <p className="relative z-10 hidden text-xs text-slate-200 lg:block">
            © 2026 Orion Bank. All rights reserved.
          </p>
        </section>
      ) : (
        /* Separate staff brand panel for Admin and Officer portals */
        <section
          aria-label="Orion Bank staff welcome"
          className="relative hidden min-h-screen flex-col justify-between overflow-hidden bg-[#172C46] p-12 text-white lg:flex xl:p-16"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-40 -top-40 h-[620px] w-[620px] rounded-full border border-white/10"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-48 -right-20 h-[560px] w-[560px] rounded-full border border-[#B9D1C0]/20"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#203B59]/70 via-transparent to-[#0D1B2D]/60"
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
              className="h-auto w-56 object-contain mix-blend-screen xl:w-64"
            />
          </Link>

          <div className="relative z-10 max-w-lg pb-8">
            <p className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-[#B9D1C0]">
              {role === "Admin"
                ? "Administration workspace"
                : "Officer workspace"}
            </p>

            <h1 className="text-5xl font-semibold leading-tight tracking-tight xl:text-6xl">
              {role === "Admin" ? (
                <>
                  Banking
                  <br />
                  leadership.
                  <br />
                  <span className="text-[#B9D1C0]">Clear oversight.</span>
                </>
              ) : (
                <>
                  Every review
                  <br />
                  matters.
                  <br />
                  <span className="text-[#B9D1C0]">Every customer counts.</span>
                </>
              )}
            </h1>

            <p className="mt-7 max-w-md text-base leading-8 text-slate-300">
              {role === "Admin"
                ? "A secure workspace to oversee banking operations, teams and customer services."
                : "A focused workspace for application reviews, KYC verification and customer support."}
            </p>

            <div className="mt-12 flex items-center gap-4">
              <span
                aria-hidden="true"
                className="h-px w-12 bg-[#B9D1C0]"
              />
              <p className="text-xs tracking-[0.2em] text-slate-300">
                ORION BANK · STAFF ACCESS
              </p>
            </div>
          </div>

          <p className="relative z-10 text-xs text-slate-400">
            © 2026 Orion Bank. All rights reserved.
          </p>
        </section>
      )}

      {/* Shared right-side sign-in panel. Keep dimensions and visual treatment
          identical across Customer, Admin and Officer portals. */}
      <section className="flex min-h-[calc(100vh-300px)] items-center justify-center bg-white px-6 py-12 sm:px-10 lg:min-h-screen lg:px-12 xl:px-16">
        <div className="w-full max-w-[508px]">
          <header className="mb-10">
            <p className="text-sm font-medium uppercase text-[#78917E]">
              {portal.eyebrow}
            </p>

            <h2 className="mt-3 text-[34px] font-semibold tracking-tight text-[#172C46]">
              {portal.title}
            </h2>

            <p className="mt-3 text-sm leading-6 text-slate-500">
              {portal.description}
            </p>
          </header>

          <form className="space-y-7" onSubmit={handleLogin}>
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
                className={inputClassName}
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
                  className={`${inputClassName} pr-20`}
                />

                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-medium text-[#66836E] transition hover:text-[#34465A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#78917E] focus-visible:ring-offset-2"
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            {error && (
              <p
                role="alert"
                aria-live="polite"
                className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              aria-busy={loading}
              className="h-[54px] w-full rounded-xl bg-[#172C46] text-sm font-semibold text-white shadow-sm transition hover:bg-[#263F5C] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#78917E]/20 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? "Signing in..." : "Sign in →"}
            </button>
          </form>

          {isCustomer ? (
            <p className="mt-8 text-center text-sm text-slate-500">
              Don&apos;t have an account?{" "}
              <Link
                href="/register"
                className="font-semibold text-[#315B91] hover:underline"
              >
                Create a customer account
              </Link>
            </p>
          ) : (
            <p className="mt-8 text-center text-sm text-slate-500">
              {role === "Officer"
                ? "Officer accounts are created by an administrator."
                : "Admin access is provisioned by the bank."}
            </p>
          )}

          <p className="mt-7 text-center text-sm text-slate-500">
            <Link
              href="/login"
              className="font-medium text-[#66836E] hover:underline"
            >
              ← Back to portal selection
            </Link>
          </p>

          <p className="mt-10 text-center text-xs text-slate-400">
            Secure banking experience · Orion Bank
          </p>
        </div>
      </section>
    </main>
  );
}
