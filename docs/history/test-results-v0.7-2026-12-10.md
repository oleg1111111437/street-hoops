# Resultados v0.7 — 10 de diciembre de 2026

Informe histórico del paquete de origen. El [registro de verificación actual](../verification.md) identifica la versión comprobada después de la refactorización.

- `npm test`: 44 pruebas aprobadas, 0 fallos, 0 omitidas. Duración 49,34 s en el entorno de desarrollo. Suite incluye regresiones de código heredado, físicas, movimiento, cuentas y economía.
- Prueba de cuatro clientes WebSocket independientes: partida Ranked 2v2 completa, selección de compañero mutua, cuatro estados iniciales sincronizados, resolución por el servidor, recompensas y RP 2v2 separados de 1v1. Las entradas incluyen intentos de falsificar puntuación y atributos.
- Prueba de entrenamiento en servidor: cinco lanzamientos físicos, nota S, 160 XP, cuatro puntos de habilidad, compra de un punto de velocidad y aplicación de la mejora en una partida Ranked 1v1. Rechaza capítulo bloqueado y mejora no autorizada.
- Pruebas existentes de Ranked 1v1: matchmaking real, cancelación, autenticación, sincronización, reconexión, abandono, recompensas y rechazo de resultados duplicados.
- Pruebas de historia: progreso, recompensas limitadas y protección contra repetición en la lógica de cuenta; simulación AI y 2v2 AI. No se han completado los cinco capítulos manualmente en un navegador.
- `tests/browser-nextgen.py`: PASS en Chromium con renderizado alternativo: siete pestañas, restricción offline de Ranked, ocho ejercicios visibles, lanzamiento y regreso al menú.
- `tests/browser-hosted-nextgen.py`: no completada. Chromium bloqueó la navegación local con ERR_BLOCKED_BY_ADMINISTRATOR. Esto no es un fallo probado del juego, pero tampoco una validación de su interfaz online de extremo a extremo.
- Sin medición nueva de FPS en GPU real, sin prueba física Windows/macOS y sin prueba remota en producción. No se ha desplegado este ZIP.
