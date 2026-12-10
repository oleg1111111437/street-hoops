# Street Hoops v0.7 — Next Generation

Actualización del juego existente. Incluye Ranked 1v1 y 2v2, historia y entrenamiento conectados al mismo perfil, mejoras de atributos y nuevos menús. El proyecto no necesita paquetes npm externos.

## Actualizar la web existente

1. Extraer el ZIP. Abrir https://github.com/oleg1111111437/street-hoops/upload/main/Street-Hoops-Render-Upload .
2. Subir el contenido extraído **dentro de la carpeta existente** `Street-Hoops-Render-Upload`, sustituyendo los archivos de igual nombre; no añadir otro directorio envolvente ni subir únicamente el ZIP. Conservar la estructura `public/` y `tests/`. No subir archivos de datos ni contraseñas.
3. Confirmar con Commit changes. Render tiene activado el despliegue automático. Comprobar el resultado en https://dashboard.render.com/web/srv-dcct31u8bjmc73dh5480 .
4. Después de un despliegue exitoso, abrir https://street-hoops.onrender.com y recargar la página. El sitio anterior no se modifica por descargar este ZIP.

Render: Docker, directorio raíz `Street-Hoops-Render-Upload`, Dockerfile `./Dockerfile`, contexto `.`. No cambiar estos ajustes si ya funcionan.

## Jugar

- ONLINE: iniciar sesión una vez; elegir PLAY 1V1 o PLAY 2V2. La cola solo empareja personas conectadas. No se crean partidas públicas casuales, no hay código de sala, no hay botón Ready. Durante la espera, se puede practicar, consultar el perfil o cancelar.
- Para un 2v2 con un compañero conocido, ambos deben indicar el nombre de usuario del otro en el campo opcional y entrar en la cola 2v2. Si se deja vacío, el servidor asigna compañero automáticamente. La partida requiere cuatro cuentas distintas conectadas.
- STORY: cinco capítulos con presentación breve, decisión, rival, entrenador y partido real contra IA. Los capítulos 3 y 5 usan 2v2 con compañero IA. Ganar desbloquea el capítulo siguiente. Los capítulos superados se pueden repetir sin duplicar la recompensa inicial.
- TRAINING: ocho ejercicios, incluyendo triples, media distancia, tiros libres, finalización, manejo, agilidad, defensa y pases/asistencia. Práctica libre, Move Lab y CPU no conceden progreso competitivo.
- MY PLAYER: 22 atributos, nivel global 60–99, seis especializaciones y un presupuesto total de 440 mejoras. Cada 100 XP concede hasta cuatro puntos de habilidad. Los multiplicadores Ranked están acotados, como máximo +9,75% respecto de la base de cada atributo; las mejoras no se reinician. El servidor usa los valores guardados, no valores enviados por el cliente.
- STORE: cosméticos con HC, inventario y equipamiento existentes. El servidor calcula el coste y las recompensas. RP 1v1 y RP 2v2 son independientes; HC y XP se comparten. Las partidas elegibles conceden 100 HC al ganar y 25 HC al perder, más bonificaciones aplicables. Los resultados duplicados e inactividad están limitados por las reglas del servidor.

## Controles

| Tecla | Acción |
|---|---|
| WASD | Moverse |
| Shift | Esprintar |
| Alt | Caminar |
| Espacio, mantener y soltar | Tiro / finalización |
| Q, E, R, Z, X, V, H | Crossover, spin, step-back, detrás de espalda, entre piernas, hesitation, pump fake |
| 1–9 | Movimientos avanzados |
| F | Robo |
| G | Tapón/rebote |
| C | Posición defensiva |
| T | Takeover |
| B | Pase normal |
| N | Pase picado |
| M | Pase elevado |
| Y | Bloqueo para el compañero |

Se pueden personalizar los controles en Settings. En 2v2 los anillos de color ayudan a distinguir equipos y la cámara tiene un encuadre más amplio.

## Ejecución local

Node.js 22 reciente, con soporte `node:sqlite` (22.13+ recomendado). Ejecutar `npm start` o usar `Start-Windows.cmd` / `Start-macOS.command`. Abrir http://localhost:8080 . Para las pruebas: `npm test`. No se requiere `npm install`. `node build-offline.mjs` genera el HTML autónomo; este HTML sirve para práctica y CPU, no para Ranked ni progreso autenticado. La web y el servidor se sirven desde el mismo origen.

## Datos y despliegue

`DB_PATH` define el fichero SQLite. Por defecto está en `data/hoops.sqlite`; en Docker `/app/data/hoops.sqlite`. El servidor crea el directorio si es necesario. Para retener datos tras despliegues o reinicios del contenedor, usar almacenamiento duradero montado en `/app/data`, o migrar a una base de datos persistente. El plan gratuito de Render con disco efímero **no garantiza persistencia**. No se ha contratado un disco de pago ni cambiado el servicio público. Copiar la base existente de forma segura antes de actualizar si contiene cuentas que se desean preservar. El esquema conserva rangos 1v1, moneda e inventario de las cuentas existentes cuando la misma base está disponible. Las antiguas partidas guardadas de Career en el navegador no se convierten en mejoras competitivas verificadas; no se borran.

Los mecanismos de validación son una base de seguridad (servidor autoritativo, límites de entradas, sesiones, transacciones idempotentes, controles de actividad y repetición). No constituyen una auditoría de seguridad ni protección absoluta contra trampas. Para una publicación pública grande se necesita auditoría, moderación, backups y pruebas de carga.

## Estado de calidad

Ver TEST-RESULTS.md. Los modelos y animaciones siguen siendo procedurales. Se han mejorado siluetas, articulaciones, pases y lectura de equipos, pero no se incluyen personajes profesionales licenciados, motion capture, motor PBR completo, cinemáticas de vídeo, interiores de entrenamiento detallados ni una simulación táctica exhaustiva con todas las variantes pick-and-roll/pick-and-pop y alley-oop. Las decisiones narrativas son breves y cambian condiciones de juego; no son una historia cinematográfica larga. Las pruebas físicas en un PC Windows y MacBook, y una prueba de cuatro navegadores remotos en Render, siguen pendientes. Los presets gráficos, límites de resolución y simulación fija a 60 Hz se conservan; no se promete una mejora de 10x ni 60 FPS en cualquier equipo.
