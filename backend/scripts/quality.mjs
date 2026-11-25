import { spawn, execFileSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const started = new Date();
const runId = started.toISOString().replace(/[:.]/g, '-');
const directory = path.join(root, '.reports', 'quality', runId);
const skipUI = process.argv.includes('--skip-ui');
const unknown = process.argv.slice(2).filter(argument => argument !== '--skip-ui');
if (unknown.length) throw new Error(`Opción no reconocida: ${unknown.join(', ')}`);
await mkdir(directory, { recursive: true });
const relative = file => path.relative(root, file).split(path.sep).join('/');
const report = {
  schema_version: 1, started_at: started.toISOString(), finished_at: null,
  status: 'running', commit: null, working_tree_modified: null,
  environment: { node: process.version, platform: process.platform },
  database: 'Instancias MariaDB temporales; no se prueba contra la base de trabajo.',
  steps: [], metrics: {}, controls: []
};
try {
  report.commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
  report.working_tree_modified = Boolean(execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8', windowsHide: true }).trim());
} catch { /* Un paquete descargado sin .git también puede comprobarse. */ }

async function step(id, args, environment = {}) {
  console.log(`Comprobando ${id}…`);
  const begin = performance.now();
  const logfile = path.join(directory, `${id}.log`);
  const stream = createWriteStream(logfile);
  const result = await new Promise(resolve => {
    const child = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...environment }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.pipe(stream, { end: false });
    child.stderr.pipe(stream, { end: false });
    child.on('error', error => { stream.write(`${error.code || 'PROCESS_ERROR'}\n`); });
    child.on('close', (exitCode, signal) => resolve({ exitCode, signal }));
  });
  await new Promise(resolve => stream.end(resolve));
  const resultStep = { id, status: result.exitCode === 0 ? 'passed' : 'failed', exit_code: result.exitCode, signal: result.signal, duration_ms: Math.round(performance.now() - begin), evidence: relative(logfile) };
  report.steps.push(resultStep);
  console.log(`${id}: ${resultStep.status}. ${relative(logfile)}`);
  return resultStep;
}
async function json(filename) {
  try { return JSON.parse(await readFile(path.join(directory, filename), 'utf8')); }
  catch { return null; }
}

await step('structure', ['backend/scripts/check-structure.mjs']);
await step('backend', ['--test', '--test-concurrency=1', '--experimental-test-coverage', '--test-coverage-include=backend/src/**', '--test-reporter=./backend/scripts/quality-reporter.mjs', 'tests/*.test.*'], {
  QUALITY_BACKEND_REPORT: path.join(directory, 'backend.json')
});
if (!skipUI) await step('browser', ['backend/scripts/test-ui.mjs'], {
  UI_EVIDENCE_DIR: path.join(directory, 'browser-evidence'),
  UI_REPORT_FILE: path.join(directory, 'browser.json'),
  UI_RESULTS_DIR: path.join(directory, 'browser-results')
});
else report.steps.push({ id: 'browser', status: 'not_run', reason: '--skip-ui solicitado' });
const npmCLI = process.env.npm_execpath || path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
await step('dependencies', [npmCLI, 'audit', '--omit=dev', '--audit-level=high', '--json']);

const backend = await json('backend.json');
const browser = await json('browser.json');
let dependencyAudit = null;
try { dependencyAudit = JSON.parse(await readFile(path.join(directory, 'dependencies.log'), 'utf8')); } catch { /* Error de red o de npm: se registra como comprobación fallida. */ }
const cases = [...(backend?.tests || [])];
function browserCases(suites) {
  for (const suite of suites || []) {
    for (const spec of suite.specs || []) for (const item of spec.tests || []) {
      const results = item.results || [];
      const last = results.at(-1);
      const filename = spec.file.replaceAll('\\', '/').replace(/^.*?tests\//, 'tests/');
      cases.push({ name: spec.title, file: filename.startsWith('tests/') ? filename : `tests/${filename}`,
        status: item.status === 'expected' && last?.status === 'passed' ? 'passed' : item.status === 'flaky' ? 'flaky' : last?.status || 'not_run',
        flaky: item.status === 'flaky', duration_ms: results.reduce((sum, result) => sum + result.duration, 0) });
    }
    browserCases(suite.suites);
  }
}
browserCases(browser?.suites);
const approved = cases.filter(item => item.status === 'passed').length;
report.metrics = {
  backend: { total: backend?.tests.length ?? null, passed: backend?.tests.filter(item => item.status === 'passed').length ?? null },
  browser: browser ? { total: cases.length - (backend?.tests.length || 0), passed: cases.filter(item => item.file?.endsWith('.spec.mjs') && item.status === 'passed').length, flaky: browser.stats.flaky } : null,
  tests_pass_percent: cases.length ? Math.round(approved / cases.length * 10000) / 100 : null,
  coverage: backend?.coverage || null,
  production_dependency_vulnerabilities: dependencyAudit?.metadata?.vulnerabilities || null
};
const definition = JSON.parse(await readFile(path.join(root, 'docs/calidad/controles.json'), 'utf8'));
report.metrics.coverage_thresholds = definition.coverage_thresholds;
if (backend?.coverage) {
  const sourceFiles = (await readdir(path.join(root, 'backend/src'))).filter(name => name.endsWith('.js')).map(name => `backend/src/${name}`);
  const measured = new Set(backend.coverage.files.map(file => file.path));
  report.metrics.coverage_scope = { source_modules: sourceFiles.length, instrumented_modules: measured.size, not_instrumented: sourceFiles.filter(file => !measured.has(file)) };
}
for (const control of definition.controls) {
  const checks = (control.checks || []).map(check => {
    const matching = cases.filter(item => item.file === check.file && item.name.includes(check.name));
    return { ...check, matched: matching.length, passed: matching.length > 0 && matching.every(item => item.status === 'passed' && !item.flaky) };
  });
  report.controls.push({ ...control, checks, status: checks.length && checks.every(check => check.passed) ? 'verified' : checks.length ? 'not_verified' : 'pending' });
}
const verified = report.controls.filter(control => control.status === 'verified').length;
const evidenceProblems = [];
if (!backend?.summary?.success || !backend?.tests.length || !backend?.coverage) evidenceProblems.push('Falta evidencia completa de backend o cobertura.');
const totals = backend?.coverage?.totals;
for (const [metric, threshold] of [['coveredLinePercent', definition.coverage_thresholds.lines_percent], ['coveredBranchPercent', definition.coverage_thresholds.branches_percent], ['coveredFunctionPercent', definition.coverage_thresholds.functions_percent]]) {
  if (!Number.isFinite(totals?.[metric]) || totals[metric] < threshold) evidenceProblems.push(`Cobertura ${metric} inferior al umbral de ${threshold}%.`);
}
if (backend?.tests.some(item => item.status !== 'passed')) evidenceProblems.push('Hay casos backend omitidos, cancelados o fallidos.');
if (!skipUI && (!browser || browser.stats.expected === 0 || browser.stats.unexpected || browser.stats.skipped || browser.stats.flaky)) evidenceProblems.push('El navegador no completó todos los casos sin omisiones ni inestabilidad.');
if (!dependencyAudit?.metadata?.vulnerabilities) evidenceProblems.push('No se pudo leer la auditoría de dependencias.');
if (!skipUI && report.controls.some(control => control.status === 'not_verified')) evidenceProblems.push('Algún control automático no tiene casos aprobados que coincidan con su definición.');
report.steps.push({ id: 'evidence', status: evidenceProblems.length ? 'failed' : 'passed', reasons: evidenceProblems });
report.metrics.validation_controls = { verified, total: report.controls.length, percent: Math.round(verified / report.controls.length * 10000) / 100,
  meaning: 'Controles del alcance declarado en docs/calidad/controles.json. No es el porcentaje de todo el proyecto ni una certificación.' };
report.status = report.steps.some(item => item.status === 'failed') ? 'failed' : skipUI ? 'partial' : 'passed';
report.finished_at = new Date().toISOString();
report.duration_ms = Date.now() - started.getTime();
report.artifact_directory = relative(directory);
await writeFile(path.join(directory, 'summary.json'), JSON.stringify(report, null, 2));
await writeFile(path.join(root, '.reports/quality/latest.json'), JSON.stringify(report, null, 2));
const markdown = [
  '# Calidad de REAlimenta', '', `Ejecución: ${report.finished_at}. Commit: ${report.commit || 'sin Git'}${report.working_tree_modified ? ' + cambios locales' : ''}.`, '',
  `Resultado: **${report.status}**. Casos aprobados: **${approved}/${cases.length}**.`,
  `Controles verificados: **${verified}/${report.controls.length} (${report.metrics.validation_controls.percent}%)**. Este porcentaje solo corresponde a los controles enumerados; no mide el avance total del producto.`, '',
  '| Comprobación | Resultado | Evidencia |', '| --- | --- | --- |',
  ...report.steps.map(item => `| ${item.id} | ${item.status} | ${item.evidence ? `[Registro](${path.relative(path.join(root, '.reports/quality'), path.join(root, item.evidence)).split(path.sep).join('/')})` : item.reason || item.reasons?.join(' ') || 'Resultados coherentes'} |`), '',
  '| Control | Estado |', '| --- | --- |', ...report.controls.map(item => `| ${item.id}: ${item.title} | ${item.status} |`), '',
  'La cobertura procede de los módulos backend instrumentados por Node. No acredita accesibilidad completa, rendimiento bajo carga, inocuidad alimentaria ni funcionamiento en producción.', ''
].join('\n');
await writeFile(path.join(root, '.reports/quality/latest.md'), markdown);
console.log(`Resultado: ${report.status}. Casos: ${approved}/${cases.length}. Controles: ${verified}/${report.controls.length}.`);
console.log(`Informe: ${relative(path.join(root, '.reports/quality/latest.md'))}`);
process.exitCode = report.status === 'failed' ? 1 : 0;
