"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { login } from "@/lib/auth";
type PortalRole = "Customer" | "Admin" | "Officer";
const details: Record<PortalRole, { title: string; description: string; destination: string }> = {
 Customer: { title: "Customer sign in", description: "Access your accounts, applications and banking services.", destination: "/" },
 Admin: { title: "Admin sign in", description: "Manage customers, officers, products and bank operations.", destination: "/admin" },
 Officer: { title: "Officer sign in", description: "Access assigned applications, KYC reviews and support tickets.", destination: "/officer" },
};
export default function RoleLoginForm({ role }: { role: PortalRole }) {
 const [email,setEmail]=useState(""); const [password,setPassword]=useState(""); const [showPassword,setShowPassword]=useState(false); const [loading,setLoading]=useState(false); const [error,setError]=useState("");
 async function handleLogin(event: FormEvent<HTMLFormElement>) {
  event.preventDefault(); setError(""); setLoading(true);
  try {
   const result=await login(email.trim(),password);
   const roles=result.user.roles.map((item)=>item.toLowerCase());
   if(!roles.includes(role.toLowerCase())){
    const actual=result.user.roles[0];
    const actualLabel=actual ? (actual.toLowerCase()==="admin"?"Admin":actual.toLowerCase()==="officer"?"Officer":actual.toLowerCase()==="customer"?"Customer":actual) : "";
    throw new Error(actual ? `This account belongs to the ${actualLabel} portal. Please use the correct sign-in page.` : "Your account does not have an assigned role. Please contact support.");
   }
   if(new Date(result.expiresAt).getTime()<=Date.now()) throw new Error("The server returned an expired login token.");
   sessionStorage.setItem("token", result.token);
   sessionStorage.setItem("user", JSON.stringify(result.user));
   // Start a fresh Next.js document after persisting the token. Client-side
   // navigation can race dashboard effects that immediately call protected APIs.
   window.location.replace(details[role].destination);
  } catch(err) { setError(err instanceof Error?err.message:"Something went wrong."); }
  finally { setLoading(false); }
 }
 if (role === "Customer") {
  return (
   <main className="min-h-screen bg-[#F4F6FA] lg:grid lg:grid-cols-[1.08fr_0.92fr]">
    <section className="relative flex min-h-[300px] flex-col justify-between overflow-hidden bg-[#06132D] bg-cover bg-center bg-blend-multiply bg-[url('/Customer%20Landing%20Page.png')] px-7 py-8 text-white sm:px-12 sm:py-10 lg:min-h-screen lg:px-16 lg:py-12">
     <Link href="/" className="relative z-10 inline-flex w-fit items-center">
      <img src="/orion-logo.png" alt="Orion Bank" className="h-auto w-44 object-contain sm:w-52" />
     </Link>
     <div className="relative z-10 max-w-xl pb-4 pt-14 lg:pb-16">
      <p className="mb-5 text-xs font-semibold uppercase tracking-[0.32em] text-[#C5D6F4]">Your money. Your future.</p>
      <h1 className="max-w-lg text-4xl font-semibold leading-[1.12] tracking-tight sm:text-5xl lg:text-6xl">A smarter way to <span className="text-[#A9C8F5]">bank.</span></h1>
      <p className="mt-6 max-w-md text-sm leading-7 text-slate-200 sm:text-base">A seamless banking experience, designed around you. Manage your money, explore opportunities and stay in control.</p>
      <div className="mt-10 flex items-center gap-3 text-[10px] font-medium tracking-[0.28em] text-slate-300"><span className="h-px w-10 bg-[#A9C8F5]"/> BANKING, REIMAGINED.</div>
     </div>
     <p className="relative z-10 hidden text-xs text-slate-400 lg:block">© 2026 Orion Bank. All rights reserved.</p>
    </section>
    <section className="flex min-h-[calc(100vh-300px)] items-center justify-center px-6 py-12 sm:px-10 lg:min-h-screen lg:px-14">
     <div className="w-full max-w-[430px]">
      <div className="mb-10 lg:mb-14">
       <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[#55749F]">Welcome to Orion</p>
       <h2 className="mt-3 text-3xl font-semibold tracking-tight text-[#0B1B38] sm:text-[38px]">Sign in to your account</h2>
       <p className="mt-3 text-sm leading-6 text-[#718096]">Enter your credentials to access your personal banking dashboard.</p>
      </div>
      <form className="space-y-6" onSubmit={handleLogin}>
       <div>
        <label htmlFor="email" className="mb-2 block text-sm font-semibold text-[#263750]">Email address</label>
        <input id="email" type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com" required autoComplete="username" className="h-[54px] w-full rounded-lg border border-[#DCE3ED] bg-white px-4 text-sm text-[#14243D] outline-none transition placeholder:text-[#A0AABA] focus:border-[#55749F] focus:ring-4 focus:ring-[#55749F]/10"/>
       </div>
       <div>
        <div className="mb-2 flex items-center justify-between"><label htmlFor="password" className="block text-sm font-semibold text-[#263750]">Password</label></div>
        <div className="relative">
         <input id="password" type={showPassword?"text":"password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Enter your password" required autoComplete="current-password" className="h-[54px] w-full rounded-lg border border-[#DCE3ED] bg-white px-4 pr-20 text-sm text-[#14243D] outline-none transition placeholder:text-[#A0AABA] focus:border-[#55749F] focus:ring-4 focus:ring-[#55749F]/10"/>
         <button type="button" onClick={()=>setShowPassword(v=>!v)} className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#55749F] hover:text-[#0B1B38]">{showPassword?"Hide":"Show"}</button>
        </div>
       </div>
       {error&&<div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
       <button type="submit" disabled={loading} className="h-[54px] w-full rounded-lg bg-[#0B1B38] text-sm font-semibold text-white shadow-sm transition hover:bg-[#17345E] disabled:cursor-not-allowed disabled:opacity-60">{loading?"Signing in...":"Sign in"} <span className="ml-1">→</span></button>
      </form>
      <p className="mt-8 text-center text-sm text-[#718096]">Don&apos;t have an account? <Link href="/register" className="font-semibold text-[#315B91] hover:underline">Create an account</Link></p>
      <p className="mt-7 text-center text-xs text-[#9AA5B4]"><Link href="/login" className="hover:text-[#315B91]">← Back to portal selection</Link></p>
      <div className="mt-10 flex items-center justify-center gap-2 text-[11px] text-[#9AA5B4]"><span aria-hidden="true">▣</span> Secure and protected banking</div>
     </div>
    </section>
   </main>
  );
 }
 return <main className="grid min-h-screen bg-white lg:grid-cols-2">
  <section className="relative hidden flex-col justify-between overflow-hidden bg-[#172C46] p-12 text-white lg:flex xl:p-16">
   <Link href="/" className="flex items-center gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-2xl text-[#172C46]">✦</div><div><p className="text-xl font-bold tracking-[0.15em]">ORION</p><p className="text-[10px] tracking-[0.35em] text-slate-400">BANK</p></div></Link>
   <div className="relative z-10 max-w-lg"><div className="mb-8 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/20 bg-white/10 text-3xl">✧</div><h1 className="text-5xl font-semibold leading-tight xl:text-6xl">Banking that<br/>moves with<br/><span className="text-[#B9D1C0]">your future.</span></h1><p className="mt-7 max-w-md text-base leading-8 text-slate-300">Experience a smarter way to manage your finances. Everything you need, thoughtfully brought together.</p><div className="mt-12 flex items-center gap-4"><div className="h-px w-12 bg-[#B9D1C0]"/><p className="text-xs tracking-[0.2em] text-slate-300">BANKING, REIMAGINED.</p></div></div>
   <div className="pointer-events-none absolute -bottom-40 -right-32 h-[500px] w-[500px] rounded-full border border-white/10"/><div className="pointer-events-none absolute -bottom-24 -right-16 h-[350px] w-[350px] rounded-full border border-white/10"/><p className="text-xs text-slate-400">© 2026 Orion Bank. All rights reserved.</p>
  </section>
  <section className="flex min-h-screen items-center justify-center px-6 py-12 sm:px-12"><div className="w-full max-w-md">
   <Link href="/login" className="mb-10 flex items-center gap-3 lg:hidden"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#172C46] text-xl text-white">✦</div><div><p className="font-bold tracking-[0.15em] text-[#172C46]">ORION</p><p className="text-[9px] tracking-[0.3em] text-slate-400">BANK</p></div></Link>
   <p className="text-sm font-medium text-[#78917E]">{role.toUpperCase()} PORTAL</p><h2 className="mt-3 text-3xl font-semibold tracking-tight text-[#172C46]">{details[role].title}</h2><p className="mt-3 text-sm leading-6 text-slate-500">{details[role].description}</p>
   <form className="mt-9 space-y-6" onSubmit={handleLogin}><div><label htmlFor="email" className="mb-2 block text-sm font-medium text-[#34465A]">Email address</label><input id="email" type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com" required autoComplete="username" className="h-12 w-full rounded-xl border border-[#E2E7E3] bg-[#FAFBFA] px-4 text-sm outline-none transition placeholder:text-slate-400 focus:border-[#78917E] focus:ring-2 focus:ring-[#78917E]/10"/></div>
   <div><label htmlFor="password" className="mb-2 block text-sm font-medium text-[#34465A]">Password</label><div className="relative"><input id="password" type={showPassword?"text":"password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Enter your password" required autoComplete="current-password" className="h-12 w-full rounded-xl border border-[#E2E7E3] bg-[#FAFBFA] px-4 pr-20 text-sm outline-none transition placeholder:text-slate-400 focus:border-[#78917E] focus:ring-2 focus:ring-[#78917E]/10"/><button type="button" onClick={()=>setShowPassword(v=>!v)} className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-medium text-[#66836E]">{showPassword?"Hide":"Show"}</button></div></div>
   {error&&<div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}<button type="submit" disabled={loading} className="h-12 w-full rounded-xl bg-[#172C46] text-sm font-semibold text-white shadow-sm transition hover:bg-[#263F5C] disabled:cursor-not-allowed disabled:opacity-60">{loading?"Signing in...":"Sign in →"}</button></form>
   {role==="Customer"?<p className="mt-8 text-center text-sm text-slate-500">Don&apos;t have an account? <Link href="/register" className="font-semibold text-[#66836E] hover:underline">Create a customer account</Link></p>:<p className="mt-8 text-center text-sm text-slate-500">{role==="Officer"?"Officer accounts are created by an administrator.":"Admin access is provisioned by the bank."}</p>}
   <p className="mt-6 text-center text-sm text-slate-500"><Link href="/login" className="font-medium text-[#66836E] hover:underline">← Back to portal selection</Link></p><p className="mt-10 text-center text-xs text-slate-400">Secure banking experience · Orion Bank</p>
  </div></section>
 </main>;
}