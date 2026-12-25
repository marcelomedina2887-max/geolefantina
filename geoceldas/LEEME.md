# GeoCeldas

Geolocalización de celdas y visualización forense en mapas. Creado por CipherAnalyst.

El [manual de usuario](manual.html) también está en [PDF](GeoCeldas-Manual.pdf) y dentro de la aplicación, en el botón Manual.

## Instalar

| Equipo | Cómo |
|---|---|
| Windows, portable | `GeoCeldas-Portable-x.y.z.exe`. Se abre sin instalar, también desde un pendrive. Los casos quedan al lado, en `GeoCeldas-datos`. |
| Windows, instalada | `GeoCeldas-Instalador-x.y.z.exe` |
| Android | Abrí la página en Chrome y tocá Instalar |
| iPhone | Abrí la página en Safari: Compartir > Agregar a inicio |

Los `.exe` están en Releases del repositorio. No tienen certificado de firma de código, así que Windows puede mostrar «Windows protegió su PC»: Más información > Ejecutar de todas formas.

## Usar

1. **Importar.** Pegá renglones, elegí un Excel (.xlsx), CSV o texto, o usá **Dato por dato** para cargarlos con un formulario. Formato reconocido:
   `Localización Si Celular (341) 5550000 TELECOM ARGENTINA (MOVILES) No 25/12/2026 02:59:09 25/12/2026 02:59:09 00:00 ZGERPEH11 (2G) - RIO SALADO-1618-PUEBLO ESTHER-SANTA FE - [A:0 - R:3.07]`
2. **Buscar en mapas.** Prueba la altura exacta (Georef Argentina), después la calle (OpenStreetMap) y por último la localidad. Cada antena muestra qué precisión tiene.
3. **Revisar.** Abrí cada antena y usá Antenas cercanas, Street View o Marcar en el mapa. Después marcala como verificada. Sin verificar, el sector va con línea punteada.
4. **Analizar.** Filtros por línea, fecha y franja horaria, reproducción de la secuencia, puntos de interés y asistente de IA.
5. **Informes.** PDF, Word, Excel, HTML, CSV, KML, GeoJSON o todos juntos en un .zip, con tus datos y tu firma.

## Qué supone la aplicación

- `A` se toma como azimut en grados y `R` como radio en kilómetros. Confirmalo con la prestadora. `A:0` puede ser norte o antena omnidireccional.
- La apertura no figura en el informe. Se usan 120° y se puede cambiar por celda.
- Los sectores son coberturas nominales. No prueban un punto exacto ni quién usaba el teléfono.
- La firma del informe es una imagen, no una firma digital con certificado.

## Datos y privacidad

- Los casos se guardan solo en el equipo, sin cifrar. En un pendrive o una computadora compartida, protegé la carpeta.
- Las búsquedas en mapas envían direcciones o coordenadas de antenas, nunca teléfonos ni fechas. El fondo de mapa pide la zona que estás mirando.
- El asistente usa por defecto un modelo local, a través de [Ollama](https://ollama.com/download): las preguntas y los registros no salen del equipo. Se excluyen los modelos que Ollama corre en su nube.
- Si elegís Claude en Ajustes, se envía a Anthropic lo que escribís y los datos que consulta, con alias en lugar de teléfonos. Anthropic los conserva 30 días y se paga con tu clave.
- Debajo de cada respuesta, la aplicación muestra los registros citados según el caso y avisa si algo no coincide.
- Cada importación y cada exportación deja su SHA-256 en la Bitácora.

## Desarrollo

La aplicación es estática y está en esta carpeta. En `escritorio/`: `npm ci`, `npm start`, `npm test`, `npm run vendor` (regenera `vendor/`) y `npm run dist:win`. Al integrar en `main` se publican los `.exe`; para una versión nueva, subí `version` en `package.json` y `V` en `sw.js`.
