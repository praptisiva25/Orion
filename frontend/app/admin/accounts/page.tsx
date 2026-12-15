"use client";

import { useState } from "react";
import Link from "next/link";
import { bankingApi } from "@/lib/api";

const departments = ["Cards & Payments", "Accounts & Transfers", "Loans & Credit", "Digital Banking", "KYC & Profile", "General Support"];
const inputClass = "mt-1 block h-11 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm text-[#172C46] outline-none transition focus:border-[#6B8E80] focus:ring-2 focus:ring-[#E7EFEB]";

export default function AccountsPage() {
  const [officer, setOfficer] = useState({ fullName: "", email: "", password: "" });
  const [admin, setAdmin] = useState({ fullName: "", email: "", password: "" });
  const [selectedDepartments, setSelectedDepartments] = useState<string[]>(["General Support"]);
  const [showOfficerPassword, setShowOfficerPassword] = useState(false);
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function createOfficer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true); setError(""); setNotice("");
    try {
      const result = await bankingApi.createAdminOfficer({ ...officer, fullName: officer.fullName.trim(), email: officer.email.trim(), departments: selectedDepartments });
      setNotice(`${result.fullName} was created as an officer.`);
      setOfficer({ fullName: "", email: "", password: "" });
      setSelectedDepartments(["General Support"]);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to create officer account."); }
    finally { setSaving(false); }
  }

  async function createAdmin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true); setError(""); setNotice("");
    try {
      const result = await bankingApi.createAdminProfile({ ...admin, fullName: admin.fullName.trim(), email: admin.email.trim() });
      setNotice(`${result.fullName} was created as an administrator.`);
      setAdmin({ fullName: "", email: "", password: "" });
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to create administrator account."); }
    finally { setSaving(false); }
  }

  return <div className="space-y-7">
    <header>
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#78917E]">People & access</p>
      <h1 className="mt-2 text-3xl font-semibold text-[#172C46]">Account management</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">Create staff accounts and manage administrators and officers from one place.</p>
    </header>

    {error && <p role="alert" className="rounded-lg border border-red-100 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="rounded-lg border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

    <section className="grid gap-4 lg:grid-cols-2">
      <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div><p className="text-xs font-semibold uppercase tracking-wide text-[#78917E]">Staff directory</p><h2 className="mt-1 text-xl font-semibold text-[#172C46]">Officers</h2><p className="mt-2 text-sm leading-5 text-slate-500">Search officers, filter by department and status, and manage department access.</p></div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">Staff</span>
        </div>
        <Link href="/admin/accounts/officers" className="mt-5 inline-flex rounded-lg bg-[#172C46] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#244260]">View all officers</Link>
      </article>
      <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div><p className="text-xs font-semibold uppercase tracking-wide text-[#78917E]">Administration</p><h2 className="mt-1 text-xl font-semibold text-[#172C46]">Admins</h2><p className="mt-2 text-sm leading-5 text-slate-500">View administrator accounts, search by name or email, and review account status.</p></div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">Privileged</span>
        </div>
        <Link href="/admin/accounts/admins" className="mt-5 inline-flex rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-[#172C46] hover:bg-slate-50">View all admins</Link>
      </article>
    </section>

    <section className="grid items-start gap-5 xl:grid-cols-2">
      <details className="group rounded-2xl border border-slate-200 bg-white shadow-sm">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-5 sm:p-6">
          <span><span className="block text-lg font-semibold text-[#172C46]">Create officer account</span><span className="mt-1 block text-sm text-slate-500">Add an officer and assign one or more departments.</span></span>
          <span className="rounded-full bg-[#F0F5F1] px-3 py-1.5 text-xs font-semibold text-[#456B58] group-open:rotate-45">+</span>
        </summary>
        <form onSubmit={createOfficer} className="grid gap-4 border-t border-slate-100 p-5 sm:p-6">
          <label className="block min-w-0 text-sm font-medium text-slate-600">Full name<input required minLength={2} maxLength={100} value={officer.fullName} onChange={event => setOfficer({...officer,fullName:event.target.value})} className={inputClass}/></label>
          <label className="block min-w-0 text-sm font-medium text-slate-600">Email address<input required type="email" maxLength={256} value={officer.email} onChange={event => setOfficer({...officer,email:event.target.value})} className={inputClass}/></label>
          <label className="block min-w-0 text-sm font-medium text-slate-600">Temporary password<span className="relative mt-1 block"><input required minLength={12} autoComplete="new-password" type={showOfficerPassword ? "text" : "password"} value={officer.password} onChange={event => setOfficer({...officer,password:event.target.value})} className={inputClass + " pr-20"}/><button type="button" onClick={() => setShowOfficerPassword(value=>!value)} className="absolute inset-y-0 right-3 text-xs font-semibold text-[#456B58]">{showOfficerPassword ? "Hide" : "Show"}</button></span><span className="mt-1.5 block text-xs font-normal text-slate-400">At least 12 characters, including uppercase, lowercase, a number and a symbol.</span></label>
          <fieldset className="rounded-xl border border-slate-200 p-4"><legend className="px-1 text-sm font-semibold text-slate-600">Departments</legend><div className="grid gap-3 sm:grid-cols-2">{departments.map(department=><label key={department} className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={selectedDepartments.includes(department)} onChange={event=>setSelectedDepartments(current=>event.target.checked?[...current,department]:current.filter(item=>item!==department))}/>{department}</label>)}</div></fieldset>
          <button disabled={saving || selectedDepartments.length===0} className="h-11 rounded-lg bg-[#172C46] px-5 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Creating..." : "Create officer"}</button>
        </form>
      </details>

      <details className="group rounded-2xl border border-slate-200 bg-white shadow-sm">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-5 sm:p-6">
          <span><span className="block text-lg font-semibold text-[#172C46]">Create admin account</span><span className="mt-1 block text-sm text-slate-500">Only existing admins can create another admin.</span></span>
          <span className="rounded-full bg-[#F0F5F1] px-3 py-1.5 text-xs font-semibold text-[#456B58] group-open:rotate-45">+</span>
        </summary>
        <form onSubmit={createAdmin} className="grid gap-4 border-t border-slate-100 p-5 sm:p-6">
          <label className="block min-w-0 text-sm font-medium text-slate-600">Full name<input required minLength={2} maxLength={100} value={admin.fullName} onChange={event => setAdmin({...admin,fullName:event.target.value})} className={inputClass}/></label>
          <label className="block min-w-0 text-sm font-medium text-slate-600">Email address<input required type="email" maxLength={256} value={admin.email} onChange={event => setAdmin({...admin,email:event.target.value})} className={inputClass}/></label>
          <label className="block min-w-0 text-sm font-medium text-slate-600">Temporary password<span className="relative mt-1 block"><input required minLength={12} autoComplete="new-password" type={showAdminPassword ? "text" : "password"} value={admin.password} onChange={event => setAdmin({...admin,password:event.target.value})} className={inputClass + " pr-20"}/><button type="button" onClick={() => setShowAdminPassword(value=>!value)} className="absolute inset-y-0 right-3 text-xs font-semibold text-[#456B58]">{showAdminPassword ? "Hide" : "Show"}</button></span><span className="mt-1.5 block text-xs font-normal text-slate-400">At least 12 characters, including uppercase, lowercase, a number and a symbol.</span></label>
          <button disabled={saving} className="h-11 rounded-lg bg-[#456B58] px-5 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Creating..." : "Create admin"}</button>
        </form>
      </details>
    </section>
  </div>;
}