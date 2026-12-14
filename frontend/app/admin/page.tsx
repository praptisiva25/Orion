"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { bankingApi } from "@/lib/api";
import type { AdminActivity, AdminDashboard } from "@/types/banking";
import { useAdminAuth } from "@/components/admin/AdminAuthContext";

function ActivitySection({ title, items, href, loading }: { title: string; items: AdminActivity[]; href: string; loading: boolean }) {
  return <section className="rounded-xl border border-slate-100 bg-white p-5 shadow-sm"><div className="flex items-center justify-between gap-3"><h2 className="font-semibold text-[#172C46]">{title}</h2><Link href={href} className="text-xs font-medium text-[#456B58] hover:underline">View all</Link></div>
    {loading ? <p className="mt-5 text-sm text-slate-500">Loading...</p> : !items.length ? <p className="mt-5 text-sm text-slate-500">No recent records.</p> : <div className="mt-4 divide-y divide-slate-100">{items.map((item, index) => <div key={`${item.type}-${index}`} className="py-3 first:pt-0 last:pb-0"><p className="text-sm text-[#25354A]">{item.description}</p><div className="mt-1 flex justify-between gap-3 text-xs text-slate-400"><span>{item.status}</span><time>{new Date(item.timestamp).toLocaleString("en-IN")}</time></div></div>)}</div>}
  </section>;
}

export default function AdminDashboardPage() {
  const [data, setData] = useState<AdminDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const authorized = useAdminAuth();

  useEffect(() => {
  if (!authorized) return;

  let active = true;

  bankingApi.getAdminDashboard()
    .then((result) => {
      if (active) setData(result);
    })
    .catch((err) => {
      if (active) setError(err.message || "Unable to load dashboard.");
    })
    .finally(() => {
      if (active) setLoading(false);
    });

  return () => {
    active = false;
  };
}, [authorized]);

  const stats = [
    ["Customers", data?.totalCustomers, "/admin/customers"],
    ["Officers", data?.totalOfficers, "/admin/officers"],
    ["Banking products", data?.totalBankingProducts, "/admin/products"],
    ["Applications", data?.totalApplications, "/admin/applications"],
    ["Pending applications", data?.pendingApplications, "/admin/applications"],
    ["Approved applications", data?.approvedApplications, "/admin/applications"],
    ["Rejected applications", data?.rejectedApplications, "/admin/applications"],
    ["KYC documents", data?.totalKycDocuments, "/admin/kyc"],
    ["Pending KYC", data?.pendingKyc, "/admin/kyc"],
    ["Support tickets", data?.totalSupportTickets, "/admin/support"],
    ["Open tickets", data?.openSupportTickets, "/admin/support"],
    ["Resolved tickets", data?.resolvedSupportTickets, "/admin/support"],
  ] as const;

  return <div>
    <div className="mb-8"><p className="text-xs font-medium tracking-[0.18em] text-[#78917E]">ORION BANK · OPERATIONS</p><h1 className="mt-2 text-3xl font-semibold text-[#172C46]">Admin Dashboard</h1><p className="mt-2 text-sm text-slate-500">Live overview of customers, products, reviews and service activity.</p></div>
    {error && <p role="alert" className="mb-6 rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}</p>}
    <section aria-label="Banking operations statistics" className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-2xl border border-[#DCE5E0] bg-gradient-to-br from-white/95 via-[#F7FAF8]/95 to-[#EAF1EC]/90 p-4 shadow-sm sm:grid-cols-3 xl:grid-cols-4">{stats.map(([label, value]) => <div key={label} className="flex min-h-14 items-center justify-between gap-3 border-b border-[#DCE5E0]/80 px-2 py-2 last:border-b-0"><span className="text-xs font-medium leading-4 text-slate-500">{label}</span><span className="text-2xl font-semibold tabular-nums text-[#172C46]">{loading ? "—" : value ?? "—"}</span></div>)}</section>
    {!loading && !data && !error && <p className="mt-6 text-sm text-slate-500">No dashboard data is available.</p>}
    <section className="mt-6 rounded-xl border border-white/10 bg-gradient-to-r from-[#172C46] to-[#263F5C] px-5 py-4 text-white"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-sm font-semibold tracking-wide">Quick actions</h2><div className="flex flex-wrap gap-2">{[["Add Officer", "/admin/officers"], ["Create product", "/admin/products"], ["Review applications", "/admin/applications"], ["Review KYC", "/admin/kyc"], ["Manage tickets", "/admin/support"]].map(([label, href]) => <Link key={href} href={href} className="rounded-md border border-white/15 bg-white/10 px-3 py-2 text-xs font-medium text-white/90 transition hover:bg-white/20">{label} →</Link>)}</div></div></section>
    <div className="mt-5 grid gap-4 xl:grid-cols-2">
      <ActivitySection title="Recent applications" items={data?.recentApplications ?? []} href="/admin/applications" loading={loading} />
      <ActivitySection title="Recent KYC submissions" items={data?.recentKycSubmissions ?? []} href="/admin/kyc" loading={loading} />
      <ActivitySection title="Recent support tickets" items={data?.recentSupportTickets ?? []} href="/admin/support" loading={loading} />
      <section className="rounded-xl border border-slate-100 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><h2 className="font-semibold text-[#172C46]">Recently created Officers</h2><Link href="/admin/officers" className="text-xs font-medium text-[#456B58] hover:underline">Manage Officers</Link></div>{loading ? <p className="mt-5 text-sm text-slate-500">Loading...</p> : !data?.recentOfficers.length ? <p className="mt-5 text-sm text-slate-500">No Officers found.</p> : <div className="mt-4 divide-y divide-slate-100">{data.recentOfficers.map((officer) => <div key={officer.id} className="flex items-center justify-between gap-3 py-3"><div><p className="text-sm font-medium text-[#172C46]">{officer.fullName}</p><p className="text-xs text-slate-500">{officer.email}</p></div><time className="text-xs text-slate-400">{new Date(officer.createdAt).toLocaleDateString("en-IN")}</time></div>)}</div>}</section>
    </div>
  </div>;
}
