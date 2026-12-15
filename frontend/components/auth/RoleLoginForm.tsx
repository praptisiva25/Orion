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