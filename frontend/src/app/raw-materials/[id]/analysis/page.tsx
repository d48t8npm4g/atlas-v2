"use client";

import { useParams } from "next/navigation";

export default function LaboratoryAnalysisPage() {
  const params = useParams();

  const rawMaterialId = params?.id as string;

  return (
    <div className="text-white">
      <div className="mx-auto max-w-[1400px]">
        <h1 className="text-2xl font-semibold">
          Laboratory Analysis
        </h1>

        <p className="mt-2 text-sm text-zinc-500">
          Raw Material ID: {rawMaterialId}
        </p>
      </div>
    </div>
  );
}