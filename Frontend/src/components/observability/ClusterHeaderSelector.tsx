/**
 * Copyright 2026 JasmineGraph Team
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

"use client";

import React, { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useDispatch } from "react-redux";
import { set_Selected_Cluster } from "@/redux/features/clusterData";
import { IClusterDetails } from "@/types/cluster-types";
import { getAllClusters } from "@/services/cluster-service";
import useAccessToken from "@/hooks/useAccessToken";
import { useAppSelector } from "@/redux/hook";

interface ClusterHeaderSelectorProps {
  currentClusterId: string | number;
}

export default function ClusterHeaderSelector({
  currentClusterId,
}: ClusterHeaderSelectorProps) {
  const router = useRouter();
  const pathname = usePathname();
  const dispatch = useDispatch();
  const { getSrvAccessToken } = useAccessToken();

  const observabilityByCluster = useAppSelector((s) => s.observabilityData.byCluster);
  const [clustersList, setClustersList] = useState<IClusterDetails[]>([]);

  useEffect(() => {
    let isMounted = true;
    async function loadClusters() {
      try {
        const token = getSrvAccessToken();
        if (!token) return;
        const res = await getAllClusters(token);
        if (isMounted && res?.data && Array.isArray(res.data)) {
          setClustersList(res.data);
        }
      } catch (e) {
        console.error("[ClusterHeaderSelector] Failed to load clusters:", e);
      }
    }
    loadClusters();
    return () => {
      isMounted = false;
    };
  }, [getSrvAccessToken]);

  const handleSelectCluster = (targetCluster: IClusterDetails) => {
    const pathParts = pathname.split("/");
    const subRoute = pathParts.slice(3).join("/");

    const nextPath = subRoute
      ? `/clusters/${targetCluster.id}/${subRoute}`
      : `/clusters/${targetCluster.id}`;

    dispatch(set_Selected_Cluster(targetCluster));
    localStorage.setItem("selectedCluster", String(targetCluster.id));

    router.push(nextPath);
  };

  if (clustersList.length === 0) {
    return null;
  }

  const activeId = Number(currentClusterId);

  return (
    <div className="flex items-center gap-3 mb-5 overflow-x-auto pb-1 scrollbar-none">
      {clustersList.map((cluster) => {
        const isActive = cluster.id === activeId;
        // Platform is only known once a cluster's observability data has been loaded
        const platform = observabilityByCluster[String(cluster.id)]?.overview?.platform;
        const dotClass =
          platform === "Kubernetes"
            ? "bg-purple-600"
            : platform === "Docker"
            ? "bg-blue-500"
            : isActive
            ? "bg-blue-600"
            : "bg-blue-400";
        return (
          <button
            key={cluster.id}
            type="button"
            onClick={() => handleSelectCluster(cluster)}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-medium transition-all duration-150 border ${
              isActive
                ? "bg-blue-50/70 border-blue-500 text-blue-700 shadow-sm"
                : "bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:text-slate-800"
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${dotClass}`}
            />
            <span className="font-semibold">{cluster.name}</span>
            <span className="text-slate-400">·</span>
            <span className="text-slate-500">{platform ?? cluster.host}</span>
          </button>
        );
      })}
    </div>
  );
}
