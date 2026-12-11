# Street Hoops v0.7 — Next Generation

Juego de baloncesto con Ranked 1v1 y 2v2, historia y entrenamiento conectados al mismo perfil y mejoras de atributos. El servidor se ejecuta con Node.js desde este directorio.

## Publicación

La aplicación se mantiene en `Street-Hoops-Render-Upload/Street-Hoops-v0.7-Next-Generation`.
El `Dockerfile` y su contexto de compilación están en ese directorio.

El trabajo diario usa la rama `dev` y los lanzamientos aprobados llegan a
`main`. Antes de publicar, comprueba en Render la rama enlazada, el directorio
raíz, el contexto de compilación y Auto-Deploy. Sigue el
[procedimiento de publicación](../../docs/development-guide.md#как-выпустить-новую-версию)
con la aprobación del responsable del proyecto.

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

Usa la versión de Node.js indicada en [`.nvmrc`](.nvmrc) y ejecuta `npm ci`
en este directorio. Para conservar un perfil de prueba local, inicia el juego
con `Start-Windows.cmd` o `Start-macOS.command`. Para una prueba aislada en
Bash, sigue el [arranque local del repositorio](../../README.md#local-run).
En Windows PowerShell también puedes iniciar una prueba con una base temporal.

```powershell
$env:HOST = '127.0.0.1'
$env:PORT = '8080'
$env:DB_PATH = ':memory:'
npm start
```

Abre [la versión local](http://127.0.0.1:8080/) y detén el servidor con
`Ctrl+C` al terminar. El HTML autónomo sirve para jugar contra la CPU o
practicar. Utiliza la versión web para Ranked y el progreso de la cuenta.

## Datos y despliegue

`DB_PATH` define el fichero SQLite. Por defecto está en `data/hoops.sqlite`
y en Docker, en `/app/data/hoops.sqlite`. El servidor crea el directorio
cuando hace falta. Para conservar los datos entre despliegues o reinicios,
verifica que la base está en almacenamiento persistente. Antes de actualizar
una instancia con cuentas, coordina una copia de seguridad y verifica la
restauración. Los datos locales de Career se conservan como datos del navegador.

Los mecanismos de validación son una base de seguridad (servidor autoritativo, límites de entradas, sesiones, transacciones idempotentes, controles de actividad y repetición). No constituyen una auditoría de seguridad ni protección absoluta contra trampas. Para una publicación pública grande se necesita auditoría, moderación, backups y pruebas de carga.

## Estado de calidad

Los modelos y las animaciones son procedurales. La simulación conserva un paso
fijo de 60 Hz y los ajustes gráficos controlan la presentación.

Consulta el [registro de verificación](../../docs/verification.md) para
identificar el commit probado, los resultados y las comprobaciones pendientes
para el lanzamiento.

## Compilación local

`npm run build:web` escribe los recursos web en `dist/web`.
`npm run build:offline` genera `dist/offline/Street-Hoops-Offline.html`.
Abre ese HTML directamente para CPU y práctica. Para servir la compilación web
en local, inicia el servidor con `STREET_HOOPS_WEB_BUILD=1 npm start`.

Ejecuta `npm run check` para comprobar formato, lint, tipos e importaciones,
ejecutar las pruebas y compilar ambas versiones. `npm run test:browser` comprueba
el arranque del renderizador web y autónomo en Chrome.
