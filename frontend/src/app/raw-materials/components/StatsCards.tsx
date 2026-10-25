"use client";

import { useEffect, useState } from "react";
import {
  DashboardStats,
  getDashboardStats,
} from "../services/dashboardService";

interface StatsCardProps {
  title: string;
  value: string | number;
  color: string;
  icon: string;
}

function StatsCard({
  title,
  value,
  color,
  icon,
}: StatsCardProps) {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 transition hover:border-zinc-700 hover:bg-zinc-800">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-zinc-400">{title}</p>

          <h2 className="mt-2 text-3xl font-bold text-white">
            {value}
          </h2>
        </div>

        <div
          className={`flex h-14 w-14 items-center justify-center rounded-xl ${color}`}
        >
          <span className="text-2xl">{icon}</span>
        </div>
      </div>
    </div>
  );
}

export default function StatsCards() {
  const [stats, setStats] = useState<DashboardStats>({
    totalMaterials: 0,
    lowStock: 0,
    pendingAnalysis: 0,
    coaMissing: 0,
  });

  useEffect(() => {
    async function loadStats() {
      try {
        const data = await getDashboardStats();
        setStats(data);
      } catch (error) {
        console.error("Dashboard Error:", error);
      }
    }

    loadStats();
  }, []);

  return (
    <div className="mb-8 grid gap-6 md:grid-cols-2 xl:grid-cols-4">
      <StatsCard
        title="Total Materials"
        value={stats.totalMaterials}
        color="bg-blue-500/20"
        icon="📦"
      />

      <StatsCard
        title="Low Stock"
        value={stats.lowStock}
        color="bg-red-500/20"
        icon="⚠️"
      />

      <StatsCard
        title="Pending Analysis"
        value={stats.pendingAnalysis}
        color="bg-yellow-500/20"
        icon="🧪"
      />

      <StatsCard
        title="COA Missing"
        value={stats.coaMissing}
        color="bg-purple-500/20"
        icon="📄"
      />
    </div>
  );
}