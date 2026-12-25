// Curated mutation checks: demonstrate that specific realistic bugs are caught.
// All edits happen in a temporary copy; application sources are never modified.
import { cp, mkdir, mkdtemp, readFile, writeFile, symlink, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const sandbox = await mkdtemp(join(tmpdir(), 'focus-regressions-'));
const cases = [
  {
    bug: 'Perder o tempo de uma sessão encerrada na virada semanal',
    file: 'js/reconcile.js',
    before: 'rec.totalSeconds += durationSeconds(Date.parse(session.startedAt), end);',
    after: 'rec.totalSeconds += 0;',
    testFile: 'tests/domain.test.js',
    test: 'Sunday boundary splits an open session without duplicating time on reconciliation',
  },
  {
    bug: 'Trocar retroativamente as metas das semanas anteriores',
    file: 'js/activities.js',
    before: 'ensureRecord(state, id, weekStartForInstant(now())).goalSeconds = goal.value;',
    after: 'ensureRecord(state, id, weekStartForInstant(now())).goalSeconds = goal.value; for (const record of state.weeklyRecords) if (record.activityId === id) record.goalSeconds = goal.value;',
    testFile: 'tests/domain.test.js',
    test: 'weekly goal changes, removal and missing intermediate weeks preserve historical goals',
  },
  {
    bug: 'Aplicar uma correção de tempo duas vezes',
    file: 'js/timer.js',
    before: 'rec.totalSeconds += deltaSeconds;',
    after: 'rec.totalSeconds += deltaSeconds * 2;',
    testFile: 'tests/domain.test.js',
    test: 'corrections preserve source sessions and summary stays reconstructible',
  },
  {
    bug: 'Remover um envio da fila antes de o servidor confirmar',
    file: 'js/sync.js',
    before: 'await commit(batch.changes);\n      await acknowledgeBatch(key, batch.seq);',
    after: 'await acknowledgeBatch(key, batch.seq);\n      await commit(batch.changes);',
    testFile: 'tests/storage.test.js',
    test: 'outbox retries after a lost acknowledgement without incrementing totals twice',
  },
  {
    bug: 'Sobrescrever uma edição local com uma resposta antiga',
    file: 'js/storage.js',
    before: 'if (!protectedKeys.has(key) && localRevision <= barrier)',
    after: 'if (true)',
    testFile: 'tests/storage.test.js',
    test: 'a slow remote read cannot undo a newer local edit even after that edit was acknowledged',
  },
  {
    bug: 'Deixar gravações parciais após falha no armazenamento',
    file: 'js/storage.js',
    before: 'try { tx.abort(); } catch {} await done.catch(() => {});',
    after: 'await done.catch(() => {});',
    testFile: 'tests/storage.test.js',
    test: 'a storage failure rolls back both local entities and queued uploads',
  },
];

function run(args) {
  return spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...args], {
    cwd: sandbox, encoding: 'utf8', timeout: 15_000,
  });
}

try {
  await mkdir(join(sandbox, 'tests'));
  await Promise.all([
    cp(join(root, 'js'), join(sandbox, 'js'), { recursive: true }),
    cp(join(root, 'package.json'), join(sandbox, 'package.json')),
    cp(join(root, 'tests/domain.test.js'), join(sandbox, 'tests/domain.test.js')),
    cp(join(root, 'tests/storage.test.js'), join(sandbox, 'tests/storage.test.js')),
    symlink(join(root, 'node_modules'), join(sandbox, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir'),
  ]);
  const baseline = run(['tests/domain.test.js', 'tests/storage.test.js']);
  if (baseline.status !== 0) throw new Error(`A suíte original precisa passar antes dos experimentos.\n${baseline.stdout}\n${baseline.stderr}`);
  let detected = 0;
  for (const scenario of cases) {
    const original = await readFile(join(root, scenario.file), 'utf8');
    if (original.split(scenario.before).length !== 2) throw new Error(`Atualize o experimento após a refatoração: ${scenario.bug}`);
    const path = join(sandbox, scenario.file);
    await writeFile(path, original.replace(scenario.before, scenario.after));
    const result = run([`--test-name-pattern=^${scenario.test}$`, scenario.testFile]);
    await writeFile(path, original);
    // A crash, import error or timeout does not count as a detected regression.
    const escapedName = scenario.test.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const expectedTestFailed = new RegExp(`^not ok \\d+ - ${escapedName}\\r?$`, 'm').test(result.stdout || '')
      && result.stdout.includes("code: 'ERR_ASSERTION'");
    if (result.status === 1 && expectedTestFailed && !result.error) {
      detected += 1;
      console.log(`DETECTADO: ${scenario.bug}`);
    } else {
      process.exitCode = 1;
      console.error(`NÃO COMPROVADO: ${scenario.bug}\n${result.stdout}\n${result.stderr}\n${result.error || ''}`);
    }
  }
  console.log(`${detected}/${cases.length} regressões deliberadas detectadas por asserções de comportamento.`);
} finally {
  await rm(sandbox, { recursive: true, force: true });
}
