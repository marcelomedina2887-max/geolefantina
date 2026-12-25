// Caso ficticio para conocer la aplicación. Números, códigos, fechas y ubicaciones inventados.
const T = 'TELEFONIA EJEMPLO (MOVILES)';
const C = {
  a: 'EJPEH11 (2G) - RIO SALADO-1618-PUEBLO ESTHER-SANTA FE - [A:0 - R:3.07]', b: 'EJPEH13 (4G) - RIO SALADO-1618-PUEBLO ESTHER-SANTA FE - [A:240 - R:2.10]',
  c: 'EJVGG22 (4G) - SAN MARTIN-2300-VILLA GOBERNADOR GALVEZ-SANTA FE - [A:120 - R:1.60]', d: 'EJROS41 (4G) - AV PELLEGRINI-1500-ROSARIO-SANTA FE - [A:60 - R:0.85]',
  e: 'EJROS73 (4G) - BV OROÑO-900-ROSARIO-SANTA FE - [A:240 - R:0.70]', f: 'EJALV12 (3G) - RUTA 21-KM 15-ALVEAR-SANTA FE - [A:180 - R:4.20]',
};
const f = (tel, h, h2, dur, c, tipo = 'Localización') => `${tipo}  Si  Celular  (341) ${tel}    ${T}  No          25/12/2026 ${h}  25/12/2026 ${h2}  ${dur}    ${C[c]}`;
export const TEXTO_EJEMPLO = [
  f('5550101', '00:12:40', '00:12:40', '00:00', 'd'), f('5550101', '00:48:05', '00:50:31', '02:26', 'e', 'Llamada'), f('5550101', '01:35:22', '01:35:22', '00:00', 'c'),
  f('5550101', '02:21:47', '02:21:47', '00:00', 'b'), f('5550101', '02:59:09', '02:59:09', '00:00', 'a'), f('5550101', '03:40:15', '03:41:02', '00:47', 'a', 'Llamada'), f('5550101', '05:10:33', '05:10:33', '00:00', 'c'),
  f('5550202', '01:05:11', '01:05:11', '00:00', 'f'), f('5550202', '02:47:38', '02:47:38', '00:00', 'a'), f('5550202', '03:39:58', '03:40:50', '00:52', 'b', 'Llamada'), f('5550202', '03:46:10', '03:46:10', '00:00', 'd'),
].join('\n');
export const UBICACIONES_EJEMPLO = { 'RIO SALADO': [-33.0725, -60.5790], 'SAN MARTIN': [-33.0265, -60.6330], 'AV PELLEGRINI': [-32.9578, -60.6480], 'BV OROÑO': [-32.9440, -60.6560], 'RUTA 21': [-33.0640, -60.6170] };
