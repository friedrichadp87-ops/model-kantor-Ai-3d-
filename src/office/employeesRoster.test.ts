import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPLOYEES,
  EMPLOYEE_ROSTER,
  EMPLOYEES_BY_FLOOR,
  EMPLOYEE_BY_STEP,
  getEmployee,
} from '../../cloudflare/employees-roster.js';

const expected = {
  1: [
    'Elena Pratama', 'Raka Mahendra', 'Aria Santoso', 'Nadia Kusuma',
    'Dharma Wijaya', 'Clara Hartono', 'Citra Lestari', 'Kevin Suryadi',
    'Bima Saputra', 'Sora Permata', 'Reza Nugroho', 'Tania Wibowo',
    'Hanna Setiawan',
  ],
  2: [
    'Maya Kartika', 'Bagas Prawira', 'Lukas Tanuwijaya', 'Putri Anggraini',
    'Daniel Gunawan', 'Esther Halim', 'Farah Salsabila', 'Dion Prasetyo',
    'Reno Iskandar', 'Alya Ramadhani', 'Vino Kurniawan', 'Shinta Marlina',
    'Grace Natalia',
  ],
  3: [
    'Andi Budiman', 'Gita Permatasari', 'Samuel Hutagalung', 'Dewi Sartika',
    'Yosef Kristianto', 'Naomi Salim', 'Rizky Fadillah', 'Galih Wicaksono',
    'Fajar Hidayat', 'Larasati Putri', 'Bayu Setiadi', 'Cindy Oktavia',
    'Ruth Magdalena',
  ],
};
const expectedRoles = [
  'ceo', 'trend_researcher', 'bible_researcher', 'scriptwriter',
  'theological_guardian', 'pastoral_checker', 'storyboard_artist',
  'visual_curator', 'video_composer', 'voice_artist', 'video_editor',
  'seo_publisher', 'community_prayer',
];

test('official roster contains exactly 3 floors and 39 named employees in requested order', () => {
  assert.equal(EMPLOYEE_ROSTER.length, 3);
  assert.equal(EMPLOYEES.length, 39);
  for (const floorId of [1, 2, 3] as const) {
    assert.deepEqual(
      EMPLOYEES_BY_FLOOR[floorId].employees.map((employee) => employee.name),
      expected[floorId]
    );
    assert.deepEqual(
      EMPLOYEES_BY_FLOOR[floorId].employees.map((employee) => employee.role),
      expectedRoles
    );
    assert.equal(EMPLOYEES_BY_FLOOR[floorId].employees.length, 13);
  }
});

test('every employee has role-specific system prompt, floor channel style, and deterministic step', () => {
  const employeeIds = new Set();
  for (const floor of EMPLOYEE_ROSTER) {
    assert.ok(floor.channelStyle && floor.channelStyle.tone && floor.channelStyle.guardrails);
    for (const employee of floor.employees) {
      assert.ok(employee.systemPrompt.length > 40);
      assert.equal(employee.floorId, floor.floorId);
      assert.equal(employee.step, expectedRoles.indexOf(employee.role) + 1);
      assert.ok(!employeeIds.has(employee.employeeId));
      employeeIds.add(employee.employeeId);
      assert.equal(getEmployee(floor.floorId, employee.step).employeeId, employee.employeeId);
      assert.equal(EMPLOYEE_BY_STEP[floor.floorId][employee.step].name, employee.name);
    }
  }
  assert.equal(employeeIds.size, 39);
});

test('floor-specific channel labels and styles are isolated', () => {
  assert.equal(EMPLOYEES_BY_FLOOR[1].channelName, 'Daily Faith & Inspiration');
  assert.equal(EMPLOYEES_BY_FLOOR[2].channelName, 'Bible Stories 3D');
  assert.equal(EMPLOYEES_BY_FLOOR[3].channelName, 'Bible Facts & Mysteries');
  assert.notEqual(EMPLOYEES_BY_FLOOR[1].channelStyle.tone, EMPLOYEES_BY_FLOOR[2].channelStyle.tone);
  assert.notEqual(EMPLOYEES_BY_FLOOR[2].channelStyle.tone, EMPLOYEES_BY_FLOOR[3].channelStyle.tone);
  assert.equal(getEmployee(4, 1), null);
  assert.equal(getEmployee(1, 14), null);
});
