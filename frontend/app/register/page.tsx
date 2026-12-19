"use client";

import { useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";

const API_URL = process.env.NEXT_PUBLIC_API_URL;
const inputClassName = "h-[54px] w-full rounded-xl border border-[#E2E7E3] bg-[#FAFBFA] px-4 text-sm text-[#172C46] outline-none transition placeholder:text-slate-400 focus:border-[#78917E] focus:ring-2 focus:ring-[#78917E]/10";
const labelClassName = "mb-2 block text-sm font-medium text-[#34465A]";

export default function RegisterPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    if (password.length < 12) {
      setError("Password must contain at least 12 characters.");
      return;
    }
    if (!API_URL) {
      setError("Registration is temporarily unavailable. Please try again later.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch(`${API_URL}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: fullName.trim(), email: email.trim(), password }),
      });
      const data = await response.json();

      if (!response.ok) {
        const validationErrors = Array.isArray(data.errors) ? data.errors.join(" ") : data.message;
        throw new Error(validationErrors || "Registration failed.");
      }

      setSuccess("Your account has been created successfully!");
      window.setTimeout(() => router.push("/login/customer"), 1500);
    } catch (registrationError) {
      setError(registrationError instanceof Error ? registrationError.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-white lg:grid lg:grid-cols-2">
      <section
        aria-label="Orion Bank customer welcome"
        className="relative hidden min-h-screen flex-col justify-between overflow-hidden bg-[#06132D] bg-cover bg-center bg-[url('/Customer%20Landing%20Page.png')] p-12 text-white lg:flex xl:p-16"
      >
        <Link href="/" aria-label="Orion Bank home" className="relative z-10 inline-flex w-fit">
          <Image src="/orion-logo.png" alt="Orion Bank" width={520} height={220} priority className="h-auto w-64 object-contain" />
        </Link>

        <div className="relative z-10 max-w-lg">
          <p className="mb-5 text-xs font-semibold uppercase tracking-[0.32em] text-[#C5D6F4]">Your banking, your way</p>
          <h1 className="text-5xl font-semibold leading-[1.12] tracking-tight xl:text-6xl">
            Your next
            <br />
            chapter starts
            <br />
            <span className="text-[#B9D1F0]">here.</span>
          </h1>
          <p className="mt-7 max-w-md text-base leading-8 text-slate-200">
            Join Orion Bank and experience a simpler, smarter way to manage your financial journey.
          </p>
          <div className="mt-12 flex items-center gap-4">
            <span aria-hidden="true" className="h-px w-12 bg-[#C5D6F4]" />
            <p className="text-xs tracking-[0.2em] text-slate-300">ORION BANK · SECURE ACCESS</p>
          </div>
        </div>

        <p className="relative z-10 text-xs text-slate-300">© 2026 Orion Bank. All rights reserved.</p>
      </section>

      <section className="flex min-h-screen items-center justify-center bg-white px-6 py-10 sm:px-10 lg:px-12 xl:px-16">
        <div className="w-full max-w-[508px]">
          <Link href="/" aria-label="Orion Bank home" className="mb-8 inline-flex lg:hidden">
            <Image src="/orion-logo.png" alt="Orion Bank" width={440} height={180} className="h-auto w-48 object-contain" />
          </Link>

          <header className="mb-8">
            <p className="text-sm font-medium uppercase text-[#78917E]">Get started</p>
            <h2 className="mt-3 text-[34px] font-semibold tracking-tight text-[#172C46]">Create your account</h2>
            <p className="mt-3 text-sm leading-6 text-slate-500">Join Orion Bank and get started with smarter banking.</p>
          </header>

          <form onSubmit={handleRegister} className="space-y-5">
            <div>
              <label htmlFor="fullName" className={labelClassName}>Full name</label>
              <input id="fullName" name="fullName" type="text" value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Enter your full name" required maxLength={100} autoComplete="name" className={inputClassName} />
            </div>
            <div>
              <label htmlFor="email" className={labelClassName}>Email address</label>
              <input id="email" name="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required autoComplete="email" className={inputClassName} />
            </div>
            <div>
              <label htmlFor="password" className={labelClassName}>Password</label>
              <div className="relative">
                <input id="password" name="password" type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Create a password" required autoComplete="new-password" className={`${inputClassName} pr-20`} />
                <button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-medium text-[#66836E] hover:text-[#34465A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#78917E]">
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
              <p className="mt-2 text-xs leading-5 text-slate-400">At least 12 characters, including uppercase, lowercase, number and special character.</p>
            </div>
            <div>
              <label htmlFor="confirmPassword" className={labelClassName}>Confirm password</label>
              <div className="relative">
                <input id="confirmPassword" name="confirmPassword" type={showConfirmPassword ? "text" : "password"} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Re-enter your password" required autoComplete="new-password" className={`${inputClassName} pr-20`} />
                <button type="button" onClick={() => setShowConfirmPassword((visible) => !visible)} aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"} aria-pressed={showConfirmPassword} className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-medium text-[#66836E] hover:text-[#34465A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#78917E]">
                  {showConfirmPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            {error && <p role="alert" aria-live="polite" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            {success && <p role="status" aria-live="polite" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">{success}</p>}

            <button type="submit" disabled={loading} aria-busy={loading} className="h-[54px] w-full rounded-xl bg-[#172C46] text-sm font-semibold text-white shadow-sm transition hover:bg-[#263F5C] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#78917E]/20 disabled:cursor-not-allowed disabled:opacity-60">
              {loading ? "Creating account..." : "Create account →"}
            </button>
          </form>

          <p className="mt-7 text-center text-sm text-slate-500">
            Already have an account?{" "}
            <Link href="/login/customer" className="font-semibold text-[#315B91] hover:underline">Sign in</Link>
          </p>
          <p className="mt-8 text-center text-xs text-slate-400">Secure banking experience · Orion Bank</p>
        </div>
      </section>
    </main>
  );
}
