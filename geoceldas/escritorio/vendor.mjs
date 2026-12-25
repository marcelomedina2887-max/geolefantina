// Regenera ../vendor a partir de los paquetes npm (npm run vendor).
import { build } from 'esbuild';
import { cpSync, copyFileSync, mkdirSync } from 'node:fs';
const V = '../vendor';
mkdirSync(V + '/leaflet', { recursive: true });
copyFileSync('node_modules/leaflet/dist/leaflet-src.esm.js', V + '/leaflet/leaflet.js');
copyFileSync('node_modules/leaflet/dist/leaflet.css', V + '/leaflet/leaflet.css');
cpSync('node_modules/leaflet/dist/images', V + '/leaflet/images', { recursive: true });
const comun = { bundle: true, format: 'esm', platform: 'browser', minify: true, legalComments: 'eof' };
await build({ ...comun, stdin: { contents: "export { default } from '@anthropic-ai/sdk';", resolveDir: '.' }, outfile: V + '/anthropic.js' });
await build({ ...comun, stdin: { contents: "export { default } from 'read-excel-file/universal-single-thread';", resolveDir: '.' }, outfile: V + '/excel.js' });
// Generación de informes. Los complementos opcionales de jsPDF (html2canvas, canvg, dompurify) no se usan.
const vacio = { name: 'vacio', setup(b) { b.onResolve({ filter: /^(html2canvas|canvg|dompurify)$/ }, (a) => ({ path: a.path, namespace: 'vacio' })); b.onLoad({ filter: /.*/, namespace: 'vacio' }, () => ({ contents: 'export default null' })); } };
await build({ ...comun, plugins: [vacio], stdin: { contents: "export { jsPDF } from 'jspdf'; export { autoTable } from 'jspdf-autotable';", resolveDir: '.' }, outfile: V + '/pdf.js' });
await build({ ...comun, stdin: { contents: "export * from 'docx';", resolveDir: '.' }, outfile: V + '/docx.js' });
await build({ ...comun, stdin: { contents: "export { default } from 'write-excel-file/universal-single-thread'; export { printedPageHeaderFooter } from 'write-excel-file/features'; export { zipSync } from 'fflate';", resolveDir: '.' }, outfile: V + '/planilla.js' });
