import { useState } from 'react';
import {
  BUILDING_FLOORS,
  FLOOR_ORDER,
  makeFloorAgentKey,
  type BuildingSimulationState,
  type FloorId,
} from '../office/buildingFloors';
import type { TaskEntry } from '../office/types';
import { AGENT_ORDER } from '../office/layout';
import type { BossFriedrichSnapshot } from '../office/OfficeSceneManager';

interface BossFriedrichPanelProps {
  buildingState: BuildingSimulationState | null;
  tasksByFloorAgent: Record<string, TaskEntry[]>;
  boss: BossFriedrichSnapshot;
  onVisitFloor: (floorId: FloorId) => void;
  onStartPatrol: () => void;
  onStopPatrol: () => void;
}

function getFloorAudit(
  buildingState: BuildingSimulationState,
  tasksByFloorAgent: Record<string, TaskEntry[]>,
  floorId: FloorId
) {
  const floor = buildingState.floors[floorId];
  const agents = AGENT_ORDER.map((agentId) => floor.agents[agentId]);
  const tasks = AGENT_ORDER.flatMap(
    (agentId) => tasksByFloorAgent[makeFloorAgentKey(floorId, agentId)] ?? []
  );
  const executingAgents = agents.filter(
    (agent) => Boolean(agent.activeTaskId) || agent.activity === 'executing_task'
  ).length;
  const activeAgents = agents.filter(
    (agent) =>
      agent.activity === 'working' ||
      agent.activity === 'meeting' ||
      agent.activity === 'server_check' ||
      agent.activity === 'executing_task' ||
      Boolean(agent.activeTaskId)
  ).length;
  const runningTasks = tasks.filter((task) => task.status === 'running').length;
  const completedTasks = tasks.filter((task) => task.status === 'completed').length;
  const failedTasks = tasks.filter((task) => task.status === 'error').length;

  return {
    totalAgents: agents.length,
    activeAgents,
    executingAgents,
    inTransit: agents.filter((agent) => agent.activity === 'walking').length,
    runningTasks,
    completedTasks,
    failedTasks,
    totalTasks: tasks.length,
  };
}

export function BossFriedrichPanel({
  buildingState,
  tasksByFloorAgent,
  boss,
  onVisitFloor,
  onStartPatrol,
  onStopPatrol,
}: BossFriedrichPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const reportFloor = boss.lastVisitedFloor ?? boss.currentFloor;
  const report = buildingState
    ? getFloorAudit(buildingState, tasksByFloorAgent, reportFloor)
    : null;
  const floor = BUILDING_FLOORS[reportFloor];

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => setExpanded(true)}
        className="fixed bottom-4 left-4 z-[70] flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-2xl border border-amber-300/50 bg-slate-950/90 px-3 py-2.5 text-left text-white shadow-2xl backdrop-blur-xl transition hover:bg-slate-900"
        aria-label="Buka panel Boss Friedrich"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-400 font-black text-slate-950 shadow">
          BF
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-bold">Boss Friedrich</span>
          <span className="block max-w-56 truncate text-xs text-slate-300">
            {boss.isMoving ? `Lift menuju Lantai ${boss.targetFloor ?? ''}` : boss.status}
          </span>
        </span>
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${boss.isMoving ? 'animate-pulse bg-amber-300' : 'bg-emerald-400'}`} />
      </button>
    );
  }

  return (
    <section
      className="fixed bottom-4 left-4 z-[70] w-[min(360px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-950/95 text-white shadow-2xl backdrop-blur-2xl"
      aria-label="Panel pengawasan Boss Friedrich"
    >
      <header className="flex items-center justify-between gap-3 border-b border-slate-700 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-400 font-black text-slate-950">
            BF
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold">Boss Friedrich</h2>
            <p className="text-xs text-slate-400">Supervisor kantor · 3 lantai</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setExpanded(false)}
          className="rounded-lg px-2 py-1 text-slate-300 hover:bg-slate-800"
          aria-label="Tutup panel Boss Friedrich"
        >
          −
        </button>
      </header>

      <div className="space-y-3 p-4">
        <div className="rounded-xl border border-slate-700 bg-slate-900/80 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
            Status kunjungan
          </p>
          <p className="mt-1 text-sm font-medium leading-5">{boss.status}</p>
          <p className="mt-1 text-xs text-slate-400">
            Posisi: Lantai {boss.currentFloor}
            {boss.isMoving && boss.targetFloor ? ` · Tujuan Lantai ${boss.targetFloor}` : ''}
          </p>
        </div>

        <div>
          <p className="mb-2 text-xs font-semibold text-slate-300">Kunjungan manual</p>
          <div className="grid grid-cols-3 gap-2">
            {FLOOR_ORDER.map((floorId) => (
              <button
                key={floorId}
                type="button"
                onClick={() => onVisitFloor(floorId)}
                className={`rounded-lg border px-2 py-2 text-xs font-semibold transition ${boss.currentFloor === floorId && !boss.isMoving ? 'border-amber-300 bg-amber-300 text-slate-950' : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-amber-400'}`}
              >
                L{floorId} · {floorId === 1 ? 'Daily Faith' : floorId === 2 ? 'Stories 3D' : 'Bible Facts'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onStartPatrol}
            disabled={boss.isPatrolling}
            className="rounded-lg bg-amber-400 px-3 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Mulai patroli otomatis
          </button>
          <button
            type="button"
            onClick={onStopPatrol}
            disabled={!boss.isPatrolling}
            className="rounded-lg border border-slate-600 px-3 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Hentikan patroli
          </button>
        </div>

        <div className="border-t border-slate-700 pt-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-200">Ringkasan inspeksi</p>
            <span className="text-[11px] text-slate-400">{floor.shortLabel}</span>
          </div>
          {report ? (
            <>
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-lg bg-slate-900 p-2">
                  <p className="text-lg font-bold tabular-nums">{report.totalAgents}</p>
                  <p className="text-[10px] text-slate-400">Agen</p>
                </div>
                <div className="rounded-lg bg-slate-900 p-2">
                  <p className="text-lg font-bold tabular-nums">{report.activeAgents}</p>
                  <p className="text-[10px] text-slate-400">Aktif</p>
                </div>
                <div className="rounded-lg bg-slate-900 p-2">
                  <p className="text-lg font-bold tabular-nums">{report.executingAgents}</p>
                  <p className="text-[10px] text-slate-400">Agen Bertugas</p>
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-slate-300">
                <span>Dalam perjalanan</span>
                <strong>{report.inTransit}</strong>
              </div>
              <div className="mt-1 flex items-center justify-between text-xs text-slate-300">
                <span>Tugas berjalan</span>
                <strong>{report.runningTasks}</strong>
              </div>
              <div className="mt-1 flex items-center justify-between text-xs text-slate-300">
                <span>Tugas selesai</span>
                <strong>{report.completedTasks}</strong>
              </div>
              <div className="mt-1 flex items-center justify-between text-xs text-slate-300">
                <span>Tugas gagal</span>
                <strong>{report.failedTasks}</strong>
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-400">Menunggu data simulasi kantor...</p>
          )}
        </div>

        <p className="text-[10px] leading-4 text-slate-500">
          Ringkasan ini membaca status agen dan daftar tugas lantai dari aplikasi. Ini belum merupakan audit langsung log Windows Worker, kuota provider, atau status publikasi YouTube.
        </p>
      </div>
    </section>
  );
}
