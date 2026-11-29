# Boss Friedrich Supervisor

Boss Friedrich is a visual supervisor character inside the existing panoramic elevator. The original 39-agent roster and all three floor rosters remain unchanged.

## Controls
- Manual visit: send Boss Friedrich to Lantai 1, 2, or 3.
- Automatic patrol: visit L1, then L2, then L3, and return to L1.
- Stop patrol: stop queuing future visits; an elevator journey already in progress completes safely.

## Performance
The elevator cab is stationary by default. Its position is updated only while a manual visit or automatic patrol is active. Boss Friedrich has no idle animation.

## Inspection report scope
The panel summarizes the in-app BuildingSimulationState for the 13 agents on the visited floor (active agents, agents assigned an AI task, walking agents, and completed tasks recorded in that simulation state). It does not claim to independently inspect Windows Worker logs, provider quotas, external YouTube publishing state, or background server jobs.
