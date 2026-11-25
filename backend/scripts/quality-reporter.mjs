import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

// Reportero nativo de node:test: los resultados proceden de eventos del ejecutor,
// no del recuento de líneas de código ni de documentación de ejecuciones anteriores.
export default async function* reporter(events) {
  const tests = [];
  let coverage = null, summary = null;
  for await (const { type, data } of events) {
    if ((type === 'test:pass' || type === 'test:fail') && data.details?.type !== 'suite') {
      tests.push({
        name: data.name,
        file: data.file ? path.relative(process.cwd(), data.file).split(path.sep).join('/') : null,
        status: data.skip ? 'skipped' : data.todo ? 'todo' : type === 'test:pass' ? 'passed' : 'failed',
        duration_ms: data.details?.duration_ms ?? null
      });
      if (type === 'test:fail') yield `FALLO: ${data.name}\n${data.details?.error?.message || ''}\n`;
    }
    if (type === 'test:coverage') coverage = data.summary;
    if (type === 'test:summary' && !data.file) summary = data;
  }
  if (coverage) {
    coverage = {
      totals: coverage.totals,
      files: coverage.files.map(file => ({
        path: path.relative(process.cwd(), file.path).split(path.sep).join('/'),
        coveredLinePercent: file.coveredLinePercent,
        coveredBranchPercent: file.coveredBranchPercent,
        coveredFunctionPercent: file.coveredFunctionPercent
      }))
    };
  }
  const destination = path.resolve(process.env.QUALITY_BACKEND_REPORT || '.reports/quality/backend.json');
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, JSON.stringify({ generated_at: new Date().toISOString(), summary, tests, coverage }, null, 2));
  const passed = tests.filter(test => test.status === 'passed').length;
  yield `Backend: ${passed}/${tests.length} casos aprobados. Evidencia: ${destination}\n`;
  if (coverage) yield `Cobertura instrumentada: líneas ${coverage.totals.coveredLinePercent.toFixed(2)}%, ramas ${coverage.totals.coveredBranchPercent.toFixed(2)}%.\n`;
}
