"use client";

import { useEffect, useState } from "react";
import { bankingApi } from "@/lib/api";
import type { AdminOfficer } from "@/types/banking";
import { useAdminAuth } from "@/components/admin/AdminAuthContext";

export default function AdminOfficersPage() {
  const [officers, setOfficers] = useState<AdminOfficer[]>([]);
  const [filter, setFilter] = useState("All");
  const [departmentFilter, setDepartmentFilter] = useState("All");
  const [form, setForm] = useState({ fullName: "", email: "", password: "" });
  const [adminForm, setAdminForm] = useState({ fullName: "", email: "", password: "" });
  const [selectedDepartments, setSelectedDepartments] = useState<string[]>(["General Support"]);
  const [departmentDrafts, setDepartmentDrafts] = useState<Record<number, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const authorized = useAdminAuth();

  async function load() { setOfficers(await bankingApi.getAdminOfficers()); }
  useEffect(() => {
  if (!authorized) return;

  let active = true;

  bankingApi.getAdminOfficers()
    .then((items) => {
      if (active) setOfficers(items);
    })
    .catch((err) => {
      if (active) {
        setError(err.message || "Unable to load Officers.");
      }
    })
    .finally(() => {
      if (active) setLoading(false);
    });

  return () => {
    active = false;
  };
}, [authorized]);

  async function createOfficer(event: React.FormEvent) {
    event.preventDefault(); setError(""); setMessage("");
    if (form.fullName.trim().length < 2 || form.password.length < 12) {
      setError("Enter the Officer’s name and a password of at least 12 characters."); return;
    }
    setSaving(true);
    try {
      const result = await bankingApi.createAdminOfficer({ ...form, fullName: form.fullName.trim(), email: form.email.trim(), departments: selectedDepartments });
      setMessage(`${result.fullName} was created as an Officer.`);
      setForm({ fullName: "", email: "", password: "" });
      setSelectedDepartments(["General Support"]);
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to create Officer."); }
    finally { setSaving(false); }
  }

  async function createAdmin(event: React.FormEvent) {
    event.preventDefault(); setError(""); setMessage("");
    if (adminForm.fullName.trim().length < 2 || adminForm.password.length < 12) { setError("Enter an administrator name and a password of at least 12 characters."); return; }
    setSaving(true);
    try {
      const result = await bankingApi.createAdminProfile({ ...adminForm, fullName: adminForm.fullName.trim(), email: adminForm.email.trim() });
      setMessage(`${result.fullName} was created as an Admin.`);
      setAdminForm({ fullName: "", email: "", password: "" });
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to create administrator."); }
    finally { setSaving(false); }
  }

  async function saveDepartments(officer: AdminOfficer) {
    const departments = departmentDrafts[officer.id] ?? officer.departments;
    setError(""); setMessage("");
    try { await bankingApi.updateAdminOfficerDepartments(officer.id, departments); setMessage(`Departments updated for ${officer.fullName}.`); setDepartmentDrafts((current) => { const next = { ...current }; delete next[officer.id]; return next; }); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : "Unable to update departments."); }
  }

  async function toggle(officer: AdminOfficer) {
    setError(""); setMessage("");
    try {
      await bankingApi.setAdminOfficerStatus(officer.id, !officer.isActive);
      setMessage(`${officer.fullName} was ${officer.isActive ? "deactivated" : "activated"}.`);
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to update Officer."); }
  }

  const visible = officers.filter((officer) =>
    (filter === "All" || (filter === "Active" ? officer.isActive : !officer.isActive)) &&
    (departmentFilter === "All" || officer.departments.includes(departmentFilter))
  );
  const field = "mt-1 h-9 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm outline-none focus:border-[#6B8E80]";
  const departments = ["Cards & Payments", "Accounts & Transfers", "Loans & Credit", "Digital Banking", "KYC & Profile", "General Support"];

  return <div><div className="mb-7"><h1 className="text-3xl font-semibold text-[#172C46]">Officer Management</h1><p className="mt-2 text-sm text-slate-500">Create staff accounts and manage their access.</p></div>
    {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}{message && <p role="status" className="mb-4 rounded-lg bg-green-50 p-3 text-sm text-green-700">{message}</p>}
    <form onSubmit={createOfficer} className="mb-6 grid w-full items-end gap-x-5 gap-y-4 rounded-xl border border-slate-200/80 bg-white p-5 shadow-sm sm:grid-cols-2 xl:grid-cols-3">
      <label className="text-sm text-slate-600">Full name<input required maxLength={100} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className={field} /></label>
      <label className="text-sm text-slate-600">Email<input required type="email" maxLength={256} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={field} /></label>
      <label className="text-sm text-slate-600">Temporary password<input required type="password" minLength={12} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={field} /><span className="mt-1 block text-xs text-slate-400">At least 12 characters with upper/lowercase, number and symbol.</span></label>
      <fieldset className="w-full rounded-lg border border-slate-200 p-3.5 xl:col-span-2"><legend className="px-1 text-sm font-medium text-slate-600">Departments</legend><div className="grid gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">{departments.map((department) => <label key={department} className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={selectedDepartments.includes(department)} onChange={(e) => setSelectedDepartments((current) => e.target.checked ? [...current, department] : current.filter((item) => item !== department))} />{department}</label>)}</div></fieldset>
      <div className="flex items-end justify-start xl:justify-end"><button disabled={saving || selectedDepartments.length === 0} className="h-10 min-w-40 rounded-lg bg-[#172C46] px-5 text-sm font-semibold text-white transition hover:bg-[#244260] disabled:opacity-50">{saving ? "Creating..." : "Create Officer"}</button></div>
    </form>
    <form onSubmit={createAdmin} className="mb-6 grid items-end gap-4 rounded-xl border border-slate-200/80 bg-white p-5 shadow-sm sm:grid-cols-2 xl:grid-cols-4"><div className="sm:col-span-2 xl:col-span-4"><h2 className="font-semibold text-[#172C46]">Create administrator profile</h2><p className="mt-1 text-xs text-slate-500">Only existing administrators can create another Admin account.</p></div><label className="text-sm text-slate-600">Full name<input required maxLength={100} value={adminForm.fullName} onChange={(e) => setAdminForm({ ...adminForm, fullName: e.target.value })} className={field} /></label><label className="text-sm text-slate-600">Email<input required type="email" maxLength={256} value={adminForm.email} onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })} className={field} /></label><label className="text-sm text-slate-600">Temporary password<input required type="password" minLength={12} autoComplete="new-password" value={adminForm.password} onChange={(e) => setAdminForm({ ...adminForm, password: e.target.value })} className={field} /><span className="mt-1 block text-xs text-slate-400">At least 12 characters with upper/lowercase, number and symbol.</span></label><button disabled={saving} className="h-10 rounded-lg bg-[#456B58] px-5 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Creating..." : "Create Admin"}</button></form>
    <section className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-[#FBFCFB] px-5 py-4"><div><h2 className="font-semibold text-[#172C46]">Officers</h2><p className="mt-1 text-sm text-slate-500">{visible.length} account(s)</p></div><div className="flex flex-wrap items-center gap-2"><select aria-label="Filter by department" value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)} className="h-10 w-56 rounded-lg border border-slate-200 bg-white px-3 text-sm"><option value="All">All departments</option>{departments.map((department) => <option key={department} value={department}>{department}</option>)}</select><select aria-label="Filter by status" value={filter} onChange={(e) => setFilter(e.target.value)} className="h-10 w-36 rounded-lg border border-slate-200 bg-white px-3 text-sm"><option>All</option><option>Active</option><option>Inactive</option></select></div></div>
      {loading ? <p className="p-8 text-sm text-slate-500">Loading Officers...</p> : !visible.length ? <p className="p-8 text-center text-sm text-slate-500">No Officers match these filters.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead className="bg-[#F8F9F7] text-xs uppercase text-slate-500"><tr><th className="px-5 py-4">Officer</th><th className="px-5 py-4">Departments</th><th className="px-5 py-4">Created</th><th className="px-5 py-4">Status</th><th className="px-5 py-4">Action</th></tr></thead><tbody>{visible.map((officer) => <tr key={officer.id} className="border-t border-slate-100"><td className="px-5 py-4"><p className="font-medium text-[#172C46]">{officer.fullName}</p><p className="mt-1 text-xs text-slate-500">{officer.email}</p></td><td className="px-5 py-4"><div className="flex flex-wrap gap-1">{officer.departments.map((department) => <span key={department} className="rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-600">{department}</span>)}</div><details className="mt-2"><summary className="cursor-pointer text-xs font-medium text-[#456B58]">Edit departments</summary><div className="mt-2 space-y-2">{departments.map((department) => <label key={department} className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={(departmentDrafts[officer.id] ?? officer.departments).includes(department)} onChange={(e) => setDepartmentDrafts((current) => { const selected = current[officer.id] ?? officer.departments; return { ...current, [officer.id]: e.target.checked ? [...selected, department] : selected.filter((item) => item !== department) }; })} />{department}</label>)}<button type="button" disabled={!(departmentDrafts[officer.id]?.length)} onClick={() => saveDepartments(officer)} className="rounded bg-[#172C46] px-3 py-1.5 text-xs text-white disabled:opacity-40">Save departments</button></div></details></td><td className="px-5 py-4 text-slate-500">{new Date(officer.createdAt).toLocaleDateString("en-IN")}</td><td className="px-5 py-4"><span className={`rounded-full px-3 py-1 text-xs ${officer.isActive ? "bg-green-50 text-green-700" : "bg-slate-100 text-slate-600"}`}>{officer.isActive ? "Active" : "Deactivated"}</span></td><td className="px-5 py-4"><button onClick={() => toggle(officer)} className="text-sm font-medium text-[#456B58] hover:underline">{officer.isActive ? "Deactivate" : "Activate"}</button></td></tr>)}</tbody></table></div>}
    </section>
  </div>;
}
