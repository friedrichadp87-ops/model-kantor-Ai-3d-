import assert from 'node:assert/strict';
import test from 'node:test';
import { EMPLOYEE_ROSTER, EMPLOYEES, EMPLOYEE_BY_STEP } from '../../cloudflare/employees-roster.js';
import { strictJsonEnvelope } from '../../cloudflare/orchestrator-ai.js';
import { getSundayRestDelaySeconds } from '../../cloudflare/orchestrator.js';

const expectedNames = [
  ['Elena Pratama','Raka Mahendra','Aria Santoso','Nadia Kusuma','Dharma Wijaya','Clara Hartono','Citra Lestari','Kevin Suryadi','Bima Saputra','Sora Permata','Reza Nugroho','Tania Wibowo','Hanna Setiawan'],
  ['Maya Kartika','Bagas Prawira','Lukas Tanuwijaya','Putri Anggraini','Daniel Gunawan','Esther Halim','Farah Salsabila','Dion Prasetyo','Reno Iskandar','Alya Ramadhani','Vino Kurniawan','Shinta Marlina','Grace Natalia'],
  ['Andi Budiman','Gita Permatasari','Samuel Hutagalung','Dewi Sartika','Yosef Kristianto','Naomi Salim','Rizky Fadillah','Galih Wicaksono','Fajar Hidayat','Larasati Putri','Bayu Setiadi','Cindy Oktavia','Ruth Magdalena']
];

test('registry resmi berisi tepat 39 karyawan sesuai identitas dan urutan', () => {
  assert.equal(EMPLOYEES.length, 39);
  assert.equal(EMPLOYEE_ROSTER.length, 3);
  for (let i=0;i<3;i+=1) {
    const floor=EMPLOYEE_ROSTER[i];
    assert.equal(floor.floorId,i+1);
    assert.deepEqual(floor.employees.map((e)=>e.name),expectedNames[i]);
    assert.equal(floor.employees.length,13);
    assert.ok(floor.channelStyle && Object.keys(floor.channelStyle).length>0);
    for(let step=1;step<=13;step+=1) {
      const employee=EMPLOYEE_BY_STEP[floor.floorId][step];
      assert.equal(employee.step,step);
      assert.ok(employee.systemPrompt.length>20);
    }
  }
});

test('envelope AI menerima JSON kontrak ketat dan JSON fence opsional', () => {
  const valid={status:'APPROVED',output:{title:'Uji'},handoffNote:'Lanjut.'};
  const fence=String.fromCharCode(96).repeat(3);
  assert.deepEqual(strictJsonEnvelope(JSON.stringify(valid)),valid);
  assert.deepEqual(strictJsonEnvelope(fence+'json\n'+JSON.stringify(valid)+'\n'+fence),valid);
});

test('envelope AI menolak teks tambahan, properti tambahan, dan status tak dikenal', () => {
  assert.throws(()=>strictJsonEnvelope('Berikut hasil: {"status":"APPROVED","output":{},"handoffNote":""}'));
  assert.throws(()=>strictJsonEnvelope('{"status":"APPROVED","output":{},"handoffNote":"","extra":true}'));
  assert.throws(()=>strictJsonEnvelope('{"status":"UNKNOWN","output":{},"handoffNote":""}'));
});

test('jeda istirahat Minggu mengikuti Asia/Jakarta dan dapat dinonaktifkan', () => {
  const sundayAtNineWib=new Date('2026-12-27T02:00:00.000Z');
  assert.equal(getSundayRestDelaySeconds({},sundayAtNineWib),21600);
  assert.equal(getSundayRestDelaySeconds({ORCHESTRATOR_PAUSE_SUNDAY:'false'},sundayAtNineWib),0);
  assert.equal(getSundayRestDelaySeconds({},new Date('2026-12-27T08:00:00.000Z')),0);
  assert.equal(getSundayRestDelaySeconds({},new Date('2026-12-26T02:00:00.000Z')),0);
});
